import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  dispatchOrderNotifications,
  enqueueOrderNotification,
  enqueueTrackingNotification,
} from "@/lib/notifications/orders";
import {
  getCorreoConfigurationStatus,
  getCorreoTracking,
  type CorreoTracking,
} from "./correo-argentino";
import { readOrderInsurance } from "./insurance-view";

export const TRACKING_TTL_MS = 15 * 60_000;
const IN_FLIGHT_COOLDOWN_MS = 60_000;
const FINAL_ORDER_STATUSES = new Set(["DELIVERED", "CANCELLED", "REFUNDED"]);
const UNAVAILABLE_MESSAGE =
  "Correo Argentino no respondió. Conservamos la última consulta disponible; podés usar el seguimiento oficial.";

type Actor = { id: string; role?: string };
type Options = { actor?: Actor; automatic?: boolean; deadline?: number };
type TrackingWithCode = CorreoTracking & {
  trackingNumber: string;
  latestEventKey?: string;
};
type TrackingResult = {
  tracking: unknown;
  checkedAt: string | null;
  attemptedAt?: string | null;
  orderStatus?: string;
  deliveredAt?: string | null;
  cached?: boolean;
  stale?: boolean;
  terminal?: boolean;
  changed?: boolean;
  manual?: boolean;
  message?: string;
};
export type TrackingRefreshResult = {
  httpStatus: number;
  payload: TrackingResult;
};

function canonical(value: string | null | undefined) {
  return (value || "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
}

export function trackingEventKey(
  code: string,
  event: CorreoTracking["events"][number],
) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        canonical(code),
        canonical(event.date),
        canonical(event.description),
        canonical(event.location),
      ]),
    )
    .digest("hex");
}

function previousEventKeys(value: unknown, code: string): Set<string> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return new Set();
  const snapshot = value as Partial<TrackingWithCode>;
  if (snapshot.trackingNumber !== code || !Array.isArray(snapshot.events))
    return new Set();
  return new Set(
    snapshot.events
      .filter(
        (event) =>
          event &&
          typeof event.date === "string" &&
          typeof event.description === "string",
      )
      .map((event) => trackingEventKey(code, event)),
  );
}

export function confirmsRecipientDelivery(tracking: CorreoTracking) {
  const latest = canonical(tracking.events[0]?.description);
  // Correo calls a completed delivery exactly "entregado", separately from
  // "aguardando en sucursal" and "retornando":
  // https://integracion.correoargentino.com.ar/terms
  // https://www.correoargentino.com.ar/MiCorreo/public/infopaqarpymes
  // Prior return movements make an unqualified delivery ambiguous.
  const exactRecipientDelivery =
    latest === "ENTREGADO" || latest === "ENTREGADO AL DESTINATARIO";
  const returning = tracking.events.some((event) =>
    /\b(?:REMITENTE|RETORNANDO|RETORNO|DEVOLUCION|DEVOLUCIÓN|DEVUELTO)\b/.test(
      canonical(event.description),
    ),
  );
  return exactRecipientDelivery && !returning;
}

/** Shared by authenticated customer/admin refreshes and the protected cron. */
export async function refreshOrderTracking(
  orderId: string,
  options: Options = {},
): Promise<TrackingRefreshResult> {
  const order = await prisma.order.findFirst({
    where: {
      id: orderId,
      ...(options.actor && options.actor.role !== "ADMIN"
        ? { userId: options.actor.id }
        : {}),
    },
    select: {
      id: true,
      status: true,
      shippingSnapshot: true,
      shippingWorkflow: true,
      trackingNumber: true,
      trackingSnapshot: true,
      trackingCheckedAt: true,
      trackingAttemptedAt: true,
      trackingLastError: true,
      trackingCompletedAt: true,
      updatedAt: true,
      deliveredAt: true,
    },
  });
  if (!order)
    return {
      httpStatus: 404,
      payload: {
        tracking: null,
        checkedAt: null,
        message: "Pedido no encontrado.",
      },
    };
  // Uploading a CSV in MiCorreo does not establish that its tracking endpoint
  // accepts this shipment. API polling is opt-in per persisted shipment; legacy
  // orders default to the manual portal workflow instead of guessing from a
  // service name or an old cached response.
  if (order.shippingWorkflow !== "api")
    return {
      httpStatus: 200,
      payload: {
        tracking: null,
        checkedAt: null,
        orderStatus: order.status,
        deliveredAt: order.deliveredAt?.toISOString() ?? null,
        manual: true,
        message:
          "Este envío se gestiona mediante carga masiva en MiCorreo. Consultá el seguimiento oficial con el código que registró la tienda.",
      },
    };
  const code = order.trackingNumber?.trim().toUpperCase();
  if (!code)
    return {
      httpStatus: 409,
      payload: {
        tracking: null,
        checkedAt: null,
        orderStatus: order.status,
        message: "El pedido todavía no tiene código de seguimiento.",
      },
    };
  const cached = order.trackingSnapshot as { trackingNumber?: string } | null;
  const sameCode = cached?.trackingNumber === code;
  const previous = (): TrackingResult => ({
    tracking: sameCode ? order.trackingSnapshot : null,
    checkedAt: sameCode
      ? (order.trackingCheckedAt?.toISOString() ?? null)
      : null,
    attemptedAt: order.trackingAttemptedAt?.toISOString() ?? null,
    orderStatus: order.status,
    deliveredAt: order.deliveredAt?.toISOString() ?? null,
  });
  if (!/^[A-Z0-9]{6,40}$/.test(code))
    return {
      httpStatus: 400,
      payload: {
        ...previous(),
        message: "Revisá el código de seguimiento con la tienda.",
      },
    };
  if (FINAL_ORDER_STATUSES.has(order.status) || order.trackingCompletedAt)
    return {
      httpStatus: 200,
      payload: { ...previous(), cached: true, terminal: true },
    };
  if (options.automatic && order.status !== "SHIPPED")
    return { httpStatus: 200, payload: { ...previous(), cached: true } };
  if (
    sameCode &&
    order.trackingCheckedAt &&
    Date.now() - order.trackingCheckedAt.getTime() < TRACKING_TTL_MS
  )
    return { httpStatus: 200, payload: { ...previous(), cached: true } };
  if (
    order.trackingAttemptedAt &&
    Date.now() - order.trackingAttemptedAt.getTime() < IN_FLIGHT_COOLDOWN_MS
  )
    return {
      httpStatus: 429,
      payload: {
        ...previous(),
        stale: true,
        message:
          "La consulta está en curso o se intentó hace unos segundos. Esperá un minuto para reintentar.",
      },
    };
  if (!getCorreoConfigurationStatus().trackingConfigured)
    return {
      httpStatus: 503,
      payload: {
        ...previous(),
        message:
          "El seguimiento automático todavía no está habilitado. Consultá el sitio de Correo Argentino con tu código.",
      },
    };
  const attemptedAt = new Date();
  // Claim a short lease before requesting Correo. The version comparison also
  // prevents overlapping cron/manual calls from notifying the same change.
  const claim = await prisma.order.updateMany({
    where: {
      id: order.id,
      trackingNumber: order.trackingNumber,
      status: order.status,
      updatedAt: order.updatedAt,
      trackingAttemptedAt: order.trackingAttemptedAt,
    },
    data: {
      trackingAttemptedAt: attemptedAt,
      trackingLastError: null,
      updatedAt: attemptedAt,
    },
  });
  if (claim.count !== 1)
    return {
      httpStatus: 409,
      payload: {
        tracking: null,
        checkedAt: null,
        message: "El pedido cambió durante la consulta. Actualizá el pedido.",
      },
    };
  let carrier: CorreoTracking;
  try {
    carrier = await getCorreoTracking(code);
  } catch {
    const saved = await prisma.order.updateMany({
      where: {
        id: order.id,
        trackingNumber: order.trackingNumber,
        updatedAt: attemptedAt,
      },
      data: { trackingLastError: UNAVAILABLE_MESSAGE },
    });
    if (saved.count !== 1)
      return {
        httpStatus: 409,
        payload: {
          tracking: null,
          checkedAt: null,
          message: "Cambió el código del envío. Actualizá el pedido.",
        },
      };
    return {
      httpStatus: 502,
      payload: {
        ...previous(),
        attemptedAt: attemptedAt.toISOString(),
        stale: true,
        message: UNAVAILABLE_MESSAGE,
      },
    };
  }
  const event = carrier.events[0];
  if (!event)
    return {
      httpStatus: 502,
      payload: {
        ...previous(),
        attemptedAt: attemptedAt.toISOString(),
        stale: true,
        message: UNAVAILABLE_MESSAGE,
      },
    };
  const hash = trackingEventKey(code, event);
  const changed = !previousEventKeys(order.trackingSnapshot, code).has(hash);
  const tracking: TrackingWithCode = {
    ...carrier,
    trackingNumber: code,
    latestEventKey: hash,
  };
  const checkedAt = new Date();
  const insurance = readOrderInsurance(order.shippingSnapshot);
  const insuranceAllowsDelivery =
    !insurance?.selected ||
    (insurance.status === "CONFIRMED" && insurance.trackingNumber === code);
  const delivered =
    order.status === "SHIPPED" &&
    insuranceAllowsDelivery &&
    confirmsRecipientDelivery(carrier);
  const saved = await prisma.$transaction(async (tx) => {
    const result = await tx.order.updateMany({
      where: {
        id: order.id,
        trackingNumber: order.trackingNumber,
        status: order.status,
        updatedAt: attemptedAt,
      },
      data: {
        trackingSnapshot: tracking,
        trackingCheckedAt: checkedAt,
        trackingLastError: null,
        ...(delivered
          ? {
              status: "DELIVERED",
              deliveredAt: order.deliveredAt ?? checkedAt,
              trackingCompletedAt: checkedAt,
            }
          : {}),
      },
    });
    if (result.count !== 1) return false;
    if (delivered)
      await enqueueOrderNotification(
        tx,
        order.id,
        "DELIVERED",
        `${order.id}:delivered`,
      );
    else if (changed && order.status === "SHIPPED")
      await enqueueTrackingNotification(
        tx,
        order.id,
        tracking,
        `${order.id}:tracking:${hash}`,
      );
    return true;
  });
  if (!saved)
    return {
      httpStatus: 409,
      payload: {
        tracking: null,
        checkedAt: null,
        message: "El pedido cambió durante la consulta. Actualizá el pedido.",
      },
    };
  if (delivered || (changed && order.status === "SHIPPED"))
    await dispatchOrderNotifications(order.id, {
      automatic: Boolean(options.automatic),
      maxEntries: options.automatic ? 1 : undefined,
      deadline: options.deadline,
    });
  return {
    httpStatus: 200,
    payload: {
      tracking,
      checkedAt: checkedAt.toISOString(),
      attemptedAt: attemptedAt.toISOString(),
      orderStatus: delivered ? "DELIVERED" : order.status,
      deliveredAt: delivered
        ? (order.deliveredAt ?? checkedAt).toISOString()
        : (order.deliveredAt?.toISOString() ?? null),
      cached: false,
      changed,
      terminal: delivered,
    },
  };
}
