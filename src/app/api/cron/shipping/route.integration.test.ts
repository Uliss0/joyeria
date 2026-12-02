import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ authorized: vi.fn(), run: vi.fn() }));
vi.mock("@/lib/shipping/tracking-automation", () => ({
  isAuthorizedShippingCron: mocks.authorized,
  runShippingAutomation: mocks.run,
}));
import { GET, POST } from "./route";
const request = (suffix = "") =>
  new Request(`https://shop.example/api/cron/shipping${suffix}`, {
    method: "POST",
  });
beforeEach(() => {
  vi.resetAllMocks();
  mocks.authorized.mockReturnValue(true);
  mocks.run.mockResolvedValue({ enabled: true, processed: 2, failed: 0 });
});
describe("protected shipping cron endpoint", () => {
  it("rejects unauthorized requests without touching shipment or mail state", async () => {
    mocks.authorized.mockReturnValue(false);
    const response = await POST(request());
    expect(response.status).toBe(401);
    expect(mocks.run).not.toHaveBeenCalled();
  });
  it.each([GET, POST])(
    "supports a scheduled request with bounded batch input",
    async (handler) => {
      const response = await handler(request("?limit=3"));
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(mocks.run).toHaveBeenCalledWith({ limit: 3 });
      expect(await response.json()).toMatchObject({ processed: 2 });
    },
  );
  it("returns controlled errors without leaking internal provider details", async () => {
    mocks.run.mockRejectedValue(new Error("secret db details"));
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain("secret");
  });
});
