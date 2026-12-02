import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  transaction: vi.fn(),
  enqueue: vi.fn(),
  dispatch: vi.fn(),
  enqueueImport: vi.fn().mockResolvedValue({ queued: true }),
}));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth/config", () => ({ authOptions: {} }));
vi.mock("@/lib/shipping/imports", () => ({
  enqueueShippingImport: mocks.enqueueImport,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { $transaction: mocks.transaction },
}));
vi.mock("@/lib/notifications/orders", () => ({
  enqueueOrderNotification: mocks.enqueue,
  dispatchOrderNotifications: mocks.dispatch,
}));

import { PATCH } from "./route";

type State = {
  id: string;
  status: string;
  paymentMethod: string | null;
  trackingNumber: string | null;
  shippedAt: Date | null;
  deliveredAt: Date | null;
  shippingSnapshot?: unknown;
  shippingImport?: { status: string } | null;
};
let state: State;
let failClaim: boolean;
let updateOrder: ReturnType<typeof vi.fn>;

function request(status: string, trackingNumber = "TRACK100") {
  return new Request("https://shop.example/api/admin/orders/order-1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ status, trackingNumber }),
  });
}
function patch(status: string) {
  return PATCH(request(status), {
    params: Promise.resolve({ orderId: "order-1" }),
  });
}

beforeEach(() => {
  mocks.dispatch.mockResolvedValue({ ready: false, sent: 0, failed: 0 });
  mocks.session.mockResolvedValue({ user: { id: "admin-1", role: "ADMIN" } });
  state = {
    id: "order-1",
    status: "PENDING",
    paymentMethod: "TRANSFERENCIA",
    trackingNumber: null,
    shippedAt: null,
    deliveredAt: null,
  };
  failClaim = false;
  updateOrder = vi.fn();
  mocks.transaction.mockImplementation(async (callback) => {
    const working = structuredClone(state);
    updateOrder.mockImplementation(async ({ where, data }) => {
      if (
        failClaim ||
        where.id !== working.id ||
        where.status !== working.status
      )
        return { count: 0 };
      Object.assign(
        working,
        Object.fromEntries(
          Object.entries(data).filter(([, value]) => value !== undefined),
        ),
      );
      return { count: 1 };
    });
    const result = await callback({
      order: {
        findUnique: vi.fn(async () => structuredClone(working)),
        updateMany: updateOrder,
        findUniqueOrThrow: vi.fn(async () => structuredClone(working)),
      },
    });
    state = working;
    return result;
  });
});

describe("PATCH admin order", () => {
  it.each([null, "USER", "CONTENT_MANAGER"])(
    "rejects non-admin session %s before opening a transaction",
    async (role) => {
      mocks.session.mockResolvedValue(
        role ? { user: { id: "user-1", role } } : null,
      );
      expect((await patch("SHIPPED")).status).toBe(401);
      expect(mocks.transaction).not.toHaveBeenCalled();
    },
  );

  it.each(["CANCELLED", "REFUNDED", "SHIPPED", "DELIVERED"])(
    "blocks %s while an import is in progress or needs reconciliation",
    async (nextStatus) => {
      state.status = "CONFIRMED";
      for (const importStatus of ["PROCESSING", "UNKNOWN"]) {
        state.shippingImport = { status: importStatus };
        const response = await patch(nextStatus);
        expect(response.status, importStatus).toBe(409);
        expect(state.status).toBe("CONFIRMED");
      }
      expect(updateOrder).not.toHaveBeenCalled();
    },
  );

  it("records a shipment following a manual confirmation", async () => {
    state.status = "CONFIRMED";
    const response = await patch("SHIPPED");
    expect(response.status).toBe(200);
    expect(state.status).toBe("SHIPPED");
    expect(state.shippedAt).toBeInstanceOf(Date);
    expect(updateOrder.mock.calls[0][0].where).toMatchObject({
      trackingNumber: null,
      shippedAt: null,
      deliveredAt: null,
    });
  });

  it("records a cancellation and asks the admin to cancel an existing MiCorreo import", async () => {
    state.status = "CONFIRMED";
    state.shippingImport = { status: "IMPORTED" };
    const response = await patch("CANCELLED");
    expect(response.status).toBe(200);
    expect(state.status).toBe("CANCELLED");
    expect((await response.json()).warning).toContain(
      "anulá el envío en MiCorreo",
    );
  });

  it("allows tracking edits while the order is pending", async () => {
    expect((await patch("PENDING")).status).toBe(200);
    expect(state.trackingNumber).toBe("TRACK100");
  });

  it.each(["CONFIRMED", "PROCESSING"])(
    "queues API import after a manual transition to %s",
    async (nextStatus) => {
      const response = await PATCH(request(nextStatus, ""), {
        params: Promise.resolve({ orderId: "order-1" }),
      });
      expect(response.status).toBe(200);
      expect(state.status).toBe(nextStatus);
      expect(mocks.enqueueImport).toHaveBeenCalledWith(expect.anything(), "order-1");
    },
  );

  it("records a manual refund", async () => {
    expect((await patch("REFUNDED")).status).toBe(200);
    expect(state.status).toBe("REFUNDED");
  });

  it("rejects a lost conditional update without committing the requested state", async () => {
    failClaim = true;
    expect((await patch("SHIPPED")).status).toBe(409);
    expect(state.status).toBe("PENDING");
    expect(state.shippedAt).toBeNull();
  });

  it.each(["TRANSFERENCIA", "EFECTIVO", "MERCADO_PAGO", null])(
    "preserves existing admin transitions for %s",
    async (method) => {
      state.paymentMethod = method;
      expect((await patch("SHIPPED")).status).toBe(200);
      expect(state.status).toBe("SHIPPED");
    },
  );

  it("requires a code before shipping and rejects malformed codes", async () => {
    state.paymentMethod = "TRANSFERENCIA";
    const empty = await PATCH(request("SHIPPED", ""), {
      params: Promise.resolve({ orderId: "order-1" }),
    });
    expect(empty.status).toBe(400);
    const invalid = await PATCH(request("SHIPPED", "not-a-code"), {
      params: Promise.resolve({ orderId: "order-1" }),
    });
    expect(invalid.status).toBe(400);
    expect(state.shippedAt).toBeNull();
  });

  it("preserves original shipment dates and does not enqueue again when saving the same state", async () => {
    state.status = "SHIPPED";
    state.trackingNumber = "TRACK100";
    state.shippedAt = new Date("2026-10-01T12:00:00Z");
    expect((await patch("SHIPPED")).status).toBe(200);
    expect(state.shippedAt?.toISOString()).toBe("2026-10-01T12:00:00.000Z");
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });

  it("normalizes tracking and enqueues a shipment notification in the transaction", async () => {
    const response = await PATCH(request("SHIPPED", " track100 "), {
      params: Promise.resolve({ orderId: "order-1" }),
    });
    expect(response.status).toBe(200);
    expect(state.trackingNumber).toBe("TRACK100");
    expect(mocks.enqueue).toHaveBeenCalledWith(
      expect.anything(),
      "order-1",
      "SHIPPED",
      "order-1:shipped:TRACK100",
    );
    expect(mocks.dispatch).toHaveBeenCalledWith("order-1");
  });

  it("blocks shipping paid coverage until its actual purchase is recorded for that tracking code", async () => {
    state.paymentMethod = "TRANSFERENCIA";
    state.shippingSnapshot = {
      cost: 5000,
      insurance: {
        selected: true,
        status: "PENDING",
        cost: 100,
        declaredValue: 10000,
        terms: "Contrato confirmado",
      },
    };
    expect((await patch("SHIPPED")).status).toBe(409);
    expect(mocks.enqueue).not.toHaveBeenCalled();
    const response = await PATCH(
      new Request("https://shop.example/api/admin/orders/order-1", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          status: "SHIPPED",
          trackingNumber: "TRACK100",
          insuranceConfirmed: true,
          insuranceReference: "CA-COMPROBANTE-100",
        }),
      }),
      { params: Promise.resolve({ orderId: "order-1" }) },
    );
    expect(response.status).toBe(200);
    expect(state.shippingSnapshot).toMatchObject({
      cost: 5000,
      insurance: {
        status: "CONFIRMED",
        trackingNumber: "TRACK100",
        reference: "CA-COMPROBANTE-100",
        confirmedBy: "admin-1",
        cost: 100,
        declaredValue: 10000,
      },
    });
  });

  it("invalidates contracted coverage when replacing the tracking and requires a new receipt", async () => {
    state.paymentMethod = "TRANSFERENCIA";
    state.status = "PROCESSING";
    state.trackingNumber = "OLDTRACK100";
    state.shippingSnapshot = {
      insurance: {
        selected: true,
        status: "CONFIRMED",
        cost: 100,
        declaredValue: 10000,
        trackingNumber: "OLDTRACK100",
        reference: "old-receipt",
      },
    };
    expect((await patch("SHIPPED")).status).toBe(409);
    expect((await patch("PROCESSING")).status).toBe(200);
    expect(state.shippingSnapshot).toMatchObject({
      insurance: { status: "PENDING", reference: null, trackingNumber: null },
    });
    expect(
      updateOrder.mock.calls[updateOrder.mock.calls.length - 1]?.[0].data,
    ).toMatchObject({
      trackingAttemptedAt: null,
      trackingLastError: null,
      trackingCompletedAt: null,
    });
  });

  it("does not record coverage from an invalid confirmation or without a receipt", async () => {
    state.paymentMethod = "TRANSFERENCIA";
    state.shippingSnapshot = {
      insurance: {
        selected: true,
        status: "PENDING",
        cost: 100,
        declaredValue: 10000,
      },
    };
    for (const insuranceConfirmed of ["yes", true]) {
      const response = await PATCH(
        new Request("https://shop.example/api/admin/orders/order-1", {
          method: "PATCH",
          body: JSON.stringify({
            status: "SHIPPED",
            trackingNumber: "TRACK100",
            insuranceConfirmed,
          }),
        }),
        { params: Promise.resolve({ orderId: "order-1" }) },
      );
      expect(response.status).toBe(400);
    }
    expect(state.status).toBe("PENDING");
  });

  it("allows clearing an incorrect code before shipment", async () => {
    state.trackingNumber = "WRONG100";
    const response = await PATCH(request("PENDING", ""), {
      params: Promise.resolve({ orderId: "order-1" }),
    });
    expect(response.status).toBe(200);
    expect(state.trackingNumber).toBeNull();
    expect(updateOrder.mock.calls[0][0].data.trackingCheckedAt).toBeNull();
  });
});
