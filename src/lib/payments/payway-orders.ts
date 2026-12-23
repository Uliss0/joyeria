import { randomUUID } from "node:crypto";
import { Prisma, type PaywayPayment } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { enqueueOrderNotification } from "@/lib/notifications/orders";
import { enqueueShippingImport } from "@/lib/shipping/imports";
import { getPaywayCardMethod } from "./payway-cards";
import {
  createPaywayPayment,
  lookupPaywayPaymentBySiteTransactionId,
  type PaywayChargeResult,
  type PaywayConfig,
} from "./payway-client";

export const PAYWAY_MINIMUM = 1;
export const PAYWAY_MAXIMUM = 999_999_999.99;

export const PAYWAY_SALES_FILTER = {
  OR: [
    { paymentMethod: null },
    { paymentMethod: { not: "PAYWAY" } },
    { paywayPayment: { is: { environment: "production", status: "APPROVED" } } },
  ],
} satisfies Prisma.OrderWhereInput;

const MINUTE_MS = 60_000;

export function newPaywayPayment(config: PaywayConfig) {
  const siteTransactionId = `MOK${randomUUID().replace(/-/g, "").slice(0, 28).toUpperCase()}`;
  const expiresAt = new Date(Date.now() + 15 * MINUTE_MS);
  return {
    environment: config.environment,
    siteTransactionId,
    expiresAt,
  };
}

export interface ChargePaywayInput {
  token: string;
  bin: string;
  lastFourDigits?: string;
  paymentMethodId: number;
  installments: number;
}

export type ChargePaywayOrderResult =
  | {
      status: "APPROVED";
      orderId: string;
      confirmedProductionOrder: boolean;
      paywayPaymentId: string;
      installments: number;
    }
  | { status: "REJECTED"; orderId: string; message: string }
  | { status: "REVIEW"; orderId: string; message: string }
  | { status: "CONFLICT"; message: string };

async function restoreOrderStock(
  tx: Prisma.TransactionClient,
  orderId: string,
) {
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      variantReservations: true,
      items: {
        orderBy: { productId: "asc" },
        select: { productId: true, quantity: true },
      },
    },
  });
  for (const item of order.items) {
    await tx.product.updateMany({
      where: { id: item.productId },
      data: { stock: { increment: item.quantity } },
    });
  }
  const variants = Array.isArray(order.variantReservations)
    ? (order.variantReservations as { variantId: string; quantity: number }[])
    : [];
  for (const variant of variants.sort((a, b) =>
    a.variantId.localeCompare(b.variantId),
  )) {
    await tx.productVariant.updateMany({
      where: { id: variant.variantId },
      data: { stock: { increment: variant.quantity } },
    });
  }
}

async function finalizeApprovedPaywayPayment(
  payment: Pick<PaywayPayment, "orderId" | "environment" | "siteTransactionId">,
  expectedCents: number,
  charge: Extract<PaywayChargeResult, { outcome: "approved" }>,
  cardMeta: {
    paymentMethodId?: number | null;
    cardBrand?: string | null;
    bin?: string | null;
    lastFourDigits?: string | null;
    installments?: number | null;
  },
): Promise<{ accepted: boolean; confirmedProductionOrder: boolean }> {
  const exactMatch =
    charge.amountCents === expectedCents &&
    charge.siteTransactionId === payment.siteTransactionId;

  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUniqueOrThrow({
      where: { id: payment.orderId },
      select: { status: true, paymentId: true, paymentMethod: true },
    });

    const canConfirm =
      exactMatch &&
      order.status === "PENDING" &&
      !order.paymentId &&
      order.paymentMethod === "PAYWAY";

    const paidAmount = new Prisma.Decimal(charge.amountCents).div(100);
    const claimed = await tx.paywayPayment.updateMany({
      where: {
        orderId: payment.orderId,
        status: { in: ["PROCESSING", "REVIEW"] },
      },
      data: {
        status: canConfirm ? "APPROVED" : "REVIEW",
        paywayPaymentId: charge.paywayPaymentId,
        paidAmount,
        ticket: charge.ticket,
        authorizationCode: charge.authorizationCode,
        installments: charge.installments ?? cardMeta.installments ?? undefined,
        paymentMethodId: cardMeta.paymentMethodId ?? undefined,
        cardBrand: cardMeta.cardBrand ?? undefined,
        bin: cardMeta.bin ?? undefined,
        lastFourDigits: cardMeta.lastFourDigits ?? undefined,
        statusMessage: canConfirm
          ? null
          : "El pago requiere revisión de conciliación.",
      },
    });

    if (claimed.count !== 1) {
      return { accepted: false, confirmedProductionOrder: false };
    }

    if (!canConfirm) {
      console.error("El pago Payway requiere revisión", payment.orderId);
      return { accepted: false, confirmedProductionOrder: false };
    }

    const updated = await tx.order.updateMany({
      where: {
        id: payment.orderId,
        status: "PENDING",
        paymentId: null,
        paymentMethod: "PAYWAY",
      },
      data: {
        status: "CONFIRMED",
        paymentId: charge.paywayPaymentId,
      },
    });
    if (updated.count !== 1) {
      throw new Error("El pedido Payway cambió durante la confirmación.");
    }

    let confirmedProductionOrder = false;
    if (payment.environment === "production") {
      await enqueueOrderNotification(
        tx,
        payment.orderId,
        "CONFIRMED",
        `${payment.orderId}:confirmed`,
      );
      await enqueueShippingImport(tx, payment.orderId);
      confirmedProductionOrder = true;
    }

    return { accepted: true, confirmedProductionOrder };
  });
}

async function closePaywayOrder(
  payment: Pick<PaywayPayment, "orderId" | "status" | "siteTransactionId">,
  nextStatus: "REJECTED" | "EXPIRED",
  details?: { paywayPaymentId?: string | null; reason?: string | null },
) {
  await prisma.$transaction(async (tx) => {
    const claimed = await tx.paywayPayment.updateMany({
      where: {
        orderId: payment.orderId,
        siteTransactionId: payment.siteTransactionId,
        status: { in: ["PENDING", "PROCESSING", "REVIEW"] },
      },
      data: {
        status: nextStatus,
        paywayPaymentId: details?.paywayPaymentId ?? undefined,
        statusMessage: details?.reason?.slice(0, 191) ?? null,
      },
    });
    if (claimed.count !== 1) return;

    const cancelled = await tx.order.updateMany({
      where: {
        id: payment.orderId,
        status: "PENDING",
        paymentMethod: "PAYWAY",
        paymentId: null,
      },
      data: { status: "CANCELLED" },
    });
    if (cancelled.count !== 1) return;

    await restoreOrderStock(tx, payment.orderId);
  });
}

export async function chargePaywayOrder(
  config: PaywayConfig,
  orderId: string,
  input: ChargePaywayInput,
): Promise<ChargePaywayOrderResult> {
  const token = input.token.trim();
  const bin = input.bin.trim();
  const lastFourDigits = input.lastFourDigits?.trim();
  const method = getPaywayCardMethod(input.paymentMethodId);

  if (
    !/^[a-zA-Z0-9-]{12,128}$/.test(token) ||
    !/^\d{6,8}$/.test(bin) ||
    (lastFourDigits !== undefined && !/^\d{4}$/.test(lastFourDigits)) ||
    !method
  ) {
    return {
      status: "CONFLICT",
      message: "Los datos tokenizados de la tarjeta son inválidos.",
    };
  }

  const allowedInstallments =
    method.type === "debit" ? [1] : config.installments;
  if (!allowedInstallments.includes(input.installments)) {
    return {
      status: "CONFLICT",
      message:
        method.type === "debit"
          ? "Las tarjetas de débito solo admiten 1 pago."
          : "La cantidad de cuotas seleccionada no está habilitada.",
    };
  }

  const payment = await prisma.paywayPayment.findUnique({
    where: { orderId },
    include: {
      order: {
        select: { status: true, total: true, orderNumber: true, paymentId: true },
      },
    },
  });

  if (
    !payment ||
    payment.environment !== config.environment ||
    payment.order.status !== "PENDING" ||
    payment.order.paymentId
  ) {
    return {
      status: "CONFLICT",
      message: "Este pedido ya no admite un nuevo cobro con tarjeta.",
    };
  }

  const now = new Date();
  if (payment.expiresAt <= now) {
    await closePaywayOrder(payment, "EXPIRED", {
      reason: "El plazo para completar el pago venció.",
    });
    return {
      status: "CONFLICT",
      message: "El plazo para completar el pago venció. Volvé al checkout.",
    };
  }

  const claimed = await prisma.paywayPayment.updateMany({
    where: {
      orderId,
      status: "PENDING",
      siteTransactionId: payment.siteTransactionId,
      expiresAt: { gt: now },
    },
    data: {
      status: "PROCESSING",
      paymentMethodId: method.id,
      cardBrand: method.brand,
      bin,
      lastFourDigits: lastFourDigits ?? null,
      installments: input.installments,
    },
  });

  if (claimed.count !== 1) {
    return {
      status: "CONFLICT",
      message:
        "El pago ya se está procesando o fue completado. Actualizá el estado del pedido.",
    };
  }

  const expectedCents = Math.round(payment.order.total.toNumber() * 100);
  const charge = await createPaywayPayment(config, {
    siteTransactionId: payment.siteTransactionId,
    token,
    paymentMethodId: method.id,
    bin,
    amountCents: expectedCents,
    installments: input.installments,
    description: `Pedido Moksha ${payment.order.orderNumber}`.slice(0, 100),
  });

  if (charge.outcome === "approved") {
    const finalized = await finalizeApprovedPaywayPayment(
      payment,
      expectedCents,
      charge,
      {
        paymentMethodId: method.id,
        cardBrand: method.brand,
        bin,
        lastFourDigits: lastFourDigits ?? null,
        installments: input.installments,
      },
    );

    if (finalized.accepted) {
      return {
        status: "APPROVED",
        orderId,
        confirmedProductionOrder: finalized.confirmedProductionOrder,
        paywayPaymentId: charge.paywayPaymentId,
        installments: charge.installments ?? input.installments,
      };
    }

    return {
      status: "REVIEW",
      orderId,
      message:
        "Estamos verificando la conciliación de tu pago con Payway. Consultá el estado antes de volver a intentar.",
    };
  }

  if (charge.outcome === "rejected") {
    await closePaywayOrder(payment, "REJECTED", {
      paywayPaymentId: charge.paywayPaymentId,
      reason: charge.reason,
    });
    return {
      status: "REJECTED",
      orderId,
      message: charge.reason,
    };
  }

  await prisma.paywayPayment.updateMany({
    where: {
      orderId,
      siteTransactionId: payment.siteTransactionId,
      status: "PROCESSING",
    },
    data: {
      status: "REVIEW",
      paywayPaymentId: charge.paywayPaymentId ?? undefined,
      statusMessage: charge.reason.slice(0, 191),
    },
  });

  return {
    status: "REVIEW",
    orderId,
    message: charge.reason,
  };
}

export async function reconcileDuePaywayPayments(config: PaywayConfig) {
  const now = new Date();
  const staleProcessingCutoff = new Date(now.getTime() - 2 * MINUTE_MS);

  const due = await prisma.paywayPayment.findMany({
    where: {
      environment: config.environment,
      OR: [
        { status: "PENDING", expiresAt: { lte: now } },
        { status: "REVIEW" },
        { status: "PROCESSING", updatedAt: { lte: staleProcessingCutoff } },
      ],
    },
    include: {
      order: { select: { total: true, status: true } },
    },
    orderBy: { updatedAt: "asc" },
    take: 8,
  });

  let checked = 0;
  let failed = 0;

  for (const payment of due) {
    checked += 1;
    try {
      if (payment.status === "PENDING") {
        await closePaywayOrder(payment, "EXPIRED", {
          reason: "El plazo para pagar con Payway venció.",
        });
        continue;
      }

      const lookedUp = await lookupPaywayPaymentBySiteTransactionId(
        config,
        payment.siteTransactionId,
      );
      if (!lookedUp) {
        if (payment.expiresAt.getTime() + 10 * MINUTE_MS <= now.getTime()) {
          await closePaywayOrder(payment, "EXPIRED", {
            reason: "No se registró un cobro confirmado en Payway.",
          });
        }
        continue;
      }

      if (lookedUp.outcome === "approved") {
        const expectedCents = Math.round(payment.order.total.toNumber() * 100);
        await finalizeApprovedPaywayPayment(payment, expectedCents, lookedUp, {
          paymentMethodId: payment.paymentMethodId,
          cardBrand: payment.cardBrand,
          bin: payment.bin,
          lastFourDigits: payment.lastFourDigits,
          installments: payment.installments,
        });
      } else if (lookedUp.outcome === "rejected") {
        await closePaywayOrder(payment, "REJECTED", {
          paywayPaymentId: lookedUp.paywayPaymentId,
          reason: lookedUp.reason,
        });
      }
    } catch {
      failed += 1;
    }
  }

  return { checked, failed };
}
