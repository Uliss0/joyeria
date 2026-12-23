import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  refresh: vi.fn(),
  configuration: vi.fn(),
  retry: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { order: { findMany: mocks.findMany } },
}));
vi.mock("@/lib/notifications/orders", () => ({
  retryPendingOrderNotifications: mocks.retry,
}));
vi.mock("../tracking", () => ({
  refreshOrderTracking: mocks.refresh,
  TRACKING_TTL_MS: 15 * 60_000,
}));
vi.mock("../imports", () => ({
  runPendingShippingImports: vi
    .fn()
    .mockResolvedValue({ processed: 0, imported: 0, blocked: 0, unknown: 0 }),
}));
vi.mock("../correo-argentino", () => ({
  getCorreoConfigurationStatus: mocks.configuration,
}));
import {
  getShippingAutomationStatus,
  isAuthorizedShippingCron,
  runShippingAutomation,
} from "../tracking-automation";
import { runPendingShippingImports } from "../imports";
const secret = "shipping-cron-fixture-secret-at-least-32-characters";
const request = (token?: string) =>
  new Request("https://shop.example/api/cron/shipping", {
    headers: token === undefined ? {} : { Authorization: token },
  });
beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-03T15:00:00Z"));
  vi.stubEnv("SHIPPING_AUTOMATION_ENABLED", "true");
  vi.stubEnv("CRON_SECRET", secret);
  mocks.configuration.mockReturnValue({ trackingConfigured: true });
  mocks.findMany.mockResolvedValue([{ id: "order-a" }, { id: "order-b" }]);
  mocks.refresh.mockResolvedValue({
    httpStatus: 200,
    payload: { cached: false },
  });
  mocks.retry.mockResolvedValue({
    processedOrders: 1,
    sent: 1,
    failed: 0,
    ready: true,
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
describe("shipping automation", () => {
  it("requires a sufficiently long exact bearer secret and never exposes it in diagnostics", () => {
    expect(isAuthorizedShippingCron(request())).toBe(false);
    expect(isAuthorizedShippingCron(request("Bearer wrong"))).toBe(false);
    expect(isAuthorizedShippingCron(request(`Bearer ${secret}`))).toBe(true);
    expect(JSON.stringify(getShippingAutomationStatus())).not.toContain(secret);
    vi.stubEnv("CRON_SECRET", "short");
    expect(isAuthorizedShippingCron(request("Bearer short"))).toBe(false);
    expect(getShippingAutomationStatus().cronConfigured).toBe(false);
  });
  it("is disabled by default, while an explicit admin force can run it manually", async () => {
    vi.stubEnv("SHIPPING_AUTOMATION_ENABLED", "false");
    expect(await runShippingAutomation()).toMatchObject({
      skipped: true,
      processed: 0,
    });
    expect(mocks.findMany).not.toHaveBeenCalled();
    expect(mocks.retry).not.toHaveBeenCalled();
    expect(runPendingShippingImports).not.toHaveBeenCalled();
    expect(await runShippingAutomation({ force: true })).toMatchObject({
      skipped: false,
      processed: 2,
    });
  });
  it("processes confirmed-payment imports in a bounded batch before tracking and exposes the outcome", async () => {
    vi.mocked(runPendingShippingImports).mockResolvedValueOnce({
      processed: 1,
      imported: 1,
      blocked: 0,
      unknown: 0,
      hasMore: true,
    });
    const result = await runShippingAutomation();
    expect(result).toMatchObject({
      imports: { processed: 1, imported: 1, hasMore: true },
    });
    expect(runPendingShippingImports).toHaveBeenCalledWith({
      limit: 2,
      deadline: Date.now() + 25_000,
    });
    expect(mocks.refresh).toHaveBeenCalled();
    expect(mocks.retry).toHaveBeenCalled();
  });
  it("only queues due shipped orders in fair oldest-attempt order and retries mails within the same deadline", async () => {
    const result = await runShippingAutomation({ limit: 1 });
    expect(result).toMatchObject({
      processed: 1,
      refreshed: 1,
      failed: 0,
      hasMore: true,
    });
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "SHIPPED",
          shippingWorkflow: "api",
          trackingCompletedAt: null,
          trackingNumber: { not: null },
          AND: expect.any(Array),
        }),
        orderBy: [
          { trackingAttemptedAt: { sort: "asc", nulls: "first" } },
          { createdAt: "asc" },
          { id: "asc" },
        ],
        take: 2,
      }),
    );
    expect(mocks.refresh).toHaveBeenCalledWith("order-a", {
      automatic: true,
      deadline: Date.now() + 45_000,
    });
    expect(mocks.retry).toHaveBeenCalledWith({
      limit: 5,
      deadline: Date.now() + 45_000,
    });
  });
  it("contains per-shipment errors and still processes the rest and retries mail", async () => {
    mocks.refresh.mockRejectedValueOnce(new Error("private provider details"));
    expect(await runShippingAutomation()).toMatchObject({
      processed: 2,
      refreshed: 1,
      failed: 1,
    });
    expect(mocks.retry).toHaveBeenCalled();
  });
  it("keeps email retries operational when tracking credentials are missing", async () => {
    mocks.configuration.mockReturnValue({ trackingConfigured: false });
    expect(await runShippingAutomation()).toMatchObject({
      processed: 0,
      trackingConfigured: false,
    });
    expect(mocks.findMany).not.toHaveBeenCalled();
    expect(mocks.retry).toHaveBeenCalled();
  });
  it("does not start another carrier request when insufficient time remains", async () => {
    mocks.refresh.mockImplementationOnce(async () => {
      vi.setSystemTime(Date.now() + 20_000);
      return { httpStatus: 200, payload: { cached: false } };
    });
    expect(await runShippingAutomation()).toMatchObject({
      processed: 1,
      hasMore: true,
    });
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(mocks.retry).toHaveBeenCalledWith(
      expect.objectContaining({
        deadline: new Date("2026-11-03T15:00:45Z").getTime(),
      }),
    );
  });
  it("clamps arbitrary batch sizes and obeys a shorter request deadline", async () => {
    expect(
      await runShippingAutomation({
        limit: 1000000,
        deadline: Date.now() + 1000,
      }),
    ).toMatchObject({ processed: 0, hasMore: true });
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 21 }),
    );
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});
