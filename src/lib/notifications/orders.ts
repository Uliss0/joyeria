import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatCurrency } from "@/lib/orders";
import { getOrderDestination } from "@/lib/shipping/destination";
import {
  parseOrderEmailSender,
  providerIsConfigured,
  providerRetryWindow,
  selectedOrderEmailProvider,
  sendOrderEmail,
  type OrderEmailProvider,
} from "./providers";
import {
  renderOrderEmailHtml,
  renderTrackingUpdateEmailHtml,
} from "./email-templates";

export type OrderNotificationType =
  | "CREATED"
  | "CONFIRMED"
  | "SHIPPED"
  | "DELIVERED";
export type TrackingNotification = {
  trackingNumber: string;
  status: string | null;
  events: Array<{ date: string; description: string; location: string | null }>;
};
export const CORREO_TRACKING_URL =
  "https://www.correoargentino.com.ar/seguimiento-de-envios";
const LEASE_MS = 90_000;
const MAX_ATTEMPTS = 6;

function publicOrigin() {
  try {
    const url = new URL(
      process.env.PUBLIC_BASE_URL || process.env.NEXTAUTH_URL || "",
    );
    if (url.username || url.password || url.search || url.hash) return null;
    if (
      url.protocol !== "https:" &&
      !(
        process.env.NODE_ENV !== "production" &&
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname)
      )
    )
      return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function getOrderEmailConfigurationStatus() {
  const enabled = process.env.ORDER_EMAIL_ENABLED === "true";
  const provider = selectedOrderEmailProvider();
  const configured = Boolean(
    provider &&
    providerIsConfigured(provider) &&
    parseOrderEmailSender(process.env.ORDER_EMAIL_FROM) &&
    publicOrigin(),
  );
  return { enabled, configured, ready: enabled && configured, provider };
}

function buildOrderUrl(orderId: string): {
  origin: string | null;
  orderUrl: string | null;
} {
  const origin = publicOrigin();
  const orderUrl = origin
    ? `${origin}/cuenta/pedidos/${encodeURIComponent(orderId)}`
    : null;
  return { origin, orderUrl };
}

function jsonRecord(
  value: Prisma.JsonValue | undefined,
): Prisma.JsonObject | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : null;
}

// Capture immutable contents with the order transition, including the checkout
// email, so later customer, catalogue or tariff edits cannot alter a retry.
export async function enqueueOrderNotification(
  tx: Prisma.TransactionClient,
  orderId: string,
  type: OrderNotificationType,
  eventKey: string,
) {
  const existing = await tx.orderNotification.findUnique({
    where: { eventKey },
    select: { id: true },
  });
  if (existing) return existing;
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    include: {
      user: { select: { email: true } },
      shippingAddress: true,
      items: { include: { product: { select: { name: true } } } },
    },
  });
  const titles: Record<OrderNotificationType, string> = {
    CREATED: "Recibimos tu pedido",
    CONFIRMED: "Tu pedido fue confirmado",
    SHIPPED: "Despachamos tu pedido",
    DELIVERED: "Tu pedido fue entregado",
  };
  const destination = getOrderDestination(
    order.shippingAddress,
    order.shippingPreparation,
    order.contactEmail || order.user.email,
  );
  const address = destination.shippingAddress;
  const shipping = jsonRecord(order.shippingSnapshot);
  const insurance = jsonRecord(shipping?.insurance);
  const insured = insurance?.selected === true;
  const insuranceCost =
    insured && typeof insurance.cost === "number" ? insurance.cost : 0;
  const carrierCost =
    typeof shipping?.cost === "number"
      ? shipping.cost
      : Math.max(0, Number(order.shipping) - insuranceCost);
  const declaredValue =
    insured && typeof insurance.declaredValue === "number"
      ? insurance.declaredValue
      : Number(order.subtotal);
  const lines = [
    `${titles[type]} ${order.orderNumber}.`,
    type === "CREATED"
      ? "El pedido está registrado. La confirmación del pago se informa por separado."
      : "",
    ...order.items.map(
      (item) =>
        `${item.quantity} × ${item.product.name}: ${formatCurrency(Number(item.total))}`,
    ),
    `Productos: ${formatCurrency(Number(order.subtotal))}`,
    `Envío: ${carrierCost === 0 ? "Gratis" : formatCurrency(carrierCost)}`,
    typeof shipping?.label === "string"
      ? `Servicio: ${shipping.label}${typeof shipping.estimatedDelivery === "string" ? `. Plazo estimado: ${shipping.estimatedDelivery}.` : ""}`
      : "",
    shipping?.freeShipping === true &&
    typeof shipping.freeShippingThreshold === "number"
      ? `Promoción aplicada: envío estándar gratis desde ${formatCurrency(shipping.freeShippingThreshold)} en productos.`
      : "",
    insured
      ? `Valor Declarado: ${formatCurrency(insuranceCost)}. Valor de los productos declarado: ${formatCurrency(declaredValue)}.`
      : "",
    insured
      ? insurance.status === "CONFIRMED"
        ? `Valor Declarado contratado${typeof insurance.reference === "string" && insurance.reference ? `. Referencia: ${insurance.reference}` : ""}.`
        : "Valor Declarado pendiente de contratación por la tienda antes del despacho."
      : "",
    `Total: ${formatCurrency(Number(order.total))}`,
    `Entrega: ${address.recipientName}, ${address.address1}${address.address2 ? `, ${address.address2}` : ""}, ${address.city}, ${address.state}, CP ${address.zipCode}.`,
    order.trackingNumber
      ? `Correo Argentino · seguimiento: ${order.trackingNumber}\n${CORREO_TRACKING_URL}`
      : "El código de seguimiento estará disponible cuando se registre el despacho.",
  ].filter(Boolean);
  const { origin, orderUrl } = buildOrderUrl(order.id);
  if (orderUrl) lines.push(`Ver tu pedido: ${orderUrl}`);
  const addressLine = `${address.address1}${address.address2 ? `, ${address.address2}` : ""}, ${address.city}, ${address.state}, CP ${address.zipCode}`;
  const html = renderOrderEmailHtml({
    type,
    orderNumber: order.orderNumber,
    orderUrl,
    origin,
    items: order.items.map((item) => ({
      name: item.product.name,
      quantity: item.quantity,
      total: Number(item.total),
    })),
    subtotal: Number(order.subtotal),
    carrierCost,
    shippingLabel: typeof shipping?.label === "string" ? shipping.label : null,
    estimatedDelivery:
      typeof shipping?.estimatedDelivery === "string"
        ? shipping.estimatedDelivery
        : null,
    freeShippingThreshold:
      shipping?.freeShipping === true &&
      typeof shipping.freeShippingThreshold === "number"
        ? shipping.freeShippingThreshold
        : null,
    insured,
    insuranceCost,
    declaredValue,
    insuranceConfirmed: insurance?.status === "CONFIRMED",
    insuranceReference:
      typeof insurance?.reference === "string" ? insurance.reference : null,
    total: Number(order.total),
    recipientName: address.recipientName,
    addressLine,
    trackingNumber: order.trackingNumber || null,
    trackingUrl: CORREO_TRACKING_URL,
  });
  return tx.orderNotification.create({
    data: {
      orderId,
      type,
      eventKey,
      payload: {
        to: destination.recipientEmail || order.contactEmail || order.user.email,
        subject: `${titles[type]} · ${order.orderNumber}`,
        text: lines.join("\n\n"),
        html,
      },
    },
  });
}

/** Caller owns the same transaction as the carrier snapshot update. */
export async function enqueueTrackingNotification(
  tx: Prisma.TransactionClient,
  orderId: string,
  tracking: TrackingNotification,
  eventKey: string,
) {
  const existing = await tx.orderNotification.findUnique({
    where: { eventKey },
    select: { id: true },
  });
  if (existing) return existing;
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      id: true,
      orderNumber: true,
      contactEmail: true,
      shippingPreparation: true,
      user: { select: { email: true } },
    },
  });
  const latest = tracking.events[0];
  const prepared =
    order.shippingPreparation &&
    typeof order.shippingPreparation === "object" &&
    !Array.isArray(order.shippingPreparation)
      ? order.shippingPreparation
      : null;
  const preparedEmail =
    typeof prepared?.recipientEmail === "string" &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(prepared.recipientEmail)
      ? prepared.recipientEmail
      : null;
  const lines = [
    `Hay novedades de Correo Argentino para tu pedido ${order.orderNumber}.`,
    `Seguimiento: ${tracking.trackingNumber}`,
    latest
      ? `Último movimiento: ${latest.description}${latest.date ? ` · ${latest.date}` : ""}${latest.location ? ` · ${latest.location}` : ""}.`
      : tracking.status
        ? `Estado informado por Correo: ${tracking.status}.`
        : "",
    "Este aviso informa un movimiento del transportista; no modifica el estado del pago.",
    CORREO_TRACKING_URL,
  ].filter(Boolean);
  const { origin, orderUrl } = buildOrderUrl(order.id);
  if (orderUrl) lines.push(`Ver tu pedido: ${orderUrl}`);
  const html = renderTrackingUpdateEmailHtml({
    orderNumber: order.orderNumber,
    trackingNumber: tracking.trackingNumber,
    trackingUrl: CORREO_TRACKING_URL,
    orderUrl,
    origin,
    latestEvent: latest ?? null,
    carrierStatus: tracking.status,
  });
  return tx.orderNotification.create({
    data: {
      orderId,
      type: "TRACKING_UPDATE",
      eventKey,
      payload: {
        to: preparedEmail || order.contactEmail || order.user.email,
        subject: `Novedades de tu envío · ${order.orderNumber}`,
        text: lines.join("\n\n"),
        html,
      },
    },
  });
}

type EmailPayload = {
  to: string;
  subject: string;
  text: string;
  html: string;
  from?: string;
  provider?: OrderEmailProvider;
  firstAttemptAt?: string;
};
type DispatchOptions = {
  automatic?: boolean;
  maxEntries?: number;
  deadline?: number;
};
function backoff(attempt: number) {
  return Math.min(
    30 * 60_000,
    60_000 * 2 ** Math.min(5, Math.max(0, attempt - 1)),
  );
}

function dueNotifications(now: Date): Prisma.OrderNotificationWhereInput[] {
  return [
    {
      status: "PENDING",
      OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
    },
    { status: "FAILED", nextAttemptAt: { lte: now } },
    {
      status: "UNKNOWN",
      OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
    },
    {
      status: "SENDING",
      updatedAt: { lte: new Date(now.getTime() - LEASE_MS) },
    },
  ];
}

// Delivery failures cannot roll back a successful order or payment.
export async function dispatchOrderNotifications(
  orderId: string,
  options: DispatchOptions = {},
) {
  const configuration = getOrderEmailConfigurationStatus();
  if (!configuration.ready) return { ...configuration, sent: 0, failed: 0 };
  let sent = 0;
  let failed = 0;
  try {
    const entries = await prisma.orderNotification.findMany({
      where: {
        orderId,
        ...(options.automatic
          ? { OR: dueNotifications(new Date()) }
          : { status: { in: ["PENDING", "FAILED", "UNKNOWN", "SENDING"] } }),
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: Math.max(1, Math.min(20, options.maxEntries ?? 10)),
    });
    for (const entry of entries) {
      const now = Date.now();
      if (options.deadline !== undefined && options.deadline - now < 1_000)
        break;
      if (
        entry.status === "SENDING" &&
        now - entry.updatedAt.getTime() < LEASE_MS
      )
        continue;
      if (
        options.automatic &&
        ((entry.nextAttemptAt && entry.nextAttemptAt.getTime() > now) ||
          (entry.status === "FAILED" && !entry.nextAttemptAt))
      )
        continue;
      if (
        !entry.payload ||
        typeof entry.payload !== "object" ||
        Array.isArray(entry.payload)
      ) {
        await prisma.orderNotification.updateMany({
          where: {
            id: entry.id,
            status: entry.status,
            updatedAt: entry.updatedAt,
            attempts: entry.attempts,
          },
          data: {
            status: "REVIEW",
            lastError: "El mensaje guardado requiere revisión.",
            nextAttemptAt: null,
          },
        });
        failed += 1;
        continue;
      }
      const payload = entry.payload as unknown as EmailPayload;
      // Entries attempted by the former Resend-only implementation have no
      // provider field. Keep them on Resend after a configuration change.
      const provider: OrderEmailProvider | null =
        payload.provider ??
        (payload.firstAttemptAt ? "resend" : configuration.provider);
      const claimWhere = {
        id: entry.id,
        status: entry.status,
        updatedAt: entry.updatedAt,
        attempts: entry.attempts,
      };
      const review = async (message: string) => {
        await prisma.orderNotification.updateMany({
          where: claimWhere,
          data: { status: "REVIEW", lastError: message, nextAttemptAt: null },
        });
        failed += 1;
      };
      if (provider !== "resend" && provider !== "brevo") {
        await review("El proveedor guardado requiere revisión.");
        continue;
      }
      const uncertain =
        entry.status === "UNKNOWN" || entry.status === "SENDING";
      const firstAttempt = payload.firstAttemptAt
        ? Date.parse(payload.firstAttemptAt)
        : NaN;
      if (
        uncertain &&
        (!Number.isFinite(firstAttempt) ||
          now - firstAttempt >= providerRetryWindow(provider) ||
          firstAttempt > now)
      ) {
        await review(
          "Entrega incierta fuera de la ventana segura de reintento. Revisá el historial del proveedor antes de reenviar.",
        );
        continue;
      }
      if (entry.attempts >= MAX_ATTEMPTS) {
        await review(
          "Se agotaron los reintentos automáticos. Revisá el aviso y el historial del proveedor.",
        );
        continue;
      }
      const frozen: EmailPayload = {
        ...payload,
        provider,
        from: payload.from || process.env.ORDER_EMAIL_FROM!.trim(),
        firstAttemptAt: payload.firstAttemptAt || new Date(now).toISOString(),
      };
      if (
        !frozen.to ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(frozen.to) ||
        !frozen.subject ||
        !frozen.text ||
        !frozen.html ||
        !parseOrderEmailSender(frozen.from)
      ) {
        await review("El mensaje guardado requiere revisión.");
        continue;
      }
      if (!providerIsConfigured(provider)) {
        failed += 1;
        continue;
      }
      const claim = await prisma.orderNotification.updateMany({
        where: claimWhere,
        data: {
          status: "SENDING",
          attempts: { increment: 1 },
          lastError: null,
          nextAttemptAt: null,
          payload: frozen,
        },
      });
      if (claim.count !== 1) continue;
      const delivery = await sendOrderEmail(
        provider,
        { ...frozen, from: frozen.from! },
        entry.eventKey,
        options.deadline === undefined ? 10_000 : options.deadline - Date.now(),
      );
      const attempt = entry.attempts + 1;
      const nextAttemptAt =
        delivery.retryable && attempt < MAX_ATTEMPTS
          ? new Date(Date.now() + backoff(attempt))
          : null;
      // A worker paused beyond its lease cannot overwrite a newer attempt.
      const saved = await prisma.orderNotification.updateMany({
        where: { id: entry.id, status: "SENDING", attempts: attempt },
        data: {
          status: delivery.status,
          providerId: delivery.providerId ?? undefined,
          sentAt: delivery.status === "SENT" ? new Date() : undefined,
          lastError: delivery.lastError ?? null,
          nextAttemptAt,
        },
      });
      if (saved.count === 1) {
        if (delivery.status === "SENT") sent += 1;
        else failed += 1;
      }
    }
  } catch {
    failed += 1;
  }
  return { ...configuration, sent, failed };
}

/** A bounded, fair queue pass for the host scheduler. No provider fallback. */
export async function retryPendingOrderNotifications(
  options: { limit?: number; deadline?: number } = {},
) {
  const configuration = getOrderEmailConfigurationStatus();
  let sent = 0;
  let failed = 0;
  let processedOrders = 0;
  if (!configuration.ready)
    return { ...configuration, sent, failed, processedOrders };
  const limit = Math.max(1, Math.min(20, options.limit ?? 5));
  const now = new Date();
  try {
    const entries = await prisma.orderNotification.findMany({
      where: { OR: dueNotifications(now) },
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
      take: limit,
      select: { orderId: true },
    });
    for (const orderId of new Set(entries.map((entry) => entry.orderId))) {
      if (
        options.deadline !== undefined &&
        options.deadline - Date.now() < 1_000
      )
        break;
      const result = await dispatchOrderNotifications(orderId, {
        automatic: true,
        maxEntries: 1,
        deadline: options.deadline,
      });
      processedOrders += 1;
      sent += result.sent;
      failed += result.failed;
    }
  } catch {
    failed += 1;
  }
  return { ...configuration, sent, failed, processedOrders };
}
