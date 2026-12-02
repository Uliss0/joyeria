import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  batches: vi.fn(),
  download: vi.fn(),
  create: vi.fn(),
  preview: vi.fn(),
  profile: vi.fn(),
  saveProfile: vi.fn(),
}));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth/config", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    shippingBatch: { findMany: mocks.batches, findUnique: mocks.download },
    shippingCsvProfile: {
      findUnique: mocks.profile,
      upsert: mocks.saveProfile,
    },
  },
}));
vi.mock("@/lib/shipping/bulk-export", async (original) => ({
  ...(await original<typeof import("@/lib/shipping/bulk-export")>()),
  createShippingBatch: mocks.create,
  previewBatch: mocks.preview,
}));
import { GET as listBatches, POST as createBatch } from "./route";
import { GET as downloadBatch } from "./[batchId]/download/route";
import { GET as getProfile, PUT as putProfile } from "../csv-profile/route";
import { GET as previewBatch } from "./preview/route";

const params = { params: Promise.resolve({ batchId: "batch-1" }) };
const profile = {
  headers: ["Pedido", "Nombre", "Domicilio", "CP", "Peso"],
  delimiter: ";",
  includeBom: false,
  includeHeader: true,
  confirmed: true,
  weightUnit: "g",
  decimalSeparator: ".",
  provinceFormat: "code",
  serviceValues: { standard: "CP", express: "EX" },
  columns: [
    { header: "Pedido", source: "orderNumber" },
    { header: "Nombre", source: "recipientName" },
    { header: "Domicilio", source: "address" },
    { header: "CP", source: "postalCode" },
    { header: "Peso", source: "weight" },
  ],
};
function request(body: unknown, method = "POST") {
  return new Request("https://shop.example/api/admin/shipping/batches", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({ user: { id: "admin-1", role: "ADMIN" } });
  mocks.batches.mockResolvedValue([
    {
      id: "batch-1",
      filename: "original.csv",
      status: "EXPORTED",
      orderNumbers: ["MOK-001"],
      createdAt: new Date("2026-11-04T12:00:00Z"),
    },
  ]);
  mocks.download.mockResolvedValue({
    csvContent: '"Pedido";"Nombre"\r\n"MOK-001";"Ana original"\r\n',
    filename: "original.csv",
  });
  mocks.profile.mockResolvedValue({ config: profile });
  mocks.saveProfile.mockResolvedValue({});
  mocks.create.mockResolvedValue({
    batch: { id: "batch-1", filename: "original.csv" },
  });
  mocks.preview.mockResolvedValue({ preview: [], profile });
});

describe("bulk shipment APIs authorization and immutable downloads", () => {
  it.each([null, "USER", "CONTENT_MANAGER"])(
    "blocks %s from recipient exports, templates and batch creation",
    async (role) => {
      mocks.session.mockResolvedValue(
        role ? { user: { id: "user-1", role } } : null,
      );
      expect((await listBatches()).status).toBe(401);
      expect(
        (await createBatch(request({ orderIds: ["order-1"] }))).status,
      ).toBe(401);
      expect(
        (
          await downloadBatch(
            new Request("https://shop.example/download"),
            params,
          )
        ).status,
      ).toBe(401);
      expect((await getProfile()).status).toBe(401);
      expect((await putProfile(request(profile, "PUT"))).status).toBe(401);
      expect(
        (
          await previewBatch(
            new Request("https://shop.example/preview?ids=order-1"),
          )
        ).status,
      ).toBe(401);
      expect(mocks.batches).not.toHaveBeenCalled();
      expect(mocks.create).not.toHaveBeenCalled();
      expect(mocks.download).not.toHaveBeenCalled();
      expect(mocks.saveProfile).not.toHaveBeenCalled();
    },
  );

  it("validates bounded selection and a boolean reexport acknowledgement before creating anything", async () => {
    expect(
      (await createBatch(request({ orderIds: ["order-1", "order-1"] }))).status,
    ).toBe(400);
    expect(
      (
        await createBatch(
          request({ orderIds: ["order-1"], confirmReexport: "yes" }),
        )
      ).status,
    ).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
    const response = await createBatch(
      request({
        orderIds: ["order-1"],
        confirmReexport: true,
        status: "SHIPPED",
      }),
    );
    expect(response.status).toBe(201);
    expect(mocks.create).toHaveBeenCalledWith(["order-1"], "admin-1", true);
    expect(await response.json()).toMatchObject({
      downloadUrl: "/api/admin/shipping/batches/batch-1/download",
    });
  });

  it("returns field-specific preparation errors and a no-cache batch history", async () => {
    mocks.create.mockResolvedValue({
      issues: [
        {
          orderId: "order-1",
          orderNumber: "MOK-001",
          fields: ["Altura: completar."],
        },
      ],
    });
    const response = await createBatch(request({ orderIds: ["order-1"] }));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      issues: [{ fields: ["Altura: completar."] }],
    });
    const list = await listBatches();
    expect(list.headers.get("Cache-Control")).toBe("no-store");
    expect(await list.json()).toMatchObject({
      batches: [{ orderCount: 1, orderNumbers: ["MOK-001"] }],
    });
  });

  it("redownloads only the stored immutable CSV, sanitizes its filename and never consults current orders", async () => {
    mocks.download.mockResolvedValue({
      csvContent: "original buyer snapshot\r\n",
      filename: 'bad"\r\nheader.csv',
    });
    const response = await downloadBatch(
      new Request("https://shop.example/download"),
      params,
    );
    expect(await response.text()).toBe("original buyer snapshot\r\n");
    expect(response.headers.get("content-type")).toBe(
      "text/csv; charset=utf-8",
    );
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).not.toMatch(/[\r\n]/);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.preview).not.toHaveBeenCalled();
    mocks.download.mockResolvedValue(null);
    expect(
      (
        await downloadBatch(
          new Request("https://shop.example/download"),
          params,
        )
      ).status,
    ).toBe(404);
  });

  it("persists only validated profile fields and returns safe template metadata", async () => {
    const response = await putProfile(
      request(
        {
          ...profile,
          apiKey: "not-a-profile-field",
          columns: profile.columns.map((column) => ({
            ...column,
            internalSecret: "not-a-column-field",
          })),
        },
        "PUT",
      ),
    );
    expect(response.status).toBe(200);
    const config = mocks.saveProfile.mock.calls[0][0].create.config;
    expect(config).not.toHaveProperty("apiKey");
    expect(config.columns[0]).not.toHaveProperty("internalSecret");
    const get = await getProfile();
    expect(get.headers.get("Cache-Control")).toBe("no-store");
    expect(await get.json()).toMatchObject({
      profile,
      fields: expect.any(Array),
    });
  });
});
