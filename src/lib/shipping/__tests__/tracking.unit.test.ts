import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  update: vi.fn(),
  transaction: vi.fn(),
  txUpdate: vi.fn(),
  tracking: vi.fn(),
  configuration: vi.fn(),
  enqueueTracking: vi.fn(),
  enqueueOrder: vi.fn(),
  dispatch: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    order: { findFirst: mocks.find, updateMany: mocks.update },
    $transaction: mocks.transaction,
  },
}));
vi.mock("@/lib/notifications/orders", () => ({
  enqueueTrackingNotification: mocks.enqueueTracking,
  enqueueOrderNotification: mocks.enqueueOrder,
  dispatchOrderNotifications: mocks.dispatch,
}));
vi.mock("../correo-argentino", () => ({
  getCorreoTracking: mocks.tracking,
  getCorreoConfigurationStatus: mocks.configuration,
}));
import {
  confirmsRecipientDelivery,
  refreshOrderTracking,
  trackingEventKey,
} from "../tracking";

const event = {
  date: "03-11-2026 10:00",
  description: "EN DISTRIBUCIÓN",
  location: "BAHÍA BLANCA",
};
const deliveredEvent = {
  ...event,
  date: "03-11-2026 12:00",
  description: "ENTREGADO",
};
function order(overrides: Record<string, unknown> = {}) {
  return {
    id: "order-1",
    status: "SHIPPED",
    shippingWorkflow: "api",
    trackingNumber: "TRACK100",
    trackingSnapshot: null,
    trackingCheckedAt: null,
    trackingAttemptedAt: null,
    trackingLastError: null,
    trackingCompletedAt: null,
    updatedAt: new Date("2026-11-01T15:00:00Z"),
    deliveredAt: null,
    ...overrides,
  };
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-03T15:00:00Z"));
  mocks.find.mockResolvedValue(order());
  mocks.update.mockResolvedValue({ count: 1 });
  mocks.txUpdate.mockResolvedValue({ count: 1 });
  mocks.transaction.mockImplementation(async (callback) =>
    callback({ order: { updateMany: mocks.txUpdate } }),
  );
  mocks.configuration.mockReturnValue({ trackingConfigured: true });
  mocks.tracking.mockResolvedValue({
    status: event.description,
    events: [event],
  });
  mocks.enqueueTracking.mockResolvedValue({ id: "notification-1" });
  mocks.enqueueOrder.mockResolvedValue({ id: "notification-1" });
  mocks.dispatch.mockResolvedValue({ sent: 1, failed: 0 });
});
afterEach(() => vi.useRealTimers());

describe("shared tracking synchronization", () => {
  it.each(["micorreo_csv", null, undefined, "unknown"])(
    "keeps %s shipments on the manual portal without a carrier call or mutation",
    async (shippingWorkflow) => {
      mocks.find.mockResolvedValue(
        order({
          shippingWorkflow,
          trackingSnapshot: {
            trackingNumber: "TRACK100",
            status: "ENTREGADO",
            events: [deliveredEvent],
          },
        }),
      );
      const result = await refreshOrderTracking("order-1", { automatic: true });
      expect(result).toMatchObject({
        httpStatus: 200,
        payload: {
          manual: true,
          orderStatus: "SHIPPED",
          tracking: null,
          checkedAt: null,
        },
      });
      expect(mocks.configuration).not.toHaveBeenCalled();
      expect(mocks.tracking).not.toHaveBeenCalled();
      expect(mocks.update).not.toHaveBeenCalled();
      expect(mocks.transaction).not.toHaveBeenCalled();
      expect(mocks.enqueueTracking).not.toHaveBeenCalled();
      expect(mocks.enqueueOrder).not.toHaveBeenCalled();
    },
  );
  it("scopes customer lookups to the owner and allows the admin lookup", async () => {
    mocks.find.mockResolvedValue(null);
    expect(
      (
        await refreshOrderTracking("order-1", {
          actor: { id: "owner-1", role: "USER" },
        })
      ).httpStatus,
    ).toBe(404);
    expect(mocks.find).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { id: "order-1", userId: "owner-1" } }),
    );
    await refreshOrderTracking("order-1", {
      actor: { id: "admin-1", role: "ADMIN" },
    });
    expect(mocks.find).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { id: "order-1" } }),
    );
  });

  it("returns matching cached events without calling Correo", async () => {
    mocks.find.mockResolvedValue(
      order({
        trackingSnapshot: {
          trackingNumber: "TRACK100",
          status: event.description,
          events: [event],
        },
        trackingCheckedAt: new Date(),
      }),
    );
    expect((await refreshOrderTracking("order-1")).payload).toMatchObject({
      cached: true,
      tracking: { status: event.description },
    });
    expect(mocks.tracking).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("atomically stores the latest carrier event and enqueues one movement notification", async () => {
    const result = await refreshOrderTracking("order-1", { automatic: true });
    expect(result).toMatchObject({
      httpStatus: 200,
      payload: { changed: true, orderStatus: "SHIPPED" },
    });
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          updatedAt: new Date("2026-11-01T15:00:00Z"),
        }),
        data: expect.objectContaining({
          trackingAttemptedAt: expect.any(Date),
        }),
      }),
    );
    expect(mocks.txUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          trackingNumber: "TRACK100",
          updatedAt: new Date(),
        }),
        data: expect.objectContaining({
          trackingSnapshot: expect.objectContaining({
            status: event.description,
          }),
          trackingCheckedAt: expect.any(Date),
        }),
      }),
    );
    expect(mocks.enqueueTracking).toHaveBeenCalledWith(
      expect.anything(),
      "order-1",
      expect.objectContaining({ events: [event] }),
      `order-1:tracking:${trackingEventKey("TRACK100", event)}`,
    );
    expect(mocks.enqueueOrder).not.toHaveBeenCalled();
    expect(mocks.dispatch).toHaveBeenCalledWith(
      "order-1",
      expect.objectContaining({ automatic: true, maxEntries: 1 }),
    );
  });

  it("does not notify an already known latest event or resend its history", async () => {
    mocks.find.mockResolvedValue(
      order({
        trackingSnapshot: {
          trackingNumber: "TRACK100",
          status: event.description,
          events: [event],
        },
        trackingCheckedAt: new Date(0),
      }),
    );
    expect((await refreshOrderTracking("order-1")).payload.changed).toBe(false);
    expect(mocks.enqueueTracking).not.toHaveBeenCalled();
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it("preserves the last matching successful snapshot when Correo fails", async () => {
    const old = {
      trackingNumber: "TRACK100",
      status: "ADMITIDO",
      events: [event],
    };
    mocks.find.mockResolvedValue(
      order({ trackingSnapshot: old, trackingCheckedAt: new Date(0) }),
    );
    mocks.tracking.mockRejectedValue(new Error("private carrier body"));
    const result = await refreshOrderTracking("order-1");
    expect(result).toMatchObject({
      httpStatus: 502,
      payload: {
        stale: true,
        tracking: old,
        checkedAt: new Date(0).toISOString(),
      },
    });
    const failureWrite = mocks.update.mock.calls[1][0].data;
    expect(failureWrite).toHaveProperty("trackingLastError");
    expect(failureWrite).not.toHaveProperty("trackingSnapshot");
    expect(failureWrite).not.toHaveProperty("trackingCheckedAt");
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("cannot claim or save results for a concurrently changed order or tracking code", async () => {
    mocks.update.mockResolvedValueOnce({ count: 0 });
    expect((await refreshOrderTracking("order-1")).httpStatus).toBe(409);
    expect(mocks.tracking).not.toHaveBeenCalled();
    mocks.update.mockResolvedValue({ count: 1 });
    mocks.txUpdate.mockResolvedValue({ count: 0 });
    expect((await refreshOrderTracking("order-1")).httpStatus).toBe(409);
    expect(mocks.enqueueTracking).not.toHaveBeenCalled();
  });

  it.each(["DELIVERED", "CANCELLED", "REFUNDED"])(
    "never calls Correo for a terminal %s order",
    async (status) => {
      mocks.find.mockResolvedValue(order({ status }));
      expect(
        (await refreshOrderTracking("order-1", { automatic: true })).payload
          .terminal,
      ).toBe(true);
      expect(mocks.tracking).not.toHaveBeenCalled();
    },
  );

  it("does not query an unshipped order from the background worker", async () => {
    mocks.find.mockResolvedValue(order({ status: "PROCESSING" }));
    await refreshOrderTracking("order-1", { automatic: true });
    expect(mocks.tracking).not.toHaveBeenCalled();
  });

  it("limits overlapping requests with a short lease", async () => {
    mocks.find.mockResolvedValue(order({ trackingAttemptedAt: new Date() }));
    expect((await refreshOrderTracking("order-1")).httpStatus).toBe(429);
    expect(mocks.tracking).not.toHaveBeenCalled();
  });

  it("marks a shipped order delivered once, with only its delivery email", async () => {
    const originalDate = new Date("2026-11-02T17:00:00Z");
    mocks.find.mockResolvedValue(
      order({
        deliveredAt: originalDate,
      }),
    );
    mocks.tracking.mockResolvedValue({
      status: "ENTREGADO",
      events: [deliveredEvent, event],
    });
    const result = await refreshOrderTracking("order-1");
    expect(result.payload).toMatchObject({
      orderStatus: "DELIVERED",
      terminal: true,
    });
    expect(mocks.txUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "SHIPPED",
          trackingNumber: "TRACK100",
        }),
        data: expect.objectContaining({
          status: "DELIVERED",
          deliveredAt: originalDate,
          trackingCompletedAt: expect.any(Date),
        }),
      }),
    );
    expect(mocks.enqueueOrder).toHaveBeenCalledWith(
      expect.anything(),
      "order-1",
      "DELIVERED",
      "order-1:delivered",
    );
    expect(mocks.enqueueTracking).not.toHaveBeenCalled();
  });

  it("keeps insurance requested for another tracking or pending confirmation from auto-delivering", async () => {
    for (const insurance of [
      {
        selected: true,
        status: "PENDING",
        cost: 100,
        declaredValue: 50000,
        trackingNumber: "TRACK100",
      },
      {
        selected: true,
        status: "CONFIRMED",
        cost: 100,
        declaredValue: 50000,
        trackingNumber: "OTHER100",
      },
    ]) {
      mocks.find.mockResolvedValue(order({ shippingSnapshot: { insurance } }));
      mocks.tracking.mockResolvedValue({
        status: "ENTREGADO",
        events: [deliveredEvent],
      });
      expect((await refreshOrderTracking("order-1")).payload.orderStatus).toBe(
        "SHIPPED",
      );
      expect(
        mocks.txUpdate.mock.calls[mocks.txUpdate.mock.calls.length - 1][0].data,
      ).not.toHaveProperty("status");
    }
    expect(mocks.enqueueOrder).not.toHaveBeenCalled();
  });

  it.each([
    "ENTREGADO EN SUCURSAL",
    "ENTREGADO AL REMITENTE",
    "NO ENTREGADO",
    "INTENTO DE ENTREGA",
    "ENTREGADO - DEVOLUCIÓN",
  ])("does not mistake '%s' for delivery to the recipient", (description) => {
    expect(
      confirmsRecipientDelivery({
        status: description,
        events: [{ ...event, description }],
      }),
    ).toBe(false);
  });

  it("does not auto-deliver an ambiguous return and uses stable event fingerprints", () => {
    expect(
      confirmsRecipientDelivery({
        status: "ENTREGADO",
        events: [deliveredEvent, { ...event, description: "RETORNANDO" }],
      }),
    ).toBe(false);
    expect(trackingEventKey("TRACK100", event)).toBe(
      trackingEventKey("track100", {
        ...event,
        description: "  en   distribución ",
        location: " bahía blanca ",
      }),
    );
  });
});
