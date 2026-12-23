import { Prisma, type PaywayPayment } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const paywayPayments = {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    updateMany: vi.fn(),
  };
  const orders = {
    findUniqueOrThrow: vi.fn(),
    updateMany: vi.fn(),
  };
  const products = { updateMany: vi.fn() };
  const variants = { updateMany: vi.fn() };
  const tx = {
    paywayPayment: paywayPayments,
    order: orders,
    product: products,
    productVariant: variants,
  };
  return {
    paywayPayments,
    orders,
    products,
    variants,
    tx,
    notify: vi.fn(),
    importOrder: vi.fn(),
    createPaywayPayment: vi.fn(),
    lookupPaywayPayment: vi.fn(),
  };
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    ...mocks.tx,
    $transaction: vi.fn(async (fn: (client: typeof mocks.tx) => unknown) =>
      fn(mocks.tx),
    ),
  },
}));
vi.mock("@/lib/notifications/orders", () => ({
  enqueueOrderNotification: mocks.notify,
}));
vi.mock("@/lib/shipping/imports", () => ({
  enqueueShippingImport: mocks.importOrder,
}));
vi.mock("./payway-client", () => ({
  createPaywayPayment: mocks.createPaywayPayment,
  lookupPaywayPaymentBySiteTransactionId: mocks.lookupPaywayPayment,
}));

import { chargePaywayOrder, reconcileDuePaywayPayments } from "./payway-orders";
import type { PaywayConfig } from "./payway-client";

const prodConfig: PaywayConfig = {
  environment: "production",
  apiBase: "https://live.decidir.com/api/v2",
  publicApiKey: "pub_live_123",
  privateApiKey: "priv_live_123",
  installments: [1, 3],
};

let payment: PaywayPayment;
let order: {
  id: string;
  orderNumber: string;
  status: string;
  total: Prisma.Decimal;
  paymentId: string | null;
  paymentMethod: string;
  items: Array<{ productId: string; quantity: number }>;
  variantReservations: Array<{ variantId: string; quantity: number }>;
};
let stock: number;

beforeEach(() => {
  vi.clearAllMocks();
  stock = 4;
  payment = {
    orderId: "order-pw-1",
    environment: "production",
    status: "PENDING",
    siteTransactionId: "MOK1234567890ABCDEF",
    paywayPaymentId: null,
    paymentMethodId: null,
    cardBrand: null,
    bin: null,
    lastFourDigits: null,
    installments: null,
    paidAmount: null,
    ticket: null,
    authorizationCode: null,
    statusMessage: null,
    expiresAt: new Date(Date.now() + 10 * 60_000),
    updatedAt: new Date(),
  };
  order = {
    id: "order-pw-1",
    orderNumber: "MOK-100",
    status: "PENDING",
    total: new Prisma.Decimal("85000.00"),
    paymentId: null,
    paymentMethod: "PAYWAY",
    items: [{ productId: "prod-1", quantity: 2 }],
    variantReservations: [{ variantId: "var-1", quantity: 2 }],
  };

  mocks.paywayPayments.findUnique.mockImplementation(async () => ({
    ...payment,
    order: {
      status: order.status,
      total: order.total,
      orderNumber: order.orderNumber,
      paymentId: order.paymentId,
    },
  }));
  mocks.paywayPayments.findMany.mockImplementation(async () => [
    { ...payment, order: { total: order.total, status: order.status } },
  ]);
  mocks.paywayPayments.updateMany.mockImplementation(
    async ({
      where,
      data,
    }: {
      where: { status?: string | { in: string[] } };
      data: Partial<PaywayPayment>;
    }) => {
      const allowed =
        typeof where.status === "string"
          ? payment.status === where.status
          : where.status?.in
            ? where.status.in.includes(payment.status)
            : true;
      if (!allowed) return { count: 0 };
      payment = { ...payment, ...data };
      return { count: 1 };
    },
  );
  mocks.orders.findUniqueOrThrow.mockImplementation(async () => ({ ...order }));
  mocks.orders.updateMany.mockImplementation(
    async ({
      where,
      data,
    }: {
      where: { status?: string };
      data: { status?: string; paymentId?: string };
    }) => {
      if (where.status && order.status !== where.status) return { count: 0 };
      order = { ...order, ...data };
      return { count: 1 };
    },
  );
  mocks.products.updateMany.mockImplementation(
    async ({ data }: { data: { stock: { increment: number } } }) => {
      stock += data.stock.increment;
      return { count: 1 };
    },
  );
  mocks.variants.updateMany.mockResolvedValue({ count: 1 });
});

describe("Payway card order payments", () => {
  it("confirms production order, saves non-sensitive card metadata, and enqueues email + MiCorreo import on approval", async () => {
    mocks.createPaywayPayment.mockResolvedValue({
      outcome: "approved",
      paywayPaymentId: "998877",
      siteTransactionId: payment.siteTransactionId,
      amountCents: 8_500_000,
      installments: 3,
      ticket: "TKT-123",
      authorizationCode: "AUTH-9",
    });

    const result = await chargePaywayOrder(prodConfig, order.id, {
      token: "dbcb2b82-df7a-4702-b8ef-717448705422",
      bin: "450799",
      lastFourDigits: "4905",
      paymentMethodId: 1,
      installments: 3,
    });

    expect(result).toEqual({
      status: "APPROVED",
      orderId: "order-pw-1",
      confirmedProductionOrder: true,
      paywayPaymentId: "998877",
      installments: 3,
    });
    expect(order.status).toBe("CONFIRMED");
    expect(order.paymentId).toBe("998877");
    expect(payment.status).toBe("APPROVED");
    expect(payment.cardBrand).toBe("Visa");
    expect(payment.lastFourDigits).toBe("4905");
    expect(mocks.notify).toHaveBeenCalledWith(
      mocks.tx,
      "order-pw-1",
      "CONFIRMED",
      "order-pw-1:confirmed",
    );
    expect(mocks.importOrder).toHaveBeenCalledWith(mocks.tx, "order-pw-1");
  });

  it("rejects debit cards requesting more than 1 installment without calling Payway", async () => {
    const result = await chargePaywayOrder(prodConfig, order.id, {
      token: "dbcb2b82-df7a-4702-b8ef-717448705422",
      bin: "450799",
      lastFourDigits: "4905",
      paymentMethodId: 31, // Visa Débito
      installments: 3,
    });

    expect(result.status).toBe("CONFLICT");
    expect(mocks.createPaywayPayment).not.toHaveBeenCalled();
  });

  it("cancels order and restores product + variant stock on Payway rejection", async () => {
    mocks.createPaywayPayment.mockResolvedValue({
      outcome: "rejected",
      paywayPaymentId: "998878",
      reason: "El pago fue rechazado por la tarjeta (Fondos insuficientes).",
      httpStatus: 201,
    });

    const result = await chargePaywayOrder(prodConfig, order.id, {
      token: "dbcb2b82-df7a-4702-b8ef-717448705422",
      bin: "450799",
      lastFourDigits: "4905",
      paymentMethodId: 1,
      installments: 1,
    });

    expect(result.status).toBe("REJECTED");
    expect(order.status).toBe("CANCELLED");
    expect(payment.status).toBe("REJECTED");
    expect(stock).toBe(6);
    expect(mocks.variants.updateMany).toHaveBeenCalledTimes(1);
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("marks REVIEW and preserves stock on ambiguous timeout, then reconciles via cron lookup", async () => {
    mocks.createPaywayPayment.mockResolvedValue({
      outcome: "review",
      paywayPaymentId: null,
      reason: "Timeout de red",
      httpStatus: null,
    });

    const first = await chargePaywayOrder(prodConfig, order.id, {
      token: "dbcb2b82-df7a-4702-b8ef-717448705422",
      bin: "450799",
      lastFourDigits: "4905",
      paymentMethodId: 1,
      installments: 1,
    });

    expect(first.status).toBe("REVIEW");
    expect(payment.status).toBe("REVIEW");
    expect(order.status).toBe("PENDING");
    expect(stock).toBe(4);

    mocks.lookupPaywayPayment.mockResolvedValue({
      outcome: "approved",
      paywayPaymentId: "998899",
      siteTransactionId: payment.siteTransactionId,
      amountCents: 8_500_000,
      installments: 1,
      ticket: "TKT-999",
      authorizationCode: "AUTH-OK",
    });

    const reconciled = await reconcileDuePaywayPayments(prodConfig);
    expect(reconciled).toEqual({ checked: 1, failed: 0 });
    expect(payment.status).toBe("APPROVED");
    expect(order.status).toBe("CONFIRMED");
    expect(mocks.notify).toHaveBeenCalledTimes(1);
  });
});
