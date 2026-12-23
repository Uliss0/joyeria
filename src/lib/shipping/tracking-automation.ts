import { createHash, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { retryPendingOrderNotifications } from "@/lib/notifications/orders";
import { getCorreoConfigurationStatus } from "./correo-argentino";
import { refreshOrderTracking, TRACKING_TTL_MS } from "./tracking";
import { runPendingShippingImports } from "./imports";

const RUN_BUDGET_MS = 45_000;
const TRACKING_BUDGET_MS = 30_000;
const MAX_TRACKING_REQUEST_MS = 17_000;
const DEFAULT_BATCH_SIZE = 10;

export function getShippingAutomationStatus() {
  return {
    enabled: process.env.SHIPPING_AUTOMATION_ENABLED === "true",
    cronConfigured: Boolean(
      process.env.CRON_SECRET && process.env.CRON_SECRET.length >= 32,
    ),
    trackingConfigured: getCorreoConfigurationStatus().trackingConfigured,
    intervalMinutes: TRACKING_TTL_MS / 60_000,
  };
}

export function isAuthorizedShippingCron(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const authorization = req.headers.get("authorization");
  if (!secret || secret.length < 32 || !authorization?.startsWith("Bearer "))
    return false;
  return timingSafeEqual(
    createHash("sha256").update(authorization.slice(7)).digest(),
    createHash("sha256").update(secret).digest(),
  );
}

/** Due orders sorted by last attempt prevent slow/failing orders from starving others. */
export async function runShippingAutomation(
  options: { limit?: number; deadline?: number; force?: boolean } = {},
) {
  const status = getShippingAutomationStatus();
  if (!status.enabled && !options.force)
    return {
      ...status,
      skipped: true,
      processed: 0,
      refreshed: 0,
      failed: 0,
      hasMore: false,
    };
  const startedAt = Date.now();
  const deadline = Math.min(
    options.deadline ?? startedAt + RUN_BUDGET_MS,
    startedAt + RUN_BUDGET_MS,
  );
  const imports = await runPendingShippingImports({
    limit: 2,
    deadline: Math.min(deadline, startedAt + 25000),
  });
  const trackingDeadline = Math.min(
    deadline,
    startedAt + TRACKING_BUDGET_MS + 5000,
  );
  const limit = Number.isSafeInteger(options.limit)
    ? Math.max(1, Math.min(20, options.limit!))
    : DEFAULT_BATCH_SIZE;
  const cutoff = new Date(startedAt - TRACKING_TTL_MS);
  const due = status.trackingConfigured
    ? await prisma.order.findMany({
        where: {
          status: "SHIPPED",
          shippingWorkflow: "api",
          trackingNumber: { not: null },
          trackingCompletedAt: null,
          AND: [
            {
              OR: [
                { trackingAttemptedAt: null },
                { trackingAttemptedAt: { lte: cutoff } },
              ],
            },
            {
              OR: [
                { trackingCheckedAt: null },
                { trackingCheckedAt: { lte: cutoff } },
              ],
            },
          ],
        },
        orderBy: [
          { trackingAttemptedAt: { sort: "asc", nulls: "first" } },
          { createdAt: "asc" },
          { id: "asc" },
        ],
        take: limit + 1,
        select: { id: true },
      })
    : [];
  let processed = 0;
  let refreshed = 0;
  let failed = 0;
  for (const order of due.slice(0, limit)) {
    if (trackingDeadline - Date.now() < MAX_TRACKING_REQUEST_MS) break;
    processed += 1;
    try {
      const result = await refreshOrderTracking(order.id, {
        automatic: true,
        deadline,
      });
      if (result.httpStatus >= 400) failed += 1;
      else if (!result.payload.cached) refreshed += 1;
    } catch {
      failed += 1;
    }
  }
  const notifications = await retryPendingOrderNotifications({
    limit: 5,
    deadline,
  });
  return {
    ...status,
    skipped: false,
    processed,
    refreshed,
    failed,
    hasMore: due.length > processed,
    notifications,
    imports,
  };
}
