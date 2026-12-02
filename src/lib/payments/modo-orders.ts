import { randomUUID } from "node:crypto";
import { Prisma, type ModoPayment } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { enqueueOrderNotification } from "@/lib/notifications/orders";
import { enqueueShippingImport } from "@/lib/shipping/imports";
import {
  createModoPaymentRequest,
  getModoPaymentData,
  modoCheckoutUrl,
  type ModoConfig,
  type ModoNotification,
  type ModoPaymentDetails,
} from "./modo-client";

export const MODO_MINIMUM = 30;
export const MODO_MAXIMUM = 999_999_999.99;
export const MODO_SALES_FILTER = {
  OR: [
    { paymentMethod: null },
    { paymentMethod: { not: "MODO" } },
    { modoPayment: { is: { environment: "production", status: "ACCEPTED" } } },
  ],
} satisfies Prisma.OrderWhereInput;
const minute = 60_000;
const activeStatuses = ["PENDING", "STARTING", "OPEN", "PROCESSING"] as const;

export function newModoPayment(config: ModoConfig) {
  const expiresAt = new Date(Date.now() + 15 * minute);
  return { environment: config.environment, expiresAt, nextCheckAt: expiresAt };
}

export async function startModoPayment(config: ModoConfig, orderId: string) {
  const payment = await prisma.modoPayment.findUnique({
    where: { orderId },
    include: {
      order: { select: { status: true, total: true, orderNumber: true } },
    },
  });
  if (
    !payment ||
    payment.environment !== config.environment ||
    payment.order.status !== "PENDING"
  ) {
    return null;
  }
  const now = new Date();
  if (payment.expiresAt <= now) return null;
  if (payment.paymentRequestId) {
    return payment.status === "OPEN"
      ? modoCheckoutUrl(config, orderId, payment.paymentRequestId)
      : null;
  }
  if (payment.status !== "PENDING" && payment.status !== "STARTING")
    return null;

  const reference = randomUUID();
  const claimed = await prisma.modoPayment.updateMany({
    where: {
      orderId,
      reference: payment.reference,
      paymentRequestId: null,
      expiresAt: { gt: now },
      OR: [
        { status: "PENDING" },
        {
          status: "STARTING",
          updatedAt: { lt: new Date(now.getTime() - minute) },
        },
      ],
    },
    data: { status: "STARTING", reference },
  });
  if (claimed.count !== 1) return null;

  try {
    const request = await createModoPaymentRequest(config, {
      description: `Pedido Moksha ${payment.order.orderNumber}`,
      amount: payment.order.total.toNumber(),
      reference,
    });
    const published = await prisma.modoPayment.updateMany({
      where: { orderId, reference, status: "STARTING" },
      data: {
        status: "OPEN",
        paymentRequestId: request.id,
        expiresAt: request.expiresAt,
        nextCheckAt: new Date(Date.now() + 2 * minute),
      },
    });
    return published.count === 1
      ? modoCheckoutUrl(config, orderId, request.id)
      : null;
  } catch (error) {
    // No checkout URL was issued. A new attempt can safely use a fresh provider reference.
    await prisma.modoPayment.updateMany({
      where: { orderId, reference, status: "STARTING" },
      data: { status: "PENDING" },
    });
    throw error;
  }
}

function describePayment(details: ModoPaymentDetails | undefined) {
  const rawAmount = details?.amount;
  const amount =
    (typeof rawAmount === "number" || typeof rawAmount === "string") &&
    /^\d{1,12}(?:\.\d{1,3})?$/.test(String(rawAmount))
      ? new Prisma.Decimal(rawAmount)
      : null;
  const rawInstallments =
    details?.installments?.real_quantity ??
    details?.installments?.realQuantity ??
    details?.installments?.quantity;
  const installments =
    typeof rawInstallments === "number" &&
    Number.isSafeInteger(rawInstallments) &&
    rawInstallments > 0 &&
    rawInstallments <= 99
      ? rawInstallments
      : null;
  const transaction = details?.gateway_transaction_id;
  return {
    paidAmount: amount,
    installments,
    transactionId:
      typeof transaction === "string" &&
      transaction.length > 0 &&
      transaction.length <= 191
        ? transaction
        : null,
    withInterest:
      (installments ?? 0) > 1 && Number(details?.installments?.cft) > 0,
  };
}

async function acceptPayment(
  payment: ModoPayment,
  details: ModoPaymentDetails | undefined,
) {
  if (payment.status === "ACCEPTED" || payment.status === "REVIEW") return;
  const { withInterest, ...paymentData } = describePayment(details);

  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUniqueOrThrow({
      where: { id: payment.orderId },
      select: { total: true, status: true, paymentId: true },
    });
    const { paidAmount, transactionId } = paymentData;
    // MODO reports the amount charged including any buyer financing. The provider request ID
    // binds the original amount, and only an installment payment with interest may exceed it.
    const validAmount =
      paidAmount &&
      (paidAmount.equals(order.total) ||
        (withInterest && paidAmount.greaterThan(order.total)));
    const confirmed =
      order.status === "PENDING" &&
      !order.paymentId &&
      details?.payment_method === "CARD" &&
      transactionId &&
      validAmount;
    const claim = await tx.modoPayment.updateMany({
      where: {
        orderId: payment.orderId,
        status: payment.status,
        paymentRequestId: payment.paymentRequestId,
      },
      data: { ...paymentData, status: confirmed ? "ACCEPTED" : "REVIEW" },
    });
    if (claim.count !== 1)
      throw new Error("El estado del pago cambió durante la confirmación.");
    if (!confirmed) {
      console.error("El pago MODO requiere revisión", payment.orderId);
      return;
    }
    const updated = await tx.order.updateMany({
      where: {
        id: payment.orderId,
        status: "PENDING",
        paymentId: null,
        paymentMethod: "MODO",
      },
      data: { status: "CONFIRMED", paymentId: transactionId },
    });
    if (updated.count !== 1)
      throw new Error("El pedido MODO cambió durante la confirmación.");

    if (payment.environment === "production") {
      await enqueueOrderNotification(
        tx,
        payment.orderId,
        "CONFIRMED",
        `${payment.orderId}:confirmed`,
      );
      await enqueueShippingImport(tx, payment.orderId);
    }
    return payment.orderId;
  });
}

async function closePayment(
  payment: ModoPayment,
  status: "REJECTED" | "EXPIRED",
) {
  if (!activeStatuses.some((value) => value === payment.status)) return;

  await prisma.$transaction(async (tx) => {
    const claimed = await tx.modoPayment.updateMany({
      where: {
        orderId: payment.orderId,
        status: payment.status,
        reference: payment.reference,
        paymentRequestId: payment.paymentRequestId,
      },
      data: { status },
    });
    if (claimed.count !== 1) return;

    const cancelled = await tx.order.updateMany({
      where: {
        id: payment.orderId,
        status: "PENDING",
        paymentMethod: "MODO",
        paymentId: null,
      },
      data: { status: "CANCELLED" },
    });
    if (cancelled.count !== 1)
      throw new Error("El pedido MODO cambió durante la cancelación.");

    const order = await tx.order.findUniqueOrThrow({
      where: { id: payment.orderId },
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
      // An administrator may have removed the variant since the purchase.
      await tx.productVariant.updateMany({
        where: { id: variant.variantId },
        data: { stock: { increment: variant.quantity } },
      });
    }
  });
}

export async function applyModoNotification(
  environment: string,
  notification: ModoNotification,
) {
  const payment = await prisma.modoPayment.findUnique({
    where: { paymentRequestId: notification.id },
  });
  if (
    !payment ||
    payment.environment !== environment ||
    payment.reference !== notification.external_intention_id
  ) {
    return;
  }

  if (notification.status === "ACCEPTED")
    return acceptPayment(payment, notification);
  if (notification.status === "REJECTED")
    return closePayment(payment, "REJECTED");
  if (notification.status === "PROCESSING") {
    await prisma.modoPayment.updateMany({
      where: { orderId: payment.orderId, status: "OPEN" },
      data: { status: "PROCESSING" },
    });
  }
}

async function reconcilePayment(config: ModoConfig, payment: ModoPayment) {
  if (!payment.paymentRequestId) {
    if (payment.expiresAt <= new Date()) await closePayment(payment, "EXPIRED");
    return;
  }
  const result = await getModoPaymentData(config, payment.paymentRequestId);
  const details = result.transaction_data;
  if (result.status === "ACCEPTED") {
    return acceptPayment(
      payment,
      details?.status === "APPROVED" &&
        details.payment_request_id === payment.paymentRequestId
        ? details
        : undefined,
    );
  }
  if (result.status === "REJECTED") return closePayment(payment, "REJECTED");

  if (
    (result.status === "CREATED" ||
      result.status === "SCANNED" ||
      result.status === "EXPIRED") &&
    !details &&
    payment.status !== "PROCESSING" &&
    payment.expiresAt.getTime() + 5 * minute <= Date.now()
  ) {
    return closePayment(payment, "EXPIRED");
  }

  if (
    result.status === "PROCESSING" ||
    result.status === "REFUNDED" ||
    result.status === "PARTIAL_REFUND"
  ) {
    await prisma.modoPayment.updateMany({
      where: { orderId: payment.orderId, status: payment.status },
      data: {
        status: result.status === "PROCESSING" ? "PROCESSING" : "REVIEW",
      },
    });
  }
}

export async function reconcileDueModoPayments(config: ModoConfig) {
  const now = new Date();
  const due = await prisma.modoPayment.findMany({
    where: {
      environment: config.environment,
      status: { in: [...activeStatuses] },
      nextCheckAt: { lte: now },
    },
    orderBy: { nextCheckAt: "asc" },
    take: 8,
  });
  const results = await Promise.allSettled(
    due.map(async (payment) => {
      const claimed = await prisma.modoPayment.updateMany({
        where: {
          orderId: payment.orderId,
          status: payment.status,
          nextCheckAt: payment.nextCheckAt,
        },
        data: { nextCheckAt: new Date(now.getTime() + 3 * minute) },
      });
      if (claimed.count !== 1) return;
      await reconcilePayment(config, payment);
    }),
  );
  return {
    checked: results.length,
    failed: results.filter((result) => result.status === "rejected").length,
  };
}
