import { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findEntry: vi.fn(),
  findOrder: vi.fn(),
  updateEntry: vi.fn(),
  findEntries: vi.fn(),
  transaction: vi.fn(),
  claimOrder: vi.fn(),
  context: vi.fn(),
  send: vi.fn(),
  settings: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    shippingImport: {
      findUnique: mocks.findEntry,
      updateMany: mocks.updateEntry,
      findMany: mocks.findEntries,
    },
    order: { findUnique: mocks.findOrder },
    $transaction: mocks.transaction,
  },
}));
vi.mock("../settings", async (original) => ({
  ...(await original<typeof import("../settings")>()),
  getShippingSettings: mocks.settings,
}));
vi.mock("../correo-argentino", () => ({
  getCorreoImportContext: mocks.context,
  importCorreoShipment: mocks.send,
  CorreoShipmentImportError: class extends Error {
    ambiguous: boolean;
    status: number | null;
    constructor(code: string, status: number | null = null, ambiguous = true) {
      super(code);
      this.ambiguous = ambiguous;
      this.status = status;
    }
  },
}));
import { CorreoShipmentImportError } from "../correo-argentino";
import { DEFAULT_SHIPPING_CONFIG } from "../settings";
import {
  buildShippingImportPayload,
  enqueueShippingImport,
  processShippingImport,
  runPendingShippingImports,
} from "../imports";

const context = { customerId: "0005000033", environment: "test" as const };
const settings = {
  ...DEFAULT_SHIPPING_CONFIG,
  workflow: "api" as const,
  packageWeightGrams: 500,
  packageHeightCm: 10,
  packageWidthCm: 20,
  packageLengthCm: 30,
  maxItemsPerPackage: 4,
};
type ImportOrder = Parameters<typeof buildShippingImportPayload>[0];
let order: ImportOrder;
let entry: Record<string, any>;

function fixtureOrder(overrides: Partial<ImportOrder> = {}): ImportOrder {
  return {
    id: "order-1",
    orderNumber: "MOK-001",
    status: "CONFIRMED",
    subtotal: new Prisma.Decimal("30000.25"),
    contactEmail: "contact@example.test",
    shippingMethod: "standard",
    shippingWorkflow: "api",
    shippingPreparation: {
      streetName: "Calle Uno",
      streetNumber: "123",
      floor: "1",
      apartment: "A",
    },
    shippingExportedAt: null,
    shippingBatchId: null,
    updatedAt: new Date("2026-11-04T11:00:00Z"),
    trackingNumber: null,
    user: { email: "account@example.test" },
    shippingAddress: {
      firstName: "Ana",
      lastName: "Pérez",
      address1: "Calle Uno 123",
      address2: "",
      city: "Córdoba",
      state: "Córdoba",
      zipCode: "5000",
      phone: "3515551234",
    },
    items: [{ quantity: 2 }],
    ...overrides,
  } as ImportOrder;
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-04T12:00:00Z"));
  order = fixtureOrder();
  entry = {
    id: "import-1",
    orderId: order.id,
    extOrderId: order.id,
    status: "PENDING",
    payload: null,
    requestHash: null,
    providerCustomerId: null,
    providerEnvironment: null,
    externalShippingId: null,
    trackingNumber: null,
    attempts: 0,
    lastError: null,
    nextAttemptAt: null,
    attemptedAt: null,
    importedAt: null,
    createdAt: new Date("2026-11-04T11:00:00Z"),
    updatedAt: new Date("2026-11-04T11:00:00Z"),
  };
  mocks.findEntry.mockImplementation(async () => ({ ...entry }));
  mocks.findOrder.mockImplementation(async () => order);
  mocks.context.mockReturnValue(context);
  mocks.settings.mockResolvedValue(settings);
  mocks.send.mockResolvedValue({
    shippingId: null,
    trackingNumber: null,
    importedAt: "2026-11-04 12:00:00",
  });
  mocks.claimOrder.mockResolvedValue({ count: 1 });
  mocks.updateEntry.mockImplementation(async ({ where, data }) => {
    if (
      (where.status !== undefined && where.status !== entry.status) ||
      (where.attempts !== undefined && where.attempts !== entry.attempts) ||
      (where.requestHash !== undefined &&
        where.requestHash !== entry.requestHash)
    )
      return { count: 0 };
    for (const [key, value] of Object.entries(data))
      entry[key] =
        key === "attempts" && value && typeof value === "object"
          ? entry.attempts + (value as { increment: number }).increment
          : value;
    entry.updatedAt = new Date();
    return { count: 1 };
  });
  mocks.transaction.mockImplementation(async (callback) =>
    callback({
      order: { updateMany: mocks.claimOrder },
      shippingImport: { updateMany: mocks.updateEntry },
    }),
  );
  mocks.findEntries.mockResolvedValue([{ orderId: "order-1" }]);
});
afterEach(() => vi.useRealTimers());

describe("MiCorreo import queue", () => {
  it("requires reviewed parcel data before a manual override of package capacity", () => {
    const outsideCapacity = { ...settings, maxItemsPerPackage: 1 };
    expect(() =>
      buildShippingImportPayload(order, outsideCapacity, context),
    ).toThrow(/capacidad/);
    expect(() =>
      buildShippingImportPayload(order, outsideCapacity, context, {
        manual: true,
      }),
    ).toThrow(/guardá el peso/);
    order.shippingPreparation = {
      streetName: "Calle",
      streetNumber: "123",
      weightGrams: 900,
      heightCm: 15,
      widthCm: 20,
      lengthCm: 30,
    };
    expect(
      buildShippingImportPayload(order, outsideCapacity, context, {
        manual: true,
      }).package.weight,
    ).toBe(900);
  });
  it("queues only a confirmed API order and never performs HTTP in the payment transaction", async () => {
    const upsert = vi
      .fn()
      .mockResolvedValue({ id: "import-1", status: "PENDING" });
    const tx = {
      order: { findUnique: vi.fn(async () => order) },
      shippingImport: { upsert },
    };
    await expect(
      enqueueShippingImport(
        tx as unknown as Prisma.TransactionClient,
        order.id,
      ),
    ).resolves.toMatchObject({ queued: true });
    expect(upsert).toHaveBeenCalledWith({
      where: { orderId: order.id },
      create: { orderId: order.id, extOrderId: order.id },
      update: {},
    });
    expect(mocks.send).not.toHaveBeenCalled();
    order = fixtureOrder({ status: "PENDING" });
    expect(
      await enqueueShippingImport(
        tx as unknown as Prisma.TransactionClient,
        order.id,
      ),
    ).toEqual({ queued: false });
    expect(upsert).toHaveBeenCalledTimes(1);
  });

  it("imports a frozen, authoritative payload after claims without paying, changing fulfilment or sending a shipment email", async () => {
    const result = await processShippingImport(order.id);
    expect(result).toMatchObject({
      status: "IMPORTED",
      imported: true,
      attempted: true,
    });
    expect(mocks.send).toHaveBeenCalledWith(
      expect.objectContaining({
        extOrderId: order.id,
        orderNumber: order.orderNumber,
        declaredValue: 30000.25,
        productType: "CP",
        sender: null,
        expectedContext: context,
        package: { weight: 500, height: 10, width: 20, length: 30 },
      }),
    );
    expect(entry).toMatchObject({
      status: "IMPORTED",
      attempts: 1,
      providerCustomerId: context.customerId,
      providerEnvironment: "test",
      externalShippingId: null,
      trackingNumber: null,
    });
    expect(entry.payload).toMatchObject({
      address: { streetName: "Calle Uno", streetNumber: "123" },
    });
    expect(entry.requestHash).toMatch(/^[a-f0-9]{64}$/);
    expect(mocks.claimOrder.mock.calls[0][0].data).toEqual({
      updatedAt: expect.any(Date),
    });
    expect(order.status).toBe("CONFIRMED");
    expect(order.trackingNumber).toBeNull();
    await processShippingImport(order.id);
    expect(mocks.send).toHaveBeenCalledTimes(1);
  });

  it.each([
    { status: "PENDING" },
    { status: "CANCELLED" },
    { shippingWorkflow: "micorreo_csv" },
    { shippingExportedAt: new Date() },
    { shippingBatchId: "batch-1" },
    { trackingNumber: "TRACK100" },
  ] as Partial<ImportOrder>[])(
    "does not import an ineligible order %j",
    async (overrides) => {
      order = fixtureOrder(overrides);
      expect(await processShippingImport(order.id)).toMatchObject({
        status: "BLOCKED",
        attempted: false,
      });
      expect(mocks.send).not.toHaveBeenCalled();
      expect(mocks.transaction).not.toHaveBeenCalled();
    },
  );

  it("blocks missing configuration, ambiguous free-form addresses, oversized parcels and unsupported express", async () => {
    mocks.context.mockReturnValue(null);
    expect(await processShippingImport(order.id)).toMatchObject({
      status: "BLOCKED",
    });
    mocks.context.mockReturnValue(context);
    for (const overrides of [
      { shippingPreparation: null },
      { shippingMethod: "express" },
      {
        shippingPreparation: {
          streetName: "Calle",
          streetNumber: "100",
          floor: "1234",
        },
      },
    ]) {
      order = fixtureOrder(overrides as Partial<ImportOrder>);
      entry.status = "PENDING";
      expect(await processShippingImport(order.id)).toMatchObject({
        status: "BLOCKED",
      });
    }
    expect(() =>
      buildShippingImportPayload(
        fixtureOrder(),
        { ...settings, packageWeightGrams: 25001 },
        context,
      ),
    ).toThrow(/25 kg/);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("never retries an ambiguous response or a process that stopped after claiming the mutation", async () => {
    mocks.send.mockRejectedValueOnce(
      new CorreoShipmentImportError("UNKNOWN", 503, true),
    );
    expect(await processShippingImport(order.id)).toMatchObject({
      status: "UNKNOWN",
      attempted: true,
    });
    expect(
      await processShippingImport(order.id, { manual: true }),
    ).toMatchObject({ status: "UNKNOWN", attempted: false });
    expect(mocks.send).toHaveBeenCalledTimes(1);
    entry.status = "PROCESSING";
    entry.updatedAt = new Date(Date.now() - 91_000);
    expect(await processShippingImport(order.id)).toMatchObject({
      status: "UNKNOWN",
      attempted: false,
    });
    expect(mocks.send).toHaveBeenCalledTimes(1);
  });

  it("requires an explicit retry after a definite rejection and refreshes corrected data safely", async () => {
    mocks.send.mockRejectedValueOnce(
      new CorreoShipmentImportError("REJECTED", 400, false),
    );
    expect(await processShippingImport(order.id)).toMatchObject({
      status: "FAILED",
    });
    expect(await processShippingImport(order.id)).toMatchObject({
      status: "FAILED",
      attempted: false,
    });
    order = fixtureOrder({
      shippingPreparation: { streetName: "Calle nueva", streetNumber: "300" },
    });
    expect(
      await processShippingImport(order.id, { manual: true }),
    ).toMatchObject({ status: "IMPORTED" });
    expect(mocks.send).toHaveBeenCalledTimes(2);
    expect(mocks.send.mock.calls[1][0].address.streetName).toBe("Calle nueva");
  });

  it("blocks account changes and failed optimistic claims before any HTTP request", async () => {
    entry.providerCustomerId = "another-account";
    expect(
      await processShippingImport(order.id, { manual: true }),
    ).toMatchObject({ status: "BLOCKED", attempted: false });
    entry.status = "PENDING";
    entry.providerCustomerId = null;
    mocks.claimOrder.mockResolvedValue({ count: 0 });
    expect(await processShippingImport(order.id)).toMatchObject({
      status: "BUSY",
      attempted: false,
    });
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("contains persistence failures after remote success rather than risking a duplicate import", async () => {
    mocks.updateEntry
      .mockImplementationOnce(async ({ data }) => {
        Object.assign(entry, data, { attempts: 1 });
        return { count: 1 };
      })
      .mockRejectedValueOnce(new Error("database unavailable"));
    expect(await processShippingImport(order.id)).toMatchObject({
      status: "UNKNOWN",
    });
    expect(entry.status).toBe("UNKNOWN");
    vi.setSystemTime(Date.now() + 91_000);
    expect(await processShippingImport(order.id)).toMatchObject({
      status: "UNKNOWN",
      attempted: false,
    });
    expect(mocks.send).toHaveBeenCalledTimes(1);
  });

  it("bounds the queue and reserves enough time instead of starting an unfinishable mutation", async () => {
    expect(
      await runPendingShippingImports({ deadline: Date.now() + 1000 }),
    ).toMatchObject({ processed: 0, hasMore: true });
    expect(mocks.send).not.toHaveBeenCalled();
    expect(await runPendingShippingImports({ limit: 10000 })).toMatchObject({
      processed: 1,
      imported: 1,
    });
    expect(mocks.findEntries.mock.calls[1][0].take).toBe(11);
  });
});
