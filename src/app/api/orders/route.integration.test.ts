import { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { DEFAULT_SHIPPING_CONFIG } from "@/lib/shipping/settings";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  findProducts: vi.fn(),
  findOrder: vi.fn(),
  findOrderOrThrow: vi.fn(),
  transaction: vi.fn(),
  startModo: vi.fn(),
}));
vi.mock("next-auth", () => ({ getServerSession: mocks.getSession }));
vi.mock("@/lib/auth/config", () => ({ authOptions: {} }));
vi.mock("@/lib/notifications/orders", () => ({
  enqueueOrderNotification: vi.fn().mockResolvedValue({ id: "notification-1" }),
  dispatchOrderNotifications: vi.fn().mockResolvedValue({ sent: 0, failed: 0 }),
}));
vi.mock("@/lib/payments/modo-orders", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/payments/modo-orders")>()),
  startModoPayment: mocks.startModo,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    shippingSettings: { findUnique: vi.fn().mockResolvedValue(null) },
    product: { findMany: mocks.findProducts },
    order: {
      findUnique: mocks.findOrder,
      findUniqueOrThrow: mocks.findOrderOrThrow,
    },
    $transaction: mocks.transaction,
  },
}));

import { POST } from "./route";
import {
  enqueueOrderNotification,
  dispatchOrderNotifications,
} from "@/lib/notifications/orders";

const idempotencyKey = "e7130124-c470-4057-9066-fffe46883d21";
const shippingData = {
  firstName: "Ana",
  lastName: "Pérez",
  address1: "Calle 123",
  streetName: "Calle",
  streetNumber: "123",
  floor: "",
  apartment: "",
  city: "Bahía Blanca",
  state: "Buenos Aires",
  zipCode: "8000",
  email: "ana@example.test",
  address2: "",
  phone: "2915551234",
  shippingMethod: "standard",
  saveAddress: false,
};

function requestBody() {
  return {
    shippingData: { ...shippingData },
    paymentData: {
      paymentMethod: "TRANSFERENCIA",
      paymentId: "untrusted-browser-id",
    },
    items: [
      {
        productId: "product-a",
        quantity: 2,
        price: 1,
        variants: {} as Record<string, string>,
      },
    ],
    idempotencyKey,
  };
}
function request(body: unknown = requestBody()) {
  return new Request("https://shop.example/api/orders", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

type Variant = {
  id: string;
  name: string;
  value: string;
  price: Prisma.Decimal | null;
  stock: number | null;
};
type Product = {
  id: string;
  name: string;
  slug: string;
  price: Prisma.Decimal;
  stock: number;
  isActive: boolean;
  variants: Variant[];
};
type OrderFixture = {
  id: string;
  userId: string;
  orderNumber: string;
  status: string;
  total: Prisma.Decimal;
  subtotal: Prisma.Decimal;
  shipping: Prisma.Decimal;
  currency: string;
  paymentMethod: string;
  checkoutKey: string;
  checkoutRequestHash: string;
  contactEmail: string;
  shippingMethod: string;
  variantReservations: unknown;
  paymentId: string | null;
  trackingNumber: null;
  createdAt: Date;
  shippingAddress: typeof shippingData;
  items: Array<{
    id: string;
    productId: string;
    quantity: number;
    price: Prisma.Decimal;
    product: { name: string; slug: string; images: Array<{ url: string }> };
  }>;
};
type Database = {
  products: Product[];
  orders: OrderFixture[];
  addresses: Array<{
    id: string;
    userId: string;
    isSaved: boolean;
    isDefault: boolean;
    address1?: string;
  }>;
};
let database: Database;
let reservationFailure: string | null;
let simulateOrderRace: boolean;
let createAddress: ReturnType<typeof vi.fn>;
let createOrder: ReturnType<typeof vi.fn>;
let reserveProduct: ReturnType<typeof vi.fn>;
let reserveVariant: ReturnType<typeof vi.fn>;
let updateAddressDefaults: ReturnType<typeof vi.fn>;

function initialDatabase(): Database {
  return {
    products: [
      {
        id: "product-a",
        name: "Anillo",
        slug: "anillo",
        price: new Prisma.Decimal("1999.99"),
        stock: 5,
        isActive: true,
        variants: [],
      },
      {
        id: "product-b",
        name: "Collar",
        slug: "collar",
        price: new Prisma.Decimal("400.00"),
        stock: 3,
        isActive: true,
        variants: [],
      },
    ],
    orders: [],
    addresses: [],
  };
}
function copyDatabase(source: Database): Database {
  return {
    products: source.products.map((product) => ({
      ...product,
      price: new Prisma.Decimal(product.price),
      variants: product.variants.map((variant) => ({ ...variant })),
    })),
    orders: source.orders.map((order) => ({
      ...order,
      items: order.items.map((item) => ({ ...item })),
    })),
    addresses: source.addresses.map((address) => ({ ...address })),
  };
}

beforeEach(() => {
  vi.mocked(prisma.shippingSettings.findUnique).mockResolvedValue(null);
  database = initialDatabase();
  reservationFailure = null;
  simulateOrderRace = false;
  createAddress = vi.fn();
  createOrder = vi.fn();
  reserveProduct = vi.fn();
  reserveVariant = vi.fn();
  updateAddressDefaults = vi.fn();
  mocks.getSession.mockResolvedValue({ user: { id: "user-1", role: "USER" } });
  mocks.findProducts.mockImplementation(async ({ where }) =>
    database.products
      .filter((product) => where.id.in.includes(product.id) && product.isActive)
      .map((product) => ({ ...product })),
  );
  mocks.findOrder.mockImplementation(async ({ where }) => {
    const order = database.orders.find((row) =>
      where.checkoutKey
        ? row.checkoutKey === where.checkoutKey
        : row.id === where.id,
    );
    return order ?? null;
  });
  mocks.findOrderOrThrow.mockImplementation(async ({ where }) => {
    const order = database.orders.find((row) => row.id === where.id);
    if (!order) throw new Error("Order not found");
    return order;
  });
  mocks.transaction.mockImplementation(async (callback) => {
    const working = copyDatabase(database);
    let parallelWinner: Database | null = null;
    reserveProduct.mockImplementation(async ({ where, data }) => {
      const product = working.products.find((row) => row.id === where.id);
      if (
        !product ||
        !product.isActive ||
        product.stock < where.stock.gte ||
        !product.price.equals(where.price) ||
        reservationFailure === where.id
      ) {
        return { count: 0 };
      }
      product.stock -= data.stock.decrement;
      return { count: 1 };
    });
    reserveVariant.mockImplementation(async ({ where, data }) => {
      const variant = working.products
        .flatMap((product) => product.variants)
        .find((row) => row.id === where.id);
      if (
        !variant ||
        variant.stock === null ||
        variant.stock < where.stock.gte ||
        reservationFailure === where.id
      )
        return { count: 0 };
      variant.stock -= data.stock.decrement;
      return { count: 1 };
    });
    createAddress.mockImplementation(async ({ data }) => {
      const address = {
        ...data,
        id: `address-${working.addresses.length + 1}`,
      };
      working.addresses.push(address);
      return address;
    });
    updateAddressDefaults.mockImplementation(async ({ where, data }) => {
      const matching = working.addresses.filter(
        (address) =>
          address.userId === where.userId &&
          address.isDefault === where.isDefault,
      );
      matching.forEach((address) => Object.assign(address, data));
      return { count: matching.length };
    });
    createOrder.mockImplementation(async ({ data }) => {
      const order: OrderFixture = {
        ...data,
        id: `order-${working.orders.length + 1}`,
        createdAt: new Date("2026-11-03T15:00:00Z"),
        trackingNumber: null,
        shippingAddress: { ...shippingData },

        items: data.items.create.map(
          (
            item: {
              productId: string;
              quantity: number;
              price: Prisma.Decimal;
            },
            index: number,
          ) => {
            const product = working.products.find(
              (row) => row.id === item.productId,
            )!;
            return {
              ...item,
              id: `item-${index + 1}`,
              product: {
                name: product.name,
                slug: product.slug,
                images: [{ url: "/test-ring.jpg" }],
              },
            };
          },
        ),
      };
      working.orders.push(order);
      if (simulateOrderRace) {
        parallelWinner = copyDatabase(working);
        throw new Prisma.PrismaClientKnownRequestError("Order key race", {
          code: "P2002",
          clientVersion: "test",
        });
      }
      return order;
    });
    try {
      const result = await callback({
        product: { updateMany: reserveProduct },
        productVariant: { updateMany: reserveVariant },
        address: { create: createAddress, updateMany: updateAddressDefaults },
        order: { create: createOrder },
      });
      database = working;
      return result;
    } catch (error) {
      if (parallelWinner) database = parallelWinner;
      throw error;
    }
  });
});

afterEach(() => vi.unstubAllEnvs());

describe("POST /api/orders checkout", () => {
  it("rejects MODO before reserving stock if the method is disabled", async () => {
    vi.stubEnv("MODO_ENABLED", "false");
    const body = requestBody();
    body.paymentData.paymentMethod = "MODO";
    expect((await POST(request(body))).status).toBe(503);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.startModo).not.toHaveBeenCalled();
  });

  it("creates the MODO payment record with the order and reuses the order on retry", async () => {
    vi.stubEnv("MODO_ENABLED", "true");
    vi.stubEnv("MODO_ENVIRONMENT", "preprod");
    vi.stubEnv("MODO_USERNAME", "test");
    vi.stubEnv("MODO_PASSWORD", "test");
    vi.stubEnv("MODO_PROCESSOR_CODE", "P1019");
    vi.stubEnv("PUBLIC_BASE_URL", "https://shop.example");
    const url = "https://site.preprod.modo.com.ar/checkout?id=fixture";
    mocks.startModo.mockResolvedValue(url);
    const body = requestBody();
    body.paymentData.paymentMethod = "MODO";

    const created = await POST(request(body));
    expect(created.status).toBe(201);
    const payload = await created.json();
    expect(payload.checkout).toEqual({ url });
    expect(payload.order).toMatchObject({ status: "PENDING", paymentMethod: "MODO" });
    expect(createOrder.mock.calls[0][0].data).toMatchObject({
      paymentId: null,
      modoPayment: { create: { environment: "preprod" } },
    });
    expect(enqueueOrderNotification).not.toHaveBeenCalled();

    const replayed = await POST(request(body));
    expect((await replayed.json()).checkout).toEqual({ url });
    expect(createOrder).toHaveBeenCalledTimes(1);
    expect(database.products[0].stock).toBe(3);
  });

  it("requires an authenticated customer before reading products or changing state", async () => {
    mocks.getSession.mockResolvedValue(null);
    expect((await POST(request())).status).toBe(401);
    expect(mocks.findProducts).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("rejects the retired Clover method before creating or reserving an order", async () => {
    const body = requestBody();
    body.paymentData.paymentMethod = "CLOVER";
    expect((await POST(request(body))).status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(database).toEqual(initialDatabase());
  });

  it.each([-1, 0, 1.5, 1001, Number.MAX_SAFE_INTEGER, "2", null])(
    "rejects invalid item quantity %j",
    async (quantity) => {
      const body = requestBody();
      const response = await POST(
        request({ ...body, items: [{ ...body.items[0], quantity }] }),
      );
      expect(response.status).toBe(400);
      expect(mocks.transaction).not.toHaveBeenCalled();
    },
  );

  it("rejects the legacy direct-card flow before transmitting or storing card data", async () => {
    const body = requestBody();
    const response = await POST(
      request({
        ...body,
        paymentData: {
          paymentMethod: "TARJETA",
          cardNumber: "4111111111111111",
          cvv: "123",
          paymentId: "forged",
        },
      }),
    );
    expect(response.status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.findProducts).not.toHaveBeenCalled();
  });

  it("uses database prices and exact decimals for the order", async () => {
    const response = await POST(request());
    const payload = await response.json();
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(payload.order).toMatchObject({
      total: 8999.98,
      status: "PENDING",
      paymentMethod: "TRANSFERENCIA",
    });
    expect(database.orders[0].subtotal.toFixed(2)).toBe("3999.98");
    expect(database.orders[0].items[0].price.toFixed(2)).toBe("1999.99");
    expect(database.orders[0].total.toFixed(2)).toBe("8999.98");
    expect(database.products[0].stock).toBe(3);
    expect(payload.checkout).toBeNull();
  });

  it("ignores a payment ID supplied by the browser", async () => {
    await POST(request());
    expect(database.orders[0].paymentId).toBeNull();
    expect(createOrder.mock.calls[0][0].data.paymentId).toBeNull();
  });

  it("rolls back previous inventory reservations when a later product loses its stock race", async () => {
    reservationFailure = "product-b";
    const body = requestBody();
    body.items.push({
      productId: "product-b",
      quantity: 1,
      price: 1,
      variants: {},
    });
    expect((await POST(request(body))).status).toBe(409);
    expect(reserveProduct).toHaveBeenCalledTimes(2);
    expect(database).toEqual(initialDatabase());
    expect(createAddress).not.toHaveBeenCalled();
    expect(createOrder).not.toHaveBeenCalled();
  });

  it("checks combined quantities for repeated products before reserving stock", async () => {
    const body = requestBody();
    body.items.push({ ...body.items[0], quantity: 4 });
    expect((await POST(request(body))).status).toBe(409);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("cannot sell an inactive or missing product", async () => {
    database.products[0].isActive = false;
    expect((await POST(request())).status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("reserves both the selected variant and product and records the stock needed for failure recovery", async () => {
    database.products[0].variants = [
      { id: "size-16", name: "Talle", value: "16", price: null, stock: 3 },
    ];
    const body = requestBody();
    body.items[0].variants = { Talle: "16" };
    const response = await POST(request(body));
    expect(response.status).toBe(201);
    expect(database.products[0].stock).toBe(3);
    expect(database.products[0].variants[0].stock).toBe(1);
    expect(database.orders[0].variantReservations).toEqual([
      { variantId: "size-16", quantity: 2 },
    ]);
    expect(reserveVariant).toHaveBeenCalledTimes(1);
  });

  it("rejects a checkout without the required product variant", async () => {
    database.products[0].variants = [
      { id: "size-16", name: "Talle", value: "16", price: null, stock: 3 },
    ];
    expect((await POST(request())).status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("does not charge an undisclosed variant surcharge", async () => {
    database.products[0].variants = [
      {
        id: "size-16",
        name: "Talle",
        value: "16",
        price: new Prisma.Decimal("2100.00"),
        stock: 3,
      },
    ];
    const body = requestBody();
    body.items[0].variants = { Talle: "16" };
    expect((await POST(request(body))).status).toBe(409);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("rolls back parent stock when the variant loses its reservation race", async () => {
    database.products[0].variants = [
      { id: "size-16", name: "Talle", value: "16", price: null, stock: 3 },
    ];
    const before = copyDatabase(database);
    const body = requestBody();
    body.items[0].variants = { Talle: "16" };
    reservationFailure = "size-16";
    expect((await POST(request(body))).status).toBe(409);
    expect(reserveProduct).toHaveBeenCalledTimes(1);
    expect(reserveVariant).toHaveBeenCalledTimes(1);
    expect(database).toEqual(before);
    expect(createOrder).not.toHaveBeenCalled();
  });

  it("returns the same checkout on an identical retry without reserving or creating again", async () => {
    const first = await POST(request());
    const firstPayload = await first.json();
    const afterFirst = copyDatabase(database);
    mocks.transaction.mockClear();
    mocks.findProducts.mockClear();
    const retry = await POST(request());
    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual(firstPayload);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.findProducts).not.toHaveBeenCalled();
    expect(database).toEqual(afterFirst);
  });

  it("rejects reuse of an idempotency key for a changed request", async () => {
    await POST(request());
    mocks.transaction.mockClear();
    const body = requestBody();
    body.shippingData.zipCode = "8001";
    expect((await POST(request(body))).status).toBe(409);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(database.orders).toHaveLength(1);
    expect(database.products[0].stock).toBe(3);
  });

  it("does not expose another customer's order through a reused idempotency key", async () => {
    await POST(request());
    mocks.transaction.mockClear();
    mocks.findOrder.mockClear();
    mocks.getSession.mockResolvedValue({
      user: { id: "other-user", role: "USER" },
    });
    const response = await POST(request());
    expect(response.status).toBe(409);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(
      mocks.findOrder.mock.calls.every(
        ([args]) => args.where.checkoutKey === idempotencyKey,
      ),
    ).toBe(true);
    expect(await response.text()).not.toContain("order-1");
  });

  it.each(["TRANSFERENCIA", "EFECTIVO", "MERCADO_PAGO"])(
    "creates and retries %s orders without duplicate orders or reservations",
    async (method) => {
      const body = requestBody();
      body.paymentData.paymentMethod = method;
      const created = await POST(request(body));
      const firstPayload = await created.json();
      expect(created.status).toBe(201);
      expect(firstPayload).toMatchObject({
        checkout: null,
        order: {
          paymentMethod: method,
          status: "PENDING",
          contactEmail: shippingData.email,
          shippingMethod: "standard",
          total: 8999.98,
        },
      });
      expect(database.orders[0].paymentId).toBeNull();
      mocks.transaction.mockClear();
      mocks.findProducts.mockClear();
      const retried = await POST(request(body));
      expect(retried.status).toBe(200);
      expect(await retried.json()).toEqual(firstPayload);
      expect(database.orders).toHaveLength(1);
      expect(database.addresses).toHaveLength(1);
      expect(database.products[0].stock).toBe(3);
      expect(mocks.transaction).not.toHaveBeenCalled();
      expect(mocks.findProducts).not.toHaveBeenCalled();
    },
  );

  it.each(["TRANSFERENCIA", "EFECTIVO", "MERCADO_PAGO"])(
    "requires a valid checkout key for %s too",
    async (method) => {
      const body = requestBody();
      body.paymentData.paymentMethod = method;
      body.idempotencyKey = "invalid-key";
      expect((await POST(request(body))).status).toBe(400);
      expect(mocks.transaction).not.toHaveBeenCalled();
    },
  );

  it("rejects changing the payment method when reusing a manual checkout key", async () => {
    const body = requestBody();
    body.paymentData.paymentMethod = "TRANSFERENCIA";
    await POST(request(body));
    mocks.transaction.mockClear();
    body.paymentData.paymentMethod = "EFECTIVO";
    expect((await POST(request(body))).status).toBe(409);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(database.orders).toHaveLength(1);
  });

  it("rejects changing the delivery data when reusing a manual checkout key", async () => {
    const body = requestBody();
    body.paymentData.paymentMethod = "EFECTIVO";
    await POST(request(body));
    mocks.transaction.mockClear();
    body.shippingData.address1 = "Otra calle 500";
    expect((await POST(request(body))).status).toBe(409);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(database.products[0].stock).toBe(3);
  });

  it("protects manual checkout keys from reuse by another customer", async () => {
    const body = requestBody();
    body.paymentData.paymentMethod = "TRANSFERENCIA";
    await POST(request(body));
    mocks.transaction.mockClear();
    mocks.getSession.mockResolvedValue({
      user: { id: "other-user", role: "USER" },
    });
    expect((await POST(request(body))).status).toBe(409);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("recovers an order-key race for manual payment without reserving twice", async () => {
    const body = requestBody();
    body.paymentData.paymentMethod = "TRANSFERENCIA";
    simulateOrderRace = true;
    const response = await POST(request(body));
    expect(response.status).toBe(200);
    expect((await response.json()).checkout).toBeNull();
    expect(database.orders).toHaveLength(1);
    expect(database.products[0].stock).toBe(3);
    expect(database.addresses).toHaveLength(1);
    expect(
      mocks.findOrder.mock.calls.filter(
        ([args]) => args.where.checkoutKey === idempotencyKey,
      ),
    ).toHaveLength(2);
  });

  it.each(["TRANSFERENCIA", "EFECTIVO", "MERCADO_PAGO"])(
    "reserves variant inventory for %s and stores its recovery snapshot",
    async (method) => {
      database.products[0].variants = [
        { id: "size-16", name: "Talle", value: "16", price: null, stock: 3 },
      ];
      const body = requestBody();
      body.paymentData.paymentMethod = method;
      body.items[0].variants = { Talle: "16" };
      expect((await POST(request(body))).status).toBe(201);
      expect(database.products[0].stock).toBe(3);
      expect(database.products[0].variants[0].stock).toBe(1);
      expect(database.orders[0].variantReservations).toEqual([
        { variantId: "size-16", quantity: 2 },
      ]);
    },
  );

  it.each(["TRANSFERENCIA", "EFECTIVO", "MERCADO_PAGO"])(
    "rejects missing variants for %s before reserving anything",
    async (method) => {
      database.products[0].variants = [
        { id: "size-16", name: "Talle", value: "16", price: null, stock: 3 },
      ];
      const body = requestBody();
      body.paymentData.paymentMethod = method;
      expect((await POST(request(body))).status).toBe(400);
      expect(mocks.transaction).not.toHaveBeenCalled();
    },
  );

  it("rolls back manual product stock when its selected variant loses a race", async () => {
    database.products[0].variants = [
      { id: "size-16", name: "Talle", value: "16", price: null, stock: 3 },
    ];
    const previous = copyDatabase(database);
    const body = requestBody();
    body.paymentData.paymentMethod = "EFECTIVO";
    body.items[0].variants = { Talle: "16" };
    reservationFailure = "size-16";
    expect((await POST(request(body))).status).toBe(409);
    expect(database).toEqual(previous);
  });

  it.each([1, "8999.98", -1, null])(
    "rejects a changed or invalid expectedTotal %j without creating an order",
    async (expectedTotal) => {
      const response = await POST(request({ ...requestBody(), expectedTotal }));
      expect(response.status).toBe(409);
      expect(mocks.transaction).not.toHaveBeenCalled();
      expect(database).toEqual(initialDatabase());
    },
  );

  it("compares the displayed total but always charges the database amount", async () => {
    const response = await POST(
      request({ ...requestBody(), expectedTotal: 8999.98 }),
    );
    expect(response.status).toBe(201);
    expect((await response.json()).order.total).toBe(8999.98);
  });

  it("uses the shared express rate and keeps contact and delivery choices on the order", async () => {
    const body = requestBody();
    body.shippingData.shippingMethod = "express";
    vi.mocked(prisma.shippingSettings.findUnique).mockResolvedValue({
      id: "default",
      updatedAt: new Date(),
      config: {
        ...DEFAULT_SHIPPING_CONFIG,
        workflow: "micorreo_csv",
        expressEnabled: true,
        insurance: { ...DEFAULT_SHIPPING_CONFIG.insurance },
      },
    });
    body.shippingData.email = "recipient@example.test";
    const response = await POST(request({ ...body, expectedTotal: 15999.98 }));
    expect(response.status).toBe(201);
    expect((await response.json()).order).toMatchObject({
      total: 15999.98,
      contactEmail: "recipient@example.test",
      shippingMethod: "express",
    });
    expect(database.orders[0].shipping.toFixed(2)).toBe("12000.00");
  });

  it("applies the standard free shipping threshold using the authoritative subtotal", async () => {
    database.products[0].price = new Prisma.Decimal("30000.00");
    const response = await POST(
      request({ ...requestBody(), expectedTotal: 60000 }),
    );
    expect(response.status).toBe(201);
    expect((await response.json()).order.total).toBe(60000);
    expect(database.orders[0].shipping.toFixed(2)).toBe("0.00");
    expect(createOrder.mock.calls[0][0].data.shippingSnapshot).toMatchObject({
      source: "fixed",
      originalCost: 5000,
      cost: 0,
      freeShipping: true,
      freeShippingThreshold: 50000,
      postalCode: "8000",
    });
  });

  it("persists the structured API destination using the authoritative subtotal as declared value", async () => {
    const body = requestBody();
    body.shippingData.address1 = "Dirección antigua";
    body.shippingData.floor = "2";
    body.shippingData.apartment = "B";
    const response = await POST(request(body));
    expect(response.status).toBe(201);
    expect(createOrder.mock.calls[0][0].data.shippingPreparation).toMatchObject(
      {
        streetName: "Calle",
        streetNumber: "123",
        floor: "2",
        apartment: "B",
        provinceCode: "B",
        recipientPhone: "2915551234",
        declaredValue: database.orders[0].subtotal.toNumber(),
      },
    );
    expect(createAddress.mock.calls[0][0].data).toMatchObject({
      address1: "Calle 123",
      address2: "Piso 2, Dpto B",
    });
  });

  it.each([
    { streetName: "", streetNumber: "" },
    { floor: "1234" },
    { streetNumber: "1".repeat(31) },
    { streetName: "A".repeat(190), streetNumber: "123" },
  ])(
    "rejects unusable API address data before creating a payment %j",
    async (changes) => {
      const body = requestBody();
      Object.assign(body.shippingData, changes);
      const response = await POST(request(body));
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(database.orders).toHaveLength(0);
      expect(createAddress).not.toHaveBeenCalled();
    },
  );

  it("records the received email in the order transaction and dispatches only after commit", async () => {
    const response = await POST(request());
    expect(response.status).toBe(201);
    const orderId = database.orders[0].id;
    expect(enqueueOrderNotification).toHaveBeenCalledWith(
      expect.anything(),
      orderId,
      "CREATED",
      `${orderId}:created`,
    );
    expect(dispatchOrderNotifications).toHaveBeenCalledWith(orderId);
    await POST(request());
    expect(enqueueOrderNotification).toHaveBeenCalledTimes(1);
  });

  it("rejects an invalid postal code before reserving stock", async () => {
    const body = requestBody();
    body.shippingData.zipCode = "invalid";
    expect((await POST(request(body))).status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(enqueueOrderNotification).not.toHaveBeenCalled();
  });

  it("charges declared value independently of free freight and records its pending purchase", async () => {
    vi.mocked(prisma.shippingSettings.findUnique).mockResolvedValue({
      id: "default",
      updatedAt: new Date(),
      config: {
        ...DEFAULT_SHIPPING_CONFIG,
        insurance: {
          mode: "optional",
          feeFixed: 400,
          feePercentage: 1,
          maxDeclaredValue: 100000,
          terms: "Servicio y cobertura admitidos por el contrato.",
          providerConfirmed: true,
        },
      },
    });
    database.products[0].price = new Prisma.Decimal("30000.00");
    const body = {
      ...requestBody(),
      shippingData: { ...shippingData, insuranceSelected: true },
      expectedTotal: 61000,
    };
    const response = await POST(request(body));
    expect(response.status).toBe(201);
    expect(database.orders[0].shipping.toFixed(2)).toBe("1000.00");
    expect(database.orders[0].total.toFixed(2)).toBe("61000.00");
    expect(createOrder.mock.calls[0][0].data.shippingSnapshot).toMatchObject({
      cost: 0,
      freeShipping: true,
      insurance: {
        selected: true,
        cost: 1000,
        declaredValue: 60000,
        status: "PENDING",
      },
    });
    const conflicting = await POST(
      request({
        ...body,
        shippingData: { ...body.shippingData, insuranceSelected: false },
      }),
    );
    expect(conflicting.status).toBe(409);
    expect(database.orders).toHaveLength(1);
  });

  it("requires configured coverage server-side and rejects its removal from the expected total", async () => {
    vi.mocked(prisma.shippingSettings.findUnique).mockResolvedValue({
      id: "default",
      updatedAt: new Date(),
      config: {
        ...DEFAULT_SHIPPING_CONFIG,
        insurance: {
          mode: "required",
          feeFixed: 100,
          feePercentage: 0,
          maxDeclaredValue: 100000,
          terms: "Servicio y cobertura admitidos por el contrato.",
          providerConfirmed: true,
        },
      },
    });
    expect(
      (await POST(request({ ...requestBody(), expectedTotal: 8999.98 })))
        .status,
    ).toBe(409);
    expect(database.orders).toHaveLength(0);
    const response = await POST(
      request({ ...requestBody(), expectedTotal: 9099.98 }),
    );
    expect(response.status).toBe(201);
    expect(
      createOrder.mock.calls[0][0].data.shippingSnapshot.insurance,
    ).toMatchObject({ required: true, selected: true, cost: 100 });
  });

  it("keeps an unsaved shipping snapshot linked to its order without saving it to the address book", async () => {
    await POST(request());
    expect(database.addresses[0]).toMatchObject({
      isSaved: false,
      isDefault: false,
      userId: "user-1",
    });
    expect(createOrder.mock.calls[0][0].data.shippingAddressId).toBe(
      database.addresses[0].id,
    );
    expect(updateAddressDefaults).not.toHaveBeenCalled();
  });

  it("saves the selected address and replaces only that customer's previous default atomically", async () => {
    database.addresses = [
      { id: "old-default", userId: "user-1", isSaved: true, isDefault: true },
      { id: "other-default", userId: "user-2", isSaved: true, isDefault: true },
    ];
    const body = requestBody();
    body.shippingData.saveAddress = true;
    expect((await POST(request(body))).status).toBe(201);
    expect(
      database.addresses.filter(
        (address) => address.userId === "user-1" && address.isDefault,
      ),
    ).toHaveLength(1);
    expect(
      database.addresses.find((address) => address.id === "old-default")!
        .isDefault,
    ).toBe(false);
    expect(
      database.addresses.find((address) => address.id === "other-default")!
        .isDefault,
    ).toBe(true);
    expect(database.addresses[2]).toMatchObject({
      isSaved: false,
      isDefault: false,
    });
    expect(database.addresses[3]).toMatchObject({
      isSaved: true,
      isDefault: true,
    });
    expect(createOrder.mock.calls[0][0].data.shippingAddressId).toBe(
      database.addresses[2].id,
    );
    expect(createAddress).toHaveBeenCalledTimes(2);
    database.addresses[3].address1 = "Nueva dirección en libreta";
    expect(database.addresses[2].address1).toBe(shippingData.address1);
  });
});
