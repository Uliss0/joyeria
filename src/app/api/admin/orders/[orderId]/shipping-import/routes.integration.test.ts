import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  tx: vi.fn(),
  order: vi.fn(),
  updateOrder: vi.fn(),
  updateImport: vi.fn(),
  enqueue: vi.fn(),
  process: vi.fn(),
}));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth/config", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.tx } }));
vi.mock("@/lib/shipping/imports", () => ({
  enqueueShippingImport: mocks.enqueue,
  processShippingImport: mocks.process,
}));
import { POST as importOrder } from "./route";
import { POST as changeWorkflow } from "../shipping-workflow/route";
import { POST as reconcile } from "./reconcile/route";
const params = { params: Promise.resolve({ orderId: "order-1" }) };
const req = (body = {}) =>
  new Request("https://shop.example/api/admin/orders/order-1/shipping-import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
let state: {
  id: string;
  status: string;
  updatedAt: Date;
  shippingWorkflow: string;
  shippingSnapshot: null;
  trackingNumber: string | null;
  shippingExportedAt: null;
  shippingBatchId: null;
  shippingImport: null | {
    id: string;
    status: string;
    updatedAt: Date;
    importedAt: Date | null;
    externalShippingId: string | null;
  };
};
let inTransaction: boolean;
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-04T12:00:00Z"));
  mocks.session.mockResolvedValue({ user: { id: "admin-1", role: "ADMIN" } });
  state = {
    id: "order-1",
    status: "CONFIRMED",
    updatedAt: new Date("2026-11-04T11:00:00Z"),
    shippingWorkflow: "api",
    shippingSnapshot: null,
    trackingNumber: null,
    shippingExportedAt: null,
    shippingBatchId: null,
    shippingImport: null,
  };
  mocks.order.mockImplementation(async () => structuredClone(state));
  mocks.updateOrder.mockResolvedValue({ count: 1 });
  mocks.updateImport.mockResolvedValue({ count: 1 });
  mocks.enqueue.mockResolvedValue({ queued: true });
  mocks.process.mockResolvedValue({
    status: "IMPORTED",
    imported: true,
    attempted: true,
  });
  mocks.tx.mockImplementation(async (callback) => {
    inTransaction = true;
    const result = await callback({
      order: { findUnique: mocks.order, updateMany: mocks.updateOrder },
      shippingImport: { updateMany: mocks.updateImport },
    });
    inTransaction = false;
    return result;
  });
});
afterEach(() => vi.useRealTimers());
describe("MiCorreo import administration", () => {
  it.each([null, "USER", "CONTENT_MANAGER"])(
    "blocks %s from import, workflow changes and reconciliation",
    async (role) => {
      mocks.session.mockResolvedValue(
        role ? { user: { id: "user-1", role } } : null,
      );
      for (const endpoint of [importOrder, changeWorkflow, reconcile])
        expect((await endpoint(req(), params)).status).toBe(401);
      expect(mocks.tx).not.toHaveBeenCalled();
      expect(mocks.process).not.toHaveBeenCalled();
    },
  );
  it("queues in a transaction and performs the provider call only after commit", async () => {
    mocks.process.mockImplementation(async () => {
      expect(inTransaction).toBe(false);
      return { status: "IMPORTED", imported: true, attempted: true };
    });
    const response = await importOrder(req(), params);
    expect(response.status).toBe(200);
    expect(mocks.enqueue).toHaveBeenCalledWith(expect.anything(), "order-1");
    expect(mocks.process).toHaveBeenCalledWith("order-1", { manual: true });
    expect(mocks.updateOrder).not.toHaveBeenCalled();
  });
  it("returns an uncertain result for review instead of retrying or falling back", async () => {
    mocks.process.mockResolvedValue({
      status: "UNKNOWN",
      imported: false,
      attempted: false,
      message: "Revisá MiCorreo.",
    });
    const response = await importOrder(req(), params);
    expect(response.status).toBe(409);
    expect(mocks.process).toHaveBeenCalledTimes(1);
  });
  it.each(["IMPORTED", "UNKNOWN", "PROCESSING"])(
    "prevents changing %s to CSV",
    async (status) => {
      state.shippingImport = {
        id: "import-1",
        status,
        updatedAt: new Date(),
        importedAt: null,
        externalShippingId: null,
      };
      expect(
        (await changeWorkflow(req({ workflow: "micorreo_csv" }), params))
          .status,
      ).toBe(409);
      expect(mocks.updateOrder).not.toHaveBeenCalled();
    },
  );
  it("allows CSV only before importing and cancels its pending queue entry", async () => {
    expect(
      (await changeWorkflow(req({ workflow: "micorreo_csv" }), params)).status,
    ).toBe(200);
    expect(mocks.updateOrder.mock.calls[0][0].data.shippingWorkflow).toBe(
      "micorreo_csv",
    );
    expect(mocks.updateOrder.mock.calls[0][0].where.OR).toBeDefined();
    expect(mocks.updateImport.mock.calls[0][0].data.status).toBe("CANCELLED");
    expect(mocks.process).not.toHaveBeenCalled();
  });
  it("requires portal confirmation and a note before reconciling", async () => {
    expect(
      (await reconcile(req({ resolution: "not_imported", note: "" }), params))
        .status,
    ).toBe(400);
    expect(mocks.tx).not.toHaveBeenCalled();
  });
  it("records an audited reconciliation without importing, paying or marking shipped", async () => {
    state.shippingImport = {
      id: "import-1",
      status: "UNKNOWN",
      updatedAt: new Date("2026-11-04T11:00:00Z"),
      importedAt: null,
      externalShippingId: null,
    };
    expect(
      (
        await reconcile(
          req({
            resolution: "imported",
            confirmedPortalChecked: true,
            note: "Referencia verificada en el portal",
            trackingNumber: "TRACK100",
          }),
          params,
        )
      ).status,
    ).toBe(200);
    expect(mocks.updateImport.mock.calls[0][0].data).toMatchObject({
      status: "IMPORTED",
      reviewedBy: "admin-1",
      reviewNote: "Referencia verificada en el portal",
      trackingNumber: "TRACK100",
    });
    expect(mocks.updateOrder.mock.calls[0][0].data).not.toHaveProperty(
      "status",
    );
    expect(mocks.enqueue).not.toHaveBeenCalled();
    expect(mocks.process).not.toHaveBeenCalled();
  });
});
