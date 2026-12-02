import { Prisma, type ModoPayment } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ModoConfig, ModoNotification } from "./modo-client";
import {
  applyModoNotification,
  reconcileDueModoPayments,
  startModoPayment,
} from "./modo-orders";

const mocks = vi.hoisted(() => ({
  payments: { findUnique: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
  orders: { findUniqueOrThrow: vi.fn(), updateMany: vi.fn() },
  products: { updateMany: vi.fn() },
  variants: { updateMany: vi.fn() },
  notification: vi.fn(),
  import: vi.fn(),
  createRequest: vi.fn(),
  requestData: vi.fn(),
}));

vi.mock("@/lib/prisma", () => {
  const client = {
    modoPayment: mocks.payments,
    order: mocks.orders,
    product: mocks.products,
    productVariant: mocks.variants,
  };
  return {
    prisma: {
      ...client,
      $transaction: (callback: (tx: typeof client) => unknown) =>
        callback(client),
    },
  };
});
vi.mock("@/lib/notifications/orders", () => ({
  enqueueOrderNotification: mocks.notification,
}));
vi.mock("@/lib/shipping/imports", () => ({
  enqueueShippingImport: mocks.import,
}));
vi.mock("./modo-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./modo-client")>()),
  createModoPaymentRequest: mocks.createRequest,
  getModoPaymentData: mocks.requestData,
}));

const config: ModoConfig = {
  environment: "production",
  origin: "https://shop.example",
  username: "merchant",
  password: "test",
  conditionCode: "3CCI",
  processorCode: "P1234",
};
const requestId = "090dc92b-311d-44aa-8acf-c164ee6a94d9";
const reference = "84db2d07-05c1-4e1d-8c8d-3f2a4b44989f";
const accepted: ModoNotification = {
  id: requestId,
  external_intention_id: reference,
  status: "ACCEPTED",
  amount: 55,
  gateway_transaction_id: "payway-transaction",
  payment_method: "CARD",
  installments: { real_quantity: 3, cft: 10 },
};

let payment: ModoPayment;
let order: {
  status: string;
  paymentId: string | null;
  total: Prisma.Decimal;
  orderNumber: string;
  items: { productId: string; quantity: number }[];
  variantReservations: { variantId: string; quantity: number }[];
};

beforeEach(() => {
  vi.resetAllMocks();
  payment = {
    orderId: "order-1",
    environment: config.environment,
    status: "OPEN",
    paymentRequestId: requestId,
    reference,
    transactionId: null,
    paidAmount: null,
    installments: null,
    expiresAt: new Date(Date.now() + 5 * 60_000),
    nextCheckAt: new Date(),
    updatedAt: new Date(),
  };
  order = {
    status: "PENDING",
    paymentId: null,
    total: new Prisma.Decimal(50),
    orderNumber: "MOK-001",
    items: [{ productId: "product-1", quantity: 2 }],
    variantReservations: [{ variantId: "variant-1", quantity: 2 }],
  };
  mocks.orders.findUniqueOrThrow.mockImplementation(async () => ({ ...order }));
  mocks.orders.updateMany.mockImplementation(async ({ data }) => {
    Object.assign(order, data);
    return { count: 1 };
  });
  mocks.payments.findUnique.mockImplementation(async () => ({
    ...payment,
    order: { ...order },
  }));
  mocks.payments.findMany.mockImplementation(async () => [{ ...payment }]);
  mocks.payments.updateMany.mockImplementation(async ({ data }) => {
    Object.assign(payment, data, { updatedAt: new Date() });
    return { count: 1 };
  });
});

describe("MODO order payments", () => {
  it("creates the hosted checkout from the saved total and reuses it on retry", async () => {
    payment.status = "PENDING";
    payment.paymentRequestId = null;
    payment.reference = null;
    mocks.createRequest.mockResolvedValue({
      id: requestId,
      expiresAt: payment.expiresAt,
    });

    const checkout = new URL(
      (await startModoPayment(config, payment.orderId))!,
    );
    expect(checkout.origin).toBe("https://site.modo.com.ar");
    expect(checkout.searchParams.get("id")).toBe(requestId);
    expect(checkout.searchParams.get("callbackSuccess")).toContain(
      "orderId=order-1",
    );
    expect(mocks.createRequest).toHaveBeenCalledWith(config, {
      description: "Pedido Moksha MOK-001",
      amount: 50,
      reference: payment.reference,
    });
    expect(await startModoPayment(config, payment.orderId)).toBe(checkout.href);
    expect(mocks.createRequest).toHaveBeenCalledTimes(1);
  });

  it("confirms an approved financed payment only once and enqueues fulfillment", async () => {
    expect(await applyModoNotification("production", accepted)).toBe(
      payment.orderId,
    );
    await applyModoNotification("production", accepted);
    expect(order).toMatchObject({
      status: "CONFIRMED",
      paymentId: "payway-transaction",
    });
    expect(payment).toMatchObject({ status: "ACCEPTED", installments: 3 });
    expect(payment.paidAmount?.toNumber()).toBe(55);
    expect(mocks.orders.updateMany).toHaveBeenCalledTimes(1);
    expect(mocks.notification).toHaveBeenCalledTimes(1);
    expect(mocks.import).toHaveBeenCalledTimes(1);
  });

  it("ignores a different environment or reference and flags a lower amount for review", async () => {
    await applyModoNotification("preprod", accepted);
    await applyModoNotification("production", {
      ...accepted,
      external_intention_id: requestId,
    });
    expect(payment.status).toBe("OPEN");
    await applyModoNotification("production", { ...accepted, amount: 49 });
    expect(payment.status).toBe("REVIEW");
    expect(order.status).toBe("PENDING");
    expect(mocks.notification).not.toHaveBeenCalled();
  });

  it("restores reserved products and variants once when a payment is rejected", async () => {
    const rejected = { ...accepted, status: "REJECTED" };
    await applyModoNotification("production", rejected);
    await applyModoNotification("production", rejected);
    expect(order.status).toBe("CANCELLED");
    expect(payment.status).toBe("REJECTED");
    expect(mocks.products.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: "product-1" },
      data: { stock: { increment: 2 } },
    });
    expect(mocks.variants.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: "variant-1" },
      data: { stock: { increment: 2 } },
    });
  });

  it("closes an expired unpaid request only after checking MODO, preserving processing requests", async () => {
    payment.expiresAt = new Date(Date.now() - 6 * 60_000);
    mocks.requestData.mockResolvedValue({
      id: requestId,
      status: "PROCESSING",
    });
    await reconcileDueModoPayments(config);
    expect(payment.status).toBe("PROCESSING");
    expect(order.status).toBe("PENDING");
    expect(mocks.products.updateMany).not.toHaveBeenCalled();

    payment.status = "OPEN";
    mocks.requestData.mockResolvedValue({
      id: requestId,
      status: "CREATED",
      transaction_data: null,
    });
    await reconcileDueModoPayments(config);
    expect(payment.status).toBe("EXPIRED");
    expect(order.status).toBe("CANCELLED");
  });
});
