import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  findSettings: vi.fn(),
  saveSettings: vi.fn(),
  connection: vi.fn(),
}));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth/config", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    shippingSettings: {
      findUnique: mocks.findSettings,
      upsert: mocks.saveSettings,
    },
  },
}));
vi.mock("@/lib/shipping/correo-argentino", () => ({
  getCorreoConfigurationStatus: mocks.connection,
}));
import { DEFAULT_SHIPPING_CONFIG } from "@/lib/shipping/settings";
import { GET, PUT } from "./route";

function request(config: unknown = DEFAULT_SHIPPING_CONFIG) {
  return new Request("https://shop.example/api/admin/shipping", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({ user: { id: "admin-a", role: "ADMIN" } });
  mocks.findSettings.mockResolvedValue(null);
  mocks.connection.mockReturnValue({
    enabled: false,
    ratesConfigured: false,
    trackingConfigured: false,
    originConfigured: false,
    environment: null,
  });
  mocks.saveSettings.mockResolvedValue({});
});

describe("admin shipping endpoint", () => {
  it.each([
    null,
    { user: { id: "user-a", role: "USER" } },
    { user: { id: "content-a", role: "CONTENT_MANAGER" } },
  ])("restricts read and write operations to admins", async (session) => {
    mocks.session.mockResolvedValue(session);
    expect((await GET()).status).toBe(401);
    expect((await PUT(request())).status).toBe(401);
    expect(mocks.findSettings).not.toHaveBeenCalled();
    expect(mocks.saveSettings).not.toHaveBeenCalled();
  });

  it("returns configuration and sanitized connection status without caching", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      config: DEFAULT_SHIPPING_CONFIG,
      connection: mocks.connection(),
    });
  });

  it("persists only validated configuration fields", async () => {
    const response = await PUT(
      request({
        ...DEFAULT_SHIPPING_CONFIG,
        standardCost: 6500,
        username: "must-not-persist",
        password: "must-not-persist",
      }),
    );
    expect(response.status).toBe(200);
    const config = { ...DEFAULT_SHIPPING_CONFIG, standardCost: 6500 };
    expect(mocks.saveSettings).toHaveBeenCalledWith({
      where: { id: "default" },
      create: { id: "default", config },
      update: { config },
    });
  });

  it("requires server credentials before enabling carrier mode", async () => {
    const config = {
      ...DEFAULT_SHIPPING_CONFIG,
      mode: "correo",
      originPostalCode: "1757",
      packageWeightGrams: 500,
      packageHeightCm: 10,
      packageWidthCm: 20,
      packageLengthCm: 30,
      maxItemsPerPackage: 4,
    };
    expect((await PUT(request(config))).status).toBe(400);
    expect(mocks.saveSettings).not.toHaveBeenCalled();
    mocks.connection.mockReturnValue({ ratesConfigured: true });
    expect((await PUT(request(config))).status).toBe(200);
    expect(mocks.saveSettings).toHaveBeenCalledOnce();
  });

  it("rejects invalid tariffs without persisting them", async () => {
    expect(
      (await PUT(request({ ...DEFAULT_SHIPPING_CONFIG, standardCost: -100 })))
        .status,
    ).toBe(400);
    expect(mocks.saveSettings).not.toHaveBeenCalled();
  });
});
