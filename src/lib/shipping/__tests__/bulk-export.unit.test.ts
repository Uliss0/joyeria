import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  settings: vi.fn(),
  profile: vi.fn(),
  findOrders: vi.fn(),
  transaction: vi.fn(),
  createBatch: vi.fn(),
  updateOrder: vi.fn(),
  transactionOrders: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    shippingCsvProfile: { findUnique: mocks.profile },
    order: { findMany: mocks.findOrders },
    $transaction: mocks.transaction,
  },
}));
vi.mock("../settings", async (original) => ({
  ...(await original<typeof import("../settings")>()),
  getShippingSettings: mocks.settings,
}));
import { DEFAULT_SHIPPING_CONFIG } from "../settings";
import {
  createShippingBatch,
  getOrderPreparation,
  orderCsvRow,
  orderExportIssues,
  parseOrderIds,
  parsePreparation,
  preparationIssues,
  previewBatch,
} from "../bulk-export";
import type { MiCorreoCsvProfile } from "../csv-format";

type BulkOrder = Parameters<typeof getOrderPreparation>[0];
const settings = {
  ...DEFAULT_SHIPPING_CONFIG,
  packageWeightGrams: 500,
  packageHeightCm: 10,
  packageWidthCm: 20,
  packageLengthCm: 30,
  maxItemsPerPackage: 4,
};
function order(overrides: Partial<BulkOrder> = {}): BulkOrder {
  return {
    id: "order-1",
    orderNumber: "MOK-001",
    status: "CONFIRMED",
    subtotal: new Prisma.Decimal("30000.25"),
    contactEmail: "contact@example.test",
    shippingMethod: "standard",
    shippingWorkflow: "micorreo_csv",
    shippingPreparation: null,
    shippingExportedAt: null,
    shippingBatchId: null,
    updatedAt: new Date("2026-11-04T12:00:00Z"),
    trackingNumber: null,
    user: { email: "account@example.test" },
    shippingAddress: {
      id: "address-1",
      userId: "user-1",
      type: "SHIPPING",
      firstName: "Ana",
      lastName: "Pérez",
      company: null,
      address1: "Calle Uno 123",
      address2: "Piso 1",
      city: "Córdoba",
      state: "Córdoba",
      zipCode: "5000",
      country: "Argentina",
      phone: "+54 351 5551234",
      isDefault: false,
      isSaved: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    items: [{ quantity: 2 }],
    ...overrides,
  };
}
const profile: MiCorreoCsvProfile = {
  headers: [
    "Pedido",
    "Destinatario",
    "Kg",
    "Valor",
    "Provincia",
    "Servicio",
    "Domicilio",
    "CP",
  ],
  delimiter: ";",
  includeBom: true,
  includeHeader: true,
  confirmed: true,
  weightUnit: "kg",
  decimalSeparator: ",",
  provinceFormat: "code",
  serviceValues: { standard: "CP", express: "EX" },
  columns: [
    { header: "Pedido", source: "orderNumber" },
    { header: "Destinatario", source: "recipientName" },
    { header: "Kg", source: "weight" },
    { header: "Valor", source: "declaredValue" },
    { header: "Provincia", source: "provinceCode" },
    { header: "Servicio", source: "service" },
    { header: "Domicilio", source: "address" },
    { header: "CP", source: "postalCode" },
  ],
};
function prepared(value = order()) {
  return {
    ...getOrderPreparation(value, settings),
    streetName: "Calle Uno",
    streetNumber: "123",
  };
}
let rows: BulkOrder[];

beforeEach(() => {
  vi.clearAllMocks();
  rows = [order({ shippingPreparation: { ...prepared() } })];
  mocks.settings.mockResolvedValue(settings);
  mocks.profile.mockResolvedValue({ config: profile });
  mocks.findOrders.mockImplementation(async () => rows);
  mocks.transactionOrders.mockImplementation(async () => rows);
  mocks.updateOrder.mockResolvedValue({ count: 1 });
  mocks.createBatch.mockImplementation(async ({ data }) => ({
    ...data,
    id: "batch-1",
    createdAt: new Date("2026-11-04T13:00:00Z"),
  }));
  mocks.transaction.mockImplementation(async (callback) =>
    callback({
      order: {
        findMany: mocks.transactionOrders,
        updateMany: mocks.updateOrder,
      },
      shippingBatch: { create: mocks.createBatch },
    }),
  );
});

describe("bulk export preparation and invariants", () => {
  it("uses contact snapshots and configured parcel defaults without guessing street/height or declaring less", () => {
    const result = getOrderPreparation(
      order({
        shippingPreparation: {
          declaredValue: 1,
          apiKey: "do-not-copy",
          city: "Rosario",
        },
      }),
      settings,
    );
    expect(result).toMatchObject({
      recipientEmail: "contact@example.test",
      recipientPhone: "543515551234",
      streetName: "",
      streetNumber: "",
      weightGrams: 500,
      declaredValue: 30000.25,
      city: "Rosario",
    });
    expect(result).not.toHaveProperty("apiKey");
    expect(preparationIssues(result)).toEqual(
      expect.arrayContaining(["Calle: completar.", "Altura: completar."]),
    );
  });

  it("normalizes preparation but rejects underdeclared goods, injected formulas and invalid package limits", () => {
    expect(
      parsePreparation(
        { ...prepared(), provinceCode: "x", postalCode: " x5000abc " },
        order(),
      ),
    ).toMatchObject({
      provinceCode: "X",
      postalCode: "X5000ABC",
      declaredValue: 30000.25,
    });
    expect(() =>
      parsePreparation({ ...prepared(), declaredValue: 1 }, order()),
    ).toThrow(/valor real/);
    expect(() =>
      parsePreparation(
        { ...prepared(), recipientName: "=HYPERLINK(1)" },
        order(),
      ),
    ).toThrow(/fórmula/);
    expect(
      preparationIssues({
        ...prepared(),
        heightCm: 150,
        widthCm: 150,
        lengthCm: 1,
      }),
    ).toContain("El paquete supera los 300 cm sumando sus lados.");
  });

  it("rejects pending and shipped orders, the API workflow and existing tracking", () => {
    for (const fixture of [
      order({ status: "PENDING" }),
      order({ shippingWorkflow: "api" }),
      order({ status: "SHIPPED" }),
      order({ trackingNumber: "TRACK100" }),
    ])
      expect(
        orderExportIssues(fixture, settings, prepared(fixture)).length,
      ).toBeGreaterThan(0);
    expect(orderExportIssues(order(), settings, prepared())).toEqual([]);
  });

  it("maps configured units, decimals, province, service and constants in exact template order", () => {
    expect(orderCsvRow(order(), prepared(), profile)).toEqual([
      "MOK-001",
      "Ana Pérez",
      "0,5",
      "30000,25",
      "X",
      "CP",
      "Calle Uno 123",
      "5000",
    ]);
    const customized = {
      ...profile,
      columns: [
        ...profile.columns.slice(0, 4),
        { header: "Provincia", source: "provinceName" },
        { header: "Servicio", source: "constant", value: "Domicilio" },
        ...profile.columns.slice(6),
      ],
    };
    expect(orderCsvRow(order(), prepared(), customized).slice(4, 6)).toEqual([
      "Córdoba",
      "Domicilio",
    ]);
    const adaptive = {
      ...profile,
      columns: profile.columns.map((column, index) =>
        index === 4 ? { ...column, source: "province" } : column,
      ),
    };
    expect(orderCsvRow(order(), prepared(), adaptive)[4]).toBe("X");
    expect(
      orderCsvRow(order(), prepared(), {
        ...adaptive,
        provinceFormat: "name",
      })[4],
    ).toBe("Córdoba");
    expect(() =>
      orderCsvRow(order({ orderNumber: "@BAD" }), prepared(), profile),
    ).toThrow(/no admitido/);
  });

  it("requires distinct bounded order ids and rejects missing template-required data during preview", async () => {
    for (const ids of [
      [],
      ["same", "same"],
      Array.from({ length: 101 }, (_, i) => `id-${i}`),
      [1],
    ])
      expect(() => parseOrderIds(ids)).toThrow();
    mocks.profile.mockResolvedValue({
      config: {
        ...profile,
        headers: [...profile.headers, "Documento"],
        columns: [
          ...profile.columns,
          { header: "Documento", source: "documentNumber" },
        ],
      },
    });
    expect((await previewBatch(["order-1"])).preview[0]).toMatchObject({
      eligible: false,
      issues: [expect.stringContaining("Documento")],
    });
  });

  it("does not export without a confirmed template or explicit reexport consent", async () => {
    mocks.profile.mockResolvedValue({
      config: { ...profile, confirmed: false },
    });
    await expect(
      createShippingBatch(["order-1"], "admin-1", false),
    ).rejects.toMatchObject({ status: 422 });
    expect(mocks.transaction).not.toHaveBeenCalled();
    mocks.profile.mockResolvedValue({ config: profile });
    rows[0].shippingExportedAt = new Date();
    await expect(
      createShippingBatch(["order-1"], "admin-1", false),
    ).rejects.toMatchObject({ status: 409 });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("stores immutable content and only export metadata, leaving fulfilment, stock and mail untouched", async () => {
    await expect(
      createShippingBatch(["order-1"], "admin-1", false),
    ).resolves.toEqual({
      batch: {
        id: "batch-1",
        filename: expect.stringMatching(/^micorreo-.*\.csv$/),
      },
    });
    const stored = mocks.createBatch.mock.calls[0][0].data;
    expect(stored).toMatchObject({
      createdBy: "admin-1",
      orderIds: ["order-1"],
      orderNumbers: ["MOK-001"],
      profile: { confirmed: true },
    });
    expect(stored.csvContent).toContain('"30000,25"');
    expect(mocks.updateOrder.mock.calls[0][0].data).toEqual({
      shippingWorkflow: "micorreo_csv",
      shippingBatchId: "batch-1",
      shippingExportedAt: new Date("2026-11-04T13:00:00Z"),
    });
    expect(rows[0].status).toBe("CONFIRMED");
  });

  it("rejects a changed snapshot before creation and a lost optimistic claim during the transaction", async () => {
    mocks.transactionOrders.mockResolvedValueOnce([
      order({ updatedAt: new Date("2026-11-04T12:01:00Z") }),
    ]);
    await expect(
      createShippingBatch(["order-1"], "admin-1", false),
    ).rejects.toMatchObject({ status: 409 });
    expect(mocks.createBatch).not.toHaveBeenCalled();
    mocks.updateOrder.mockResolvedValue({ count: 0 });
    await expect(
      createShippingBatch(["order-1"], "admin-1", false),
    ).rejects.toMatchObject({ status: 409 });
    expect(mocks.updateOrder.mock.calls[0][0].where).toMatchObject({
      updatedAt: rows[0].updatedAt,
      status: "CONFIRMED",
      shippingWorkflow: "micorreo_csv",
      shippingBatchId: null,
      trackingNumber: null,
    });
  });

  it("rejects switching to API during CSV preparation even when the timestamp is unchanged", async () => {
    mocks.transactionOrders.mockResolvedValueOnce([
      { ...rows[0], shippingWorkflow: "api" },
    ]);
    await expect(
      createShippingBatch(["order-1"], "admin-1", false),
    ).rejects.toMatchObject({ status: 409 });
    expect(mocks.createBatch).not.toHaveBeenCalled();
    expect(mocks.updateOrder).not.toHaveBeenCalled();
  });

  it.each(["PROCESSING", "UNKNOWN", "IMPORTED"])(
    "rejects a concurrent %s API import at the final CSV claim",
    async (importStatus) => {
      // The initial preview is still eligible CSV. An import state can change
      // independently from Order.updatedAt while the transaction is preparing.
      mocks.updateOrder.mockImplementationOnce(async ({ where }) => {
        const importAllowed = where.OR.some(
          (condition: Record<string, any>) => {
            const stateFilter = condition.shippingImport?.is?.status;
            return stateFilter?.in?.includes(importStatus);
          },
        );
        return { count: importAllowed ? 1 : 0 };
      });
      await expect(
        createShippingBatch(["order-1"], "admin-1", false),
      ).rejects.toMatchObject({ status: 409 });
    },
  );
});
