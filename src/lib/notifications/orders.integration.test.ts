import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  updateMany: vi.fn(),
  update: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    orderNotification: {
      findMany: mocks.findMany,
      updateMany: mocks.updateMany,
      update: mocks.update,
    },
  },
}));
import {
  dispatchOrderNotifications,
  enqueueOrderNotification,
  enqueueTrackingNotification,
  getOrderEmailConfigurationStatus,
  retryPendingOrderNotifications,
} from "./orders";

beforeEach(() => {
  vi.stubGlobal("fetch", mocks.fetch);
  vi.stubEnv("ORDER_EMAIL_ENABLED", "true");
  vi.stubEnv("ORDER_EMAIL_PROVIDER", "resend");
  vi.stubEnv("RESEND_API_KEY", "fixture-secret");
  vi.stubEnv("BREVO_API_KEY", "fixture-brevo-secret");
  vi.stubEnv("ORDER_EMAIL_FROM", "Moksha <orders@example.test>");
  vi.stubEnv("PUBLIC_BASE_URL", "https://shop.example.test");
  mocks.updateMany.mockResolvedValue({ count: 1 });
  mocks.update.mockResolvedValue({});
  mocks.findMany.mockResolvedValue([]);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function entry(overrides = {}) {
  return {
    id: "notice-1",
    eventKey: "order-1:shipped:TRACK100",
    status: "PENDING",
    attempts: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
    payload: {
      to: "recipient@example.test",
      subject: "Despachamos tu pedido",
      text: "Tracking TRACK100",
      html: "<p>Tracking TRACK100</p>",
    },
    ...overrides,
  };
}

describe("order email outbox", () => {
  it("captures the prepared destination for dispatch and never rewrites an already queued email", async () => {
    const create = vi.fn(async (input) => input);
    const preparation = {
      recipientName: "Destinataria corregida",
      recipientEmail: "prepared@example.test",
      recipientPhone: "3515554321",
      streetName: "Nueva calle",
      streetNumber: "250",
      floor: "2",
      apartment: "B",
      city: "Córdoba",
      provinceCode: "X",
      postalCode: "5000",
    };
    const tx = {
      orderNotification: {
        findUnique: vi.fn().mockResolvedValue(null),
        create,
      },
      order: {
        findUniqueOrThrow: vi
          .fn()
          .mockResolvedValue({
            id: "order-1",
            orderNumber: "MOK-1",
            contactEmail: "checkout@example.test",
            user: { email: "account@example.test" },
            subtotal: 1000,
            shipping: 500,
            total: 1500,
            trackingNumber: "TRACK100",
            shippingPreparation: preparation,
            shippingAddress: {
              firstName: "Ana",
              lastName: "Pérez",
              address1: "Anterior 100",
              address2: "Dpto anterior",
              city: "Bahía Blanca",
              state: "Buenos Aires",
              zipCode: "8000",
            },
            items: [{ quantity: 1, total: 1000, product: { name: "Anillo" } }],
          }),
      },
    };
    await enqueueOrderNotification(
      tx as unknown as Prisma.TransactionClient,
      "order-1",
      "SHIPPED",
      "order-1:shipped:TRACK100",
    );
    const payload = create.mock.calls[0][0].data.payload;
    expect(payload.to).toBe("prepared@example.test");
    expect(payload.text).toContain(
      "Entrega: Destinataria corregida, Nueva calle 250, Piso 2, Dpto B, Córdoba, Córdoba, CP 5000.",
    );
    expect(payload.text).not.toContain("Anterior 100");
    const captured = { ...payload };
    preparation.recipientEmail = "changed@example.test";
    preparation.streetName = "Otra calle";
    tx.orderNotification.findUnique.mockResolvedValue({ id: "notice-1" });
    await enqueueOrderNotification(
      tx as unknown as Prisma.TransactionClient,
      "order-1",
      "SHIPPED",
      "order-1:shipped:TRACK100",
    );
    expect(create).toHaveBeenCalledOnce();
    expect(payload).toEqual(captured);
  });
  it("captures the checkout contact, charged shipping and tracking, escaping user text", async () => {
    const create = vi.fn(async (input) => input);
    const tx = {
      orderNotification: {
        findUnique: vi.fn().mockResolvedValue(null),
        create,
      },
      order: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: "order-1",
          orderNumber: "MOK-1",
          contactEmail: "recipient@example.test",
          user: { email: "account@example.test" },
          subtotal: 100000,
          shipping: 0,
          total: 100000,
          trackingNumber: "TRACK100",
          shippingAddress: {
            firstName: "<script>",
            lastName: "Cliente",
            address1: "Calle 100",
            city: "Bahía Blanca",
            state: "Buenos Aires",
            zipCode: "8000",
          },
          items: [
            { quantity: 1, total: 100000, product: { name: "Anillo & dije" } },
          ],
        }),
      },
    };
    await enqueueOrderNotification(
      tx as unknown as Prisma.TransactionClient,
      "order-1",
      "SHIPPED",
      "order-1:shipped:TRACK100",
    );
    const payload = create.mock.calls[0][0].data.payload;
    expect(payload.to).toBe("recipient@example.test");
    expect(payload.text).toContain("Envío: Gratis");
    expect(payload.text).toContain("TRACK100");
    expect(payload.text).toContain(
      "https://shop.example.test/cuenta/pedidos/order-1",
    );
    expect(payload.html).toContain("&lt;script&gt;");
    expect(payload.html).not.toContain("<script>");
    expect(payload.html).toContain("MOKSHA");
    expect(payload.html).toContain("Seguimiento Correo Argentino");
    expect(payload.html).toContain(
      'href="https://shop.example.test/cuenta/pedidos/order-1"',
    );
    expect(payload.html).toContain(
      'href="https://www.correoargentino.com.ar/seguimiento-de-envios"',
    );
    tx.orderNotification.findUnique.mockResolvedValue({ id: "notice-1" });
    await enqueueOrderNotification(
      tx as unknown as Prisma.TransactionClient,
      "order-1",
      "SHIPPED",
      "order-1:shipped:TRACK100",
    );
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("sends nothing while disabled or when the public URL is unsafe", async () => {
    vi.stubEnv("ORDER_EMAIL_ENABLED", "false");
    await dispatchOrderNotifications("order-1");
    expect(mocks.findMany).not.toHaveBeenCalled();
    vi.stubEnv("ORDER_EMAIL_ENABLED", "true");
    vi.stubEnv("PUBLIC_BASE_URL", "javascript:alert(1)");
    expect(getOrderEmailConfigurationStatus().ready).toBe(false);
    await dispatchOrderNotifications("order-1");
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("claims delivery once, sends a stable idempotency key and records provider acceptance", async () => {
    mocks.findMany.mockResolvedValue([entry()]);
    mocks.fetch.mockResolvedValue(
      new Response(JSON.stringify({ id: "resend-1" }), { status: 200 }),
    );
    const result = await dispatchOrderNotifications("order-1");
    expect(result.sent).toBe(1);
    const [url, request] = mocks.fetch.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(request.headers["Idempotency-Key"]).toBe("order-1:shipped:TRACK100");
    expect(JSON.parse(request.body).to).toEqual(["recipient@example.test"]);
    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "notice-1", status: "SENDING", attempts: 1 },
        data: expect.objectContaining({
          status: "SENT",
          providerId: "resend-1",
          nextAttemptAt: null,
        }),
      }),
    );
    mocks.updateMany.mockResolvedValue({ count: 0 });
    await dispatchOrderNotifications("order-1");
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it("keeps an ambiguous request retryable without throwing, and requires review after the provider window", async () => {
    mocks.findMany.mockResolvedValue([entry()]);
    mocks.fetch.mockRejectedValue(new Error("network down"));
    await expect(dispatchOrderNotifications("order-1")).resolves.toMatchObject({
      failed: 1,
    });
    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "UNKNOWN",
          nextAttemptAt: expect.any(Date),
        }),
      }),
    );
    mocks.findMany.mockResolvedValue([
      entry({
        status: "UNKNOWN",
        payload: {
          ...entry().payload,
          firstAttemptAt: new Date(Date.now() - 25 * 60 * 60_000).toISOString(),
        },
      }),
    ]);
    await dispatchOrderNotifications("order-1");
    expect(mocks.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "REVIEW" }),
      }),
    );
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it("contains database failures so delivery cannot break a successful checkout", async () => {
    mocks.findMany.mockRejectedValue(
      new Error("database temporarily unavailable"),
    );
    await expect(dispatchOrderNotifications("order-1")).resolves.toMatchObject({
      failed: 1,
    });
  });

  it("uses Brevo's official contract and one stable UUID without sending through Resend", async () => {
    vi.stubEnv("ORDER_EMAIL_PROVIDER", "brevo");
    mocks.findMany.mockResolvedValue([entry()]);
    mocks.fetch.mockResolvedValue(
      new Response(JSON.stringify({ messageId: "<brevo-1@relay>" }), {
        status: 201,
      }),
    );
    await expect(dispatchOrderNotifications("order-1")).resolves.toMatchObject({
      provider: "brevo",
      sent: 1,
    });
    const [url, request] = mocks.fetch.mock.calls[0];
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(request.headers["api-key"]).toBe("fixture-brevo-secret");
    expect(request.headers.Authorization).toBeUndefined();
    expect(request.redirect).toBe("error");
    const body = JSON.parse(request.body);
    expect(body.sender).toEqual({
      name: "Moksha",
      email: "orders@example.test",
    });
    expect(body.to).toEqual([{ email: "recipient@example.test" }]);
    expect(body.headers.idempotencyKey).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(body.textContent).toBe(entry().payload.text);
    await dispatchOrderNotifications("order-1");
    expect(
      JSON.parse(mocks.fetch.mock.calls[1][1].body).headers.idempotencyKey,
    ).toBe(body.headers.idempotencyKey);
  });

  it("pins retries to the original provider, sender and message after configuration changes", async () => {
    vi.stubEnv("ORDER_EMAIL_PROVIDER", "brevo");
    vi.stubEnv("ORDER_EMAIL_FROM", "Nuevo <new@example.test>");
    mocks.findMany.mockResolvedValue([
      entry({
        status: "UNKNOWN",
        attempts: 1,
        payload: {
          ...entry().payload,
          provider: "resend",
          from: "Original <original@example.test>",
          firstAttemptAt: new Date().toISOString(),
        },
      }),
    ]);
    mocks.fetch.mockResolvedValue(
      new Response(JSON.stringify({ id: "resend-original" }), { status: 200 }),
    );
    await dispatchOrderNotifications("order-1");
    const [url, request] = mocks.fetch.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(JSON.parse(request.body).from).toBe(
      "Original <original@example.test>",
    );
    expect(JSON.parse(request.body).text).toBe(entry().payload.text);
    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          payload: expect.objectContaining({
            provider: "resend",
            from: "Original <original@example.test>",
          }),
        }),
      }),
    );
  });

  it("never switches providers when the original provider credential disappears", async () => {
    vi.stubEnv("ORDER_EMAIL_PROVIDER", "brevo");
    vi.stubEnv("RESEND_API_KEY", "");
    mocks.findMany.mockResolvedValue([
      entry({
        status: "UNKNOWN",
        attempts: 1,
        payload: {
          ...entry().payload,
          provider: "resend",
          from: "Original <original@example.test>",
          firstAttemptAt: new Date().toISOString(),
        },
      }),
    ]);
    await expect(dispatchOrderNotifications("order-1")).resolves.toMatchObject({
      failed: 1,
      sent: 0,
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("requires review for an ambiguous Brevo attempt past its safe window", async () => {
    vi.stubEnv("ORDER_EMAIL_PROVIDER", "brevo");
    mocks.findMany.mockResolvedValue([
      entry({
        status: "UNKNOWN",
        attempts: 1,
        payload: {
          ...entry().payload,
          provider: "brevo",
          firstAttemptAt: new Date(Date.now() - 15 * 60_000).toISOString(),
        },
      }),
    ]);
    await dispatchOrderNotifications("order-1", { automatic: true });
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "REVIEW",
          nextAttemptAt: null,
        }),
      }),
    );
  });

  it("treats a Brevo duplicate reply as requiring history review instead of creating another delivery", async () => {
    vi.stubEnv("ORDER_EMAIL_PROVIDER", "brevo");
    mocks.findMany.mockResolvedValue([entry()]);
    mocks.fetch.mockResolvedValue(
      new Response(JSON.stringify({ code: "duplicate_parameter" }), {
        status: 400,
      }),
    );
    await dispatchOrderNotifications("order-1");
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(mocks.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "REVIEW",
          nextAttemptAt: null,
        }),
      }),
    );
  });

  it("backs off transient failures and excludes permanent rejections from automatic retries", async () => {
    const start = Date.now();
    mocks.findMany.mockResolvedValue([entry()]);
    mocks.fetch.mockResolvedValue(new Response("{}", { status: 429 }));
    await dispatchOrderNotifications("order-1");
    const saved =
      mocks.updateMany.mock.calls[mocks.updateMany.mock.calls.length - 1][0]
        .data;
    expect(saved.status).toBe("FAILED");
    expect(saved.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(
      start + 60_000,
    );
    mocks.findMany.mockResolvedValue([
      entry({
        status: "FAILED",
        attempts: 1,
        nextAttemptAt: saved.nextAttemptAt,
      }),
    ]);
    await dispatchOrderNotifications("order-1", { automatic: true });
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    mocks.findMany.mockResolvedValue([
      entry({ status: "FAILED", attempts: 1, nextAttemptAt: null }),
    ]);
    await dispatchOrderNotifications("order-1", { automatic: true });
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it("stops exhausted retries and refuses to overwrite a newer worker attempt", async () => {
    mocks.findMany.mockResolvedValue([entry({ attempts: 6 })]);
    await dispatchOrderNotifications("order-1");
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "REVIEW" }),
      }),
    );
    mocks.findMany.mockResolvedValue([entry()]);
    mocks.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    mocks.fetch.mockResolvedValue(
      new Response(JSON.stringify({ id: "resend-1" }), { status: 200 }),
    );
    await expect(dispatchOrderNotifications("order-1")).resolves.toMatchObject({
      sent: 0,
    });
    expect(mocks.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { id: "notice-1", status: "SENDING", attempts: 1 },
      }),
    );
  });

  it("uses bounded fair queue queries and does not let an earlier permanent failure hide a due entry", async () => {
    mocks.findMany.mockImplementation(async ({ where }) =>
      where.orderId
        ? [entry()]
        : [{ orderId: "order-1" }, { orderId: "order-1" }],
    );
    mocks.fetch.mockResolvedValue(
      new Response(JSON.stringify({ id: "resend-1" }), { status: 200 }),
    );
    await expect(
      retryPendingOrderNotifications({
        limit: 2,
        deadline: Date.now() + 5_000,
      }),
    ).resolves.toMatchObject({ processedOrders: 1, sent: 1 });
    expect(mocks.findMany.mock.calls[0][0]).toMatchObject({
      take: 2,
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
    });
    expect(mocks.findMany.mock.calls[1][0]).toMatchObject({
      take: 1,
      where: { orderId: "order-1", OR: expect.any(Array) },
    });
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    await retryPendingOrderNotifications({ deadline: Date.now() + 100 });
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it("captures only the latest carrier movement with the checkout contact and stable event key", async () => {
    const create = vi.fn(async (input) => input);
    const tx = {
      orderNotification: {
        findUnique: vi.fn().mockResolvedValue(null),
        create,
      },
      order: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: "order-1",
          orderNumber: "MOK-1",
          contactEmail: "recipient@example.test",
          user: { email: "account@example.test" },
        }),
      },
    };
    const tracking = {
      trackingNumber: "TRACK100",
      status: "EN DISTRIBUCIÓN",
      events: [
        {
          date: "03-11-2026 12:00",
          description: "EN DISTRIBUCIÓN <actual>",
          location: "Bahía Blanca",
        },
        { date: "02-11-2026 12:00", description: "ANTERIOR", location: null },
      ],
    };
    await enqueueTrackingNotification(
      tx as unknown as Prisma.TransactionClient,
      "order-1",
      tracking,
      "tracking-hash-1",
    );
    const notification = create.mock.calls[0][0].data;
    expect(notification).toMatchObject({
      orderId: "order-1",
      type: "TRACKING_UPDATE",
      eventKey: "tracking-hash-1",
    });
    expect(notification.payload.to).toBe("recipient@example.test");
    expect(notification.payload.text).toContain("EN DISTRIBUCIÓN <actual>");
    expect(notification.payload.text).not.toContain("ANTERIOR");
    expect(notification.payload.html).toContain("&lt;actual&gt;");
    expect(notification.payload.html).toContain("MOKSHA");
    expect(notification.payload.html).toContain(
      'href="https://shop.example.test/cuenta/pedidos/order-1"',
    );
    expect(notification.payload.html).toContain(
      'href="https://www.correoargentino.com.ar/seguimiento-de-envios"',
    );
    tx.orderNotification.findUnique.mockResolvedValue({ id: "notice-1" });
    await enqueueTrackingNotification(
      tx as unknown as Prisma.TransactionClient,
      "order-1",
      tracking,
      "tracking-hash-1",
    );
    expect(create).toHaveBeenCalledTimes(1);
  });

  it.each(["PENDING", "CONFIRMED"])(
    "shows the charged declared value without claiming coverage before activation: %s",
    async (status) => {
      const create = vi.fn(async (input) => input);
      const tx = {
        orderNotification: {
          findUnique: vi.fn().mockResolvedValue(null),
          create,
        },
        order: {
          findUniqueOrThrow: vi.fn().mockResolvedValue({
            id: "order-1",
            orderNumber: "MOK-1",
            contactEmail: "recipient@example.test",
            user: { email: "account@example.test" },
            subtotal: 100000,
            shipping: 3000,
            total: 103000,
            trackingNumber: "TRACK100",
            shippingSnapshot: {
              cost: 0,
              freeShipping: true,
              insurance: {
                selected: true,
                cost: 3000,
                declaredValue: 100000,
                status,
                reference: "POL-1",
              },
            },
            shippingAddress: {
              firstName: "Ana",
              lastName: "Cliente",
              address1: "Calle 100",
              city: "Bahía Blanca",
              state: "Buenos Aires",
              zipCode: "8000",
            },
            items: [],
          }),
        },
      };
      await enqueueOrderNotification(
        tx as unknown as Prisma.TransactionClient,
        "order-1",
        "CREATED",
        "order-1:created",
      );
      const payload = create.mock.calls[0][0].data.payload;
      expect(payload.text).toContain("Envío: Gratis");
      expect(payload.text).toContain("Valor Declarado:");
      expect(payload.text).toContain(
        status === "CONFIRMED"
          ? "Valor Declarado contratado"
          : "Valor Declarado pendiente de contratación",
      );
      if (status === "CONFIRMED") expect(payload.text).toContain("POL-1");
    },
  );
});
