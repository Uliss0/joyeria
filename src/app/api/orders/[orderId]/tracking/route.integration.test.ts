import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ session: vi.fn(), refresh: vi.fn() }));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth/config", () => ({ authOptions: {} }));
vi.mock("@/lib/shipping/tracking", () => ({
  refreshOrderTracking: mocks.refresh,
}));
import { POST } from "./route";
const context = { params: Promise.resolve({ orderId: "order-1" }) };
const request = () =>
  new Request("https://shop.example/api/orders/order-1/tracking", {
    method: "POST",
  });
beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockResolvedValue({ user: { id: "owner-1", role: "USER" } });
  mocks.refresh.mockResolvedValue({
    httpStatus: 200,
    payload: {
      orderStatus: "DELIVERED",
      tracking: { status: "ENTREGADO" },
      checkedAt: "2026-11-03T15:00:00Z",
    },
  });
});
describe("owner/admin carrier tracking route", () => {
  it("requires login before invoking the tracking service", async () => {
    mocks.session.mockResolvedValue(null);
    expect((await POST(request(), context)).status).toBe(401);
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it("forwards authenticated ownership and returns the updated commercial status", async () => {
    const response = await POST(request(), context);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.refresh).toHaveBeenCalledWith("order-1", {
      actor: { id: "owner-1", role: "USER" },
    });
    expect(await response.json()).toMatchObject({
      orderStatus: "DELIVERED",
      tracking: { status: "ENTREGADO" },
    });
  });
  it("preserves a controlled service error and cached snapshot", async () => {
    mocks.refresh.mockResolvedValue({
      httpStatus: 502,
      payload: {
        tracking: { status: "ADMITIDO" },
        checkedAt: null,
        stale: true,
        message: "Correo no respondió.",
      },
    });
    const response = await POST(request(), context);
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      stale: true,
      tracking: { status: "ADMITIDO" },
    });
  });
  it("sanitizes database and session errors", async () => {
    mocks.refresh.mockRejectedValue(new Error("private database details"));
    const response = await POST(request(), context);
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("private");
  });
});
