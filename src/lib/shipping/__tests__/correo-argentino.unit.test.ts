import { EventEmitter } from "node:events";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const { requestMock } = vi.hoisted(() => ({ requestMock: vi.fn() }));
vi.mock("node:https", () => ({ request: requestMock }));

type MockResponse = { status: number; body: unknown };
type Call = {
  url: string;
  options: { method: string; headers: Record<string, string | number> };
  body: unknown;
};
let replies: MockResponse[];
let calls: Call[];

async function client() {
  return import("../correo-argentino");
}

function configure() {
  vi.stubEnv("CORREO_ARGENTINO_ENABLED", "true");
  vi.stubEnv("CORREO_ARGENTINO_IMPORT_ENABLED", "true");
  vi.stubEnv("CORREO_ARGENTINO_ENVIRONMENT", "test");
  vi.stubEnv("CORREO_ARGENTINO_USERNAME", "integration-user");
  vi.stubEnv("CORREO_ARGENTINO_PASSWORD", "integration-secret");
  vi.stubEnv("CORREO_ARGENTINO_CUSTOMER_ID", "0000550137");
  vi.stubEnv("CORREO_ARGENTINO_ORIGIN_POSTAL_CODE", "1757");
}

const input = {
  postalCodeDestination: "1704",
  package: { weight: 500, height: 10, width: 20, length: 30 },
};
const rateReply = {
  validTo: "2026-11-03T20:00:00-03:00",
  rates: [
    {
      deliveredType: "D",
      productType: "CP",
      productName: "Paq.ar Clásico",
      price: 8750.5,
    },
  ],
};

const shipment = {
  extOrderId: "order-client-001",
  orderNumber: "MOK-001",
  recipient: {
    name: "Ana Pérez",
    email: "ana@example.test",
    phone: "3515551234",
  },
  address: {
    streetName: "25 de Mayo",
    streetNumber: "123",
    floor: "2",
    apartment: "A",
    city: "Córdoba",
    provinceCode: "X",
    postalCode: "5000",
  },
  package: { weight: 500, height: 10, width: 20, length: 30 },
  declaredValue: 30000.25,
  expectedContext: { customerId: "0000550137", environment: "test" as const },
};

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  configure();
  replies = [{ status: 200, body: { token: "test.jwt.token" } }];
  calls = [];
  requestMock.mockImplementation((url, options, callback) => {
    const req = new EventEmitter() as EventEmitter & {
      end: (payload?: string) => void;
      destroy: () => void;
      setTimeout: () => void;
    };
    req.destroy = vi.fn();
    req.setTimeout = vi.fn();
    req.end = (payload) => {
      calls.push({
        url,
        options,
        body: payload === undefined ? undefined : JSON.parse(payload),
      });
      const reply = replies.shift();
      if (!reply) throw new Error("Unexpected request");
      queueMicrotask(() => {
        const response = new EventEmitter() as EventEmitter & {
          statusCode: number;
        };
        response.statusCode = reply.status;
        callback(response);
        response.emit("data", Buffer.from(JSON.stringify(reply.body)));
        response.emit("end");
      });
    };
    return req;
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("MiCorreo client", () => {
  it("imports one unpaid order with the official body and keeps identifiers absent when the response only contains createdAt", async () => {
    const createdAt = "2026-11-04T12:00:00-03:00";
    replies.push({
      status: 200,
      body: { createdAt, trackingNumber: "UNVERIFIED" },
    });
    const {
      importCorreoShipment,
      getCorreoImportContext,
      getCorreoConfigurationStatus,
    } = await client();
    expect(getCorreoImportContext()).toEqual(shipment.expectedContext);
    expect(getCorreoConfigurationStatus().importsConfigured).toBe(true);
    await expect(importCorreoShipment(shipment)).resolves.toEqual({
      shippingId: null,
      trackingNumber: null,
      importedAt: createdAt,
    });
    expect(calls.map((call) => call.url.split("/").pop())).toEqual([
      "token",
      "import",
    ]);
    expect(calls[1]).toMatchObject({
      url: "https://apitest.correoargentino.com.ar/micorreo/v1/shipping/import",
      options: {
        method: "POST",
        headers: { Authorization: "Bearer test.jwt.token" },
      },
      body: {
        customerId: "0000550137",
        extOrderId: "order-client-001",
        orderNumber: "MOK-001",
        sender: {
          name: null,
          phone: null,
          cellPhone: null,
          email: null,
          originAddress: {
            streetName: null,
            streetNumber: null,
            floor: null,
            apartment: null,
            city: null,
            provinceCode: null,
            postalCode: null,
          },
        },
        recipient: { ...shipment.recipient, cellPhone: "" },
        shipping: {
          deliveryType: "D",
          productType: "CP",
          agency: null,
          address: shipment.address,
          ...shipment.package,
          declaredValue: 30000.25,
        },
      },
    });
    expect(calls[1].body).not.toHaveProperty("expectedContext");
  });

  it("keeps import mutations disabled independently from quotes and rejects a different frozen account", async () => {
    vi.stubEnv("CORREO_ARGENTINO_IMPORT_ENABLED", "false");
    const {
      importCorreoShipment,
      getCorreoImportContext,
      getCorreoConfigurationStatus,
    } = await client();
    expect(getCorreoImportContext()).toBeNull();
    expect(getCorreoConfigurationStatus()).toMatchObject({
      ratesConfigured: true,
      trackingConfigured: true,
      importsConfigured: false,
    });
    await expect(importCorreoShipment(shipment)).rejects.toMatchObject({
      code: "NOT_CONFIGURED",
      ambiguous: false,
    });
    vi.stubEnv("CORREO_ARGENTINO_IMPORT_ENABLED", "true");
    await expect(
      importCorreoShipment({
        ...shipment,
        expectedContext: { ...shipment.expectedContext, customerId: "99999" },
      }),
    ).rejects.toMatchObject({ code: "ACCOUNT_CHANGED", ambiguous: false });
    expect(calls).toHaveLength(0);
  });

  it("does not silently truncate delivery details, use unsupported services or send incomplete sender data", async () => {
    const { importCorreoShipment } = await client();
    for (const invalid of [
      { ...shipment, address: { ...shipment.address, apartment: "APTO-100" } },
      { ...shipment, package: { ...shipment.package, weight: 25001 } },
      { ...shipment, productType: "EXPRESS" },
      { ...shipment, recipient: { ...shipment.recipient, email: "invalid" } },
      { ...shipment, sender: { originAddress: { postalCode: "1757" } } },
    ])
      await expect(
        importCorreoShipment(invalid as typeof shipment),
      ).rejects.toMatchObject({ code: "INVALID_INPUT", ambiguous: false });
    expect(calls).toHaveLength(0);
  });

  it.each([401, 422, 429])(
    "does not retry an import rejected with HTTP %s",
    async (status) => {
      replies.push({
        status,
        body: { message: "private upstream recipient details" },
      });
      const { importCorreoShipment } = await client();
      await expect(importCorreoShipment(shipment)).rejects.toMatchObject({
        code: "REJECTED",
        status,
        ambiguous: false,
      });
      expect(
        calls.filter((call) => call.url.endsWith("/shipping/import")),
      ).toHaveLength(1);
      expect(calls).toHaveLength(2);
    },
  );

  it.each([409, 500, 503])(
    "requires reconciliation after ambiguous HTTP %s without repeating the import",
    async (status) => {
      replies.push({ status, body: {} });
      const { importCorreoShipment } = await client();
      await expect(importCorreoShipment(shipment)).rejects.toMatchObject({
        code: "UNKNOWN",
        status,
        ambiguous: true,
      });
      expect(
        calls.filter((call) => call.url.endsWith("/shipping/import")),
      ).toHaveLength(1);
    },
  );

  it("distinguishes a known duplicate from an unknown 402 and never exposes its upstream message", async () => {
    replies.push({
      status: 402,
      body: {
        message:
          "La orden ya fue importada con anterioridad. Private recipient@example.test",
      },
    });
    const { importCorreoShipment } = await client();
    const duplicate = await importCorreoShipment(shipment).catch(
      (error) => error,
    );
    expect(duplicate).toMatchObject({
      code: "DUPLICATE",
      status: 402,
      ambiguous: true,
    });
    expect(duplicate.message).not.toContain("recipient@example.test");
    replies.push({ status: 402, body: null });
    await expect(importCorreoShipment(shipment)).rejects.toMatchObject({
      code: "UNKNOWN",
      status: 402,
      ambiguous: true,
    });
    expect(
      calls.filter((call) => call.url.endsWith("/shipping/import")),
    ).toHaveLength(2);
  });

  it("treats a successful HTTP response without the documented confirmation as uncertain", async () => {
    replies.push({ status: 200, body: { id: "not-a-confirmation" } });
    const { importCorreoShipment } = await client();
    await expect(importCorreoShipment(shipment)).rejects.toMatchObject({
      code: "UNKNOWN",
      ambiguous: true,
    });
    expect(calls).toHaveLength(2);
  });

  it("separates an authorization failure before import from a network failure after dispatch", async () => {
    replies[0] = { status: 401, body: {} };
    const { importCorreoShipment } = await client();
    await expect(importCorreoShipment(shipment)).rejects.toMatchObject({
      code: "REJECTED",
      ambiguous: false,
    });
    expect(calls.map((call) => call.url.split("/").pop())).toEqual(["token"]);
    replies.push({ status: 200, body: { token: "fresh-token" } });
    const original = requestMock.getMockImplementation()!;
    requestMock.mockImplementation((url, options, callback) => {
      if (!String(url).endsWith("/shipping/import"))
        return original(url, options, callback);
      const req = new EventEmitter() as EventEmitter & {
        end: (payload: string) => void;
        destroy: () => void;
      };
      req.destroy = vi.fn();
      req.end = (payload) => {
        calls.push({ url, options, body: JSON.parse(payload) });
        queueMicrotask(() =>
          req.emit("error", new Error("private socket detail")),
        );
      };
      return req;
    });
    await expect(importCorreoShipment(shipment)).rejects.toMatchObject({
      code: "UNKNOWN",
      ambiguous: true,
    });
    expect(
      calls.filter((call) => call.url.endsWith("/shipping/import")),
    ).toHaveLength(1);
  });

  it("can look up a separate shipping reference while accepting only the explicitly expected tracking number", async () => {
    replies.push({
      status: 200,
      body: [
        {
          trackingNumber: "UNRELATED100",
          events: [{ date: "04-11-2026 12:00", event: "INCORRECTO" }],
        },
        {
          trackingNumber: "TRACK100",
          events: [{ date: "04-11-2026 12:00", event: "EN CAMINO" }],
        },
      ],
    });
    const { getCorreoTracking } = await client();
    const result = await getCorreoTracking("EXTERNAL100", {
      expectedTrackingNumber: "TRACK100",
    });
    expect(result.status).toBe("EN CAMINO");
    expect(calls[1].body).toEqual({ shippingId: "EXTERNAL100" });
  });
  it("sends the documented authenticated rates request and keeps unknown services out", async () => {
    replies.push({
      status: 200,
      body: {
        ...rateReply,
        rates: [
          ...rateReply.rates,
          { deliveredType: "S", productType: "CP", price: 1000 },
          { deliveredType: "D", productType: "UNKNOWN", price: 1500 },
          { deliveredType: "D", productType: "CP", price: -1 },
        ],
      },
    });
    const { getCorreoRates } = await client();
    await expect(
      getCorreoRates({ ...input, postalCodeOrigin: "B1842ZAB" }),
    ).resolves.toEqual({
      validTo: rateReply.validTo,
      rates: [
        {
          method: "standard",
          cost: 8750.5,
          label: "Paq.ar Clásico",
          estimatedDelivery: null,
          productType: "CP",
        },
      ],
    });
    expect(calls[0].url).toBe(
      "https://apitest.correoargentino.com.ar/micorreo/v1/token",
    );
    expect(calls[0].options.headers.Authorization).toBe(
      `Basic ${Buffer.from("integration-user:integration-secret").toString("base64")}`,
    );
    expect(calls[1]).toMatchObject({
      url: "https://apitest.correoargentino.com.ar/micorreo/v1/rates",
      options: {
        method: "POST",
        headers: { Authorization: "Bearer test.jwt.token" },
      },
      body: {
        customerId: "0000550137",
        postalCodeOrigin: "B1842ZAB",
        postalCodeDestination: "1704",
        deliveredType: "D",
        dimensions: input.package,
      },
    });
  });

  it("uses a JSON body for documented GET tracking and returns only the requested shipment", async () => {
    replies.push({
      status: 200,
      body: [
        {
          trackingNumber: "OTHER123",
          events: [
            { date: "01-11-2026 12:00", event: "OTHER", branch: "Elsewhere" },
          ],
        },
        {
          trackingNumber: "000500076393019A3G0C701",
          events: [
            {
              date: "03-11-2026 12:00",
              event: "EN DISTRIBUCIÓN",
              branch: "CÓRDOBA",
            },
            { event: "Invalid event without date" },
          ],
        },
      ],
    });
    const { getCorreoTracking } = await client();
    await expect(getCorreoTracking("000500076393019a3g0c701")).resolves.toEqual(
      {
        status: "EN DISTRIBUCIÓN",
        events: [
          {
            date: "03-11-2026 12:00",
            description: "EN DISTRIBUCIÓN",
            location: "CÓRDOBA",
          },
        ],
      },
    );
    expect(calls[1]).toMatchObject({
      url: "https://apitest.correoargentino.com.ar/micorreo/v1/shipping/tracking",
      options: {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      },
      body: { shippingId: "000500076393019A3G0C701" },
    });
    expect(calls[1].options.headers["Content-Length"]).toBe(
      Buffer.byteLength(JSON.stringify(calls[1].body)),
    );
  });

  it("reuses a token and refreshes it once after a 401", async () => {
    replies.push(
      { status: 200, body: rateReply },
      { status: 401, body: {} },
      { status: 200, body: { token: "fresh.jwt.token" } },
      { status: 200, body: rateReply },
    );
    const { getCorreoRates } = await client();
    await getCorreoRates(input);
    await getCorreoRates(input);
    expect(calls.map((call) => call.url.split("/").pop())).toEqual([
      "token",
      "rates",
      "rates",
      "token",
      "rates",
    ]);
    expect(calls[4].options.headers.Authorization).toBe(
      "Bearer fresh.jwt.token",
    );
  });

  it("derives the current status from the newest carrier date while preserving unknown dates", async () => {
    replies.push({
      status: 200,
      body: [
        {
          trackingNumber: "TRACK123",
          events: [
            { date: "02-11-2026 12:00", event: "EN CAMINO", branch: "ORIGEN" },
            { date: "fecha pendiente", event: "SIN FECHA 1" },
            { date: "03-11-2026 12:00", event: "EN DISTRIBUCIÓN" },
            {
              date: "03-11-2026 12:00:30",
              event: "ENTREGADO",
              branch: "DESTINO",
            },
            { date: "31-02-2026 12:00", event: "SIN FECHA 2" },
          ],
        },
      ],
    });
    const { getCorreoTracking } = await client();
    const tracking = await getCorreoTracking("TRACK123");
    expect(tracking.status).toBe("ENTREGADO");
    expect(tracking.events.map((event) => event.description)).toEqual([
      "ENTREGADO",
      "EN DISTRIBUCIÓN",
      "EN CAMINO",
      "SIN FECHA 1",
      "SIN FECHA 2",
    ]);
    expect(tracking.events[3].date).toBe("fecha pendiente");
    expect(tracking.events[4].date).toBe("31-02-2026 12:00");
  });

  it("rejects incomplete configuration and invalid dimensions before any request", async () => {
    const { getCorreoRates, getCorreoConfigurationStatus } = await client();
    await expect(
      getCorreoRates({
        ...input,
        package: { ...input.package, weight: 25_001 },
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(
      getCorreoRates({ ...input, postalCodeDestination: "https://internal/" }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(requestMock).not.toHaveBeenCalled();
    vi.stubEnv("CORREO_ARGENTINO_ENVIRONMENT", "https://attacker.example");
    expect(getCorreoConfigurationStatus()).toMatchObject({
      ratesConfigured: false,
      trackingConfigured: false,
    });
    await expect(getCorreoRates(input)).rejects.toMatchObject({
      code: "NOT_CONFIGURED",
    });
  });

  it("does not follow redirects or expose upstream error bodies", async () => {
    replies.push({
      status: 302,
      body: { message: "private upstream details" },
    });
    const { getCorreoRates } = await client();
    await expect(getCorreoRates(input)).rejects.toMatchObject({
      code: "UNAVAILABLE",
      message: "Correo Argentino no está disponible. Intentá nuevamente.",
    });
    expect(calls).toHaveLength(2);
  });

  it("rejects an unsupported service instead of relabeling it", async () => {
    replies.push({
      status: 200,
      body: { rates: [{ deliveredType: "D", productType: "EX", price: 1000 }] },
    });
    const { getCorreoRates } = await client();
    await expect(getCorreoRates(input)).rejects.toMatchObject({
      code: "NO_RATES",
    });
  });

  it("reports no tracking data without substituting another shipment", async () => {
    replies.push({
      status: 200,
      body: [{ trackingNumber: "OTHER123", events: [] }],
    });
    const { getCorreoTracking } = await client();
    await expect(getCorreoTracking("TRACK123")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("bounds the total request time even when the upstream never completes", async () => {
    vi.useFakeTimers();
    const destroy = vi.fn();
    requestMock.mockImplementation(() => {
      const req = new EventEmitter() as EventEmitter & {
        end: () => void;
        destroy: () => void;
      };
      req.end = vi.fn();
      req.destroy = destroy;
      return req;
    });
    const { getCorreoRates } = await client();
    const pending = expect(getCorreoRates(input)).rejects.toMatchObject({
      code: "UNAVAILABLE",
    });
    await vi.advanceTimersByTimeAsync(8_000);
    await pending;
    expect(destroy).toHaveBeenCalledOnce();
  });
});
