import { request as httpsRequest } from "node:https";

/**
 * Server-only MiCorreo client. Official contract:
 * https://www.correoargentino.com.ar/MiCorreo/public/img/pag/apiMiCorreo.pdf
 * /token and /rates: pp. 1, 8–11; /shipping/tracking: p. 17 of the
 * 2025-01-14 edition (GET with a JSON body; its curl example has a typo).
 * Do not substitute PAQ.AR API credentials: agreement/API-Key belong to a
 * different API. Imports create an unpaid order in MiCorreo; this client does
 * not pay postage, download labels, or contract coverage.
 */
const BASE_URLS = {
  test: "https://apitest.correoargentino.com.ar/micorreo/v1",
  production: "https://api.correoargentino.com.ar/micorreo/v1",
} as const;
const TIMEOUT_MS = 8_000;
const MAX_RESPONSE_BYTES = 512_000;

export type CorreoPackage = {
  /** Total packed weight, in grams. */
  weight: number;
  /** Packed dimensions, in centimetres. */
  height: number;
  width: number;
  length: number;
};

export type CorreoRate = {
  method: "standard" | "express";
  cost: number;
  label: string;
  estimatedDelivery: string | null;
  productType: string;
};

export type CorreoTracking = {
  events: Array<{
    /** Original carrier date string; MiCorreo uses DD-MM-YYYY HH:mm. */
    date: string;
    description: string;
    location: string | null;
  }>;
  status: string | null;
};

export type CorreoImportContext = {
  customerId: string;
  environment: "test" | "production";
};

export type CorreoImportAddress = {
  streetName: string;
  streetNumber: string;
  floor?: string;
  apartment?: string;
  city: string;
  provinceCode: string;
  postalCode: string;
};

export type CorreoImportSender = {
  name?: string | null;
  phone?: string | null;
  cellPhone?: string | null;
  email?: string | null;
  originAddress?: { [K in keyof CorreoImportAddress]?: string | null } | null;
};

export type CorreoShipmentImport = {
  extOrderId: string;
  orderNumber: string;
  recipient: {
    name: string;
    email: string;
    phone?: string;
    cellPhone?: string;
  };
  address: CorreoImportAddress;
  package: CorreoPackage;
  declaredValue: number;
  productType?: "CP";
  sender?: CorreoImportSender | null;
  /** Frozen account identity; a changed credential must not move an old order. */
  expectedContext?: CorreoImportContext;
};

export class CorreoShipmentImportError extends Error {
  constructor(
    public readonly code:
      | "NOT_CONFIGURED"
      | "INVALID_INPUT"
      | "ACCOUNT_CHANGED"
      | "REJECTED"
      | "DUPLICATE"
      | "UNKNOWN",
    public readonly status: number | null = null,
    public readonly ambiguous = code === "UNKNOWN" || code === "DUPLICATE",
  ) {
    const messages = {
      NOT_CONFIGURED: "Falta configurar la cuenta de integración MiCorreo.",
      INVALID_INPUT:
        "Revisá los datos del destinatario, domicilio y paquete antes de importar.",
      ACCOUNT_CHANGED:
        "La importación corresponde a otra cuenta o ambiente de MiCorreo. Revisá su configuración.",
      REJECTED:
        "MiCorreo rechazó la solicitud. Revisá la configuración y los datos antes de reintentar.",
      DUPLICATE:
        "MiCorreo informó que la referencia ya existe. Revisá el portal antes de volver a crear el envío.",
      UNKNOWN:
        "No pudimos confirmar si MiCorreo recibió el envío. Revisá el portal antes de reintentar para evitar duplicados.",
    };
    super(messages[code]);
    this.name = "CorreoShipmentImportError";
  }
}

type CorreoConfig = {
  environment: keyof typeof BASE_URLS;
  username: string;
  password: string;
  customerId: string | null;
  originPostalCode: string | null;
};

export class CorreoArgentinoError extends Error {
  constructor(
    public readonly code:
      | "NOT_CONFIGURED"
      | "INVALID_INPUT"
      | "UNAVAILABLE"
      | "INVALID_RESPONSE"
      | "NO_RATES"
      | "NOT_FOUND",
  ) {
    const messages = {
      NOT_CONFIGURED: "Correo Argentino todavía no está configurado.",
      INVALID_INPUT:
        "Revisá el código postal, el peso y las medidas del paquete.",
      UNAVAILABLE: "Correo Argentino no está disponible. Intentá nuevamente.",
      INVALID_RESPONSE: "Correo Argentino devolvió una respuesta inválida.",
      NO_RATES: "Correo Argentino no ofrece una tarifa para este envío.",
      NOT_FOUND: "Todavía no hay movimientos disponibles para este envío.",
    };
    super(messages[code]);
    this.name = "CorreoArgentinoError";
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function string(value: unknown, maxLength = 256): string | null {
  return typeof value === "string" && value.trim() && value.length <= maxLength
    ? value.trim()
    : null;
}

function postalCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(/\s/g, "").toUpperCase();
  return /^(?:\d{4}|[A-Z]\d{4}[A-Z]{3})$/.test(normalized) ? normalized : null;
}

function config(): CorreoConfig | null {
  if (process.env.CORREO_ARGENTINO_ENABLED !== "true") return null;
  const environment = process.env.CORREO_ARGENTINO_ENVIRONMENT || "test";
  if (environment !== "test" && environment !== "production") return null;
  const username = string(process.env.CORREO_ARGENTINO_USERNAME);
  const password = process.env.CORREO_ARGENTINO_PASSWORD;
  if (
    !username ||
    username.includes(":") ||
    !password?.trim() ||
    password.length > 4096
  )
    return null;
  const customerId = string(process.env.CORREO_ARGENTINO_CUSTOMER_ID);
  return {
    environment,
    username,
    password,
    customerId: customerId && /^\d{1,32}$/.test(customerId) ? customerId : null,
    originPostalCode: postalCode(
      process.env.CORREO_ARGENTINO_ORIGIN_POSTAL_CODE,
    ),
  };
}

/** Safe for admin diagnostics: contains no credentials or account identifiers. */
export function getCorreoConfigurationStatus() {
  const current = config();
  return {
    enabled: process.env.CORREO_ARGENTINO_ENABLED === "true",
    ratesConfigured: Boolean(current?.customerId),
    importsConfigured:
      Boolean(current?.customerId) &&
      process.env.CORREO_ARGENTINO_IMPORT_ENABLED === "true",
    trackingConfigured: Boolean(current),
    originConfigured: Boolean(current?.originPostalCode),
    environment: current?.environment ?? null,
  };
}

/** Server-side account identity for immutable import jobs. Never includes secrets. */
export function getCorreoImportContext(): CorreoImportContext | null {
  if (process.env.CORREO_ARGENTINO_IMPORT_ENABLED !== "true") return null;
  const current = config();
  return current?.customerId
    ? { customerId: current.customerId, environment: current.environment }
    : null;
}

export function getCorreoImportConfigurationStatus() {
  const current = getCorreoImportContext();
  return {
    configured: Boolean(current),
    environment: current?.environment ?? null,
  };
}

type HttpResult = { status: number; body: unknown };

/** Node HTTPS is required: the documented tracking GET has a body. */
function requestJson(
  current: CorreoConfig,
  path: "/token" | "/rates" | "/shipping/tracking" | "/shipping/import",
  authorization: string,
  body?: unknown,
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fail = (code: "INVALID_RESPONSE" | "UNAVAILABLE") => {
      clearTimeout(timer);
      reject(new CorreoArgentinoError(code));
    };
    const req = httpsRequest(
      `${BASE_URLS[current.environment]}${path}`,
      {
        method: path === "/shipping/tracking" ? "GET" : "POST",
        headers: {
          Authorization: authorization,
          Accept: "application/json",
          ...(payload === undefined
            ? {}
            : {
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(payload),
              }),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_RESPONSE_BYTES) {
            req.destroy();
            fail("INVALID_RESPONSE");
          } else {
            chunks.push(chunk);
          }
        });
        res.on("error", () => fail("UNAVAILABLE"));
        res.on("end", () => {
          clearTimeout(timer);
          const status = res.statusCode ?? 0;
          if ((status < 200 || status >= 300) && path !== "/shipping/import") {
            resolve({ status, body: null });
            return;
          }
          try {
            resolve({
              status,
              body: JSON.parse(Buffer.concat(chunks).toString("utf8")),
            });
          } catch {
            if (status >= 400 && path === "/shipping/import")
              resolve({ status, body: null });
            else fail("INVALID_RESPONSE");
          }
        });
      },
    );
    // Hosts are selected from BASE_URLS and redirects are deliberately not followed.
    timer = setTimeout(() => {
      req.destroy();
      fail("UNAVAILABLE");
    }, TIMEOUT_MS);
    req.on("error", () => fail("UNAVAILABLE"));
    req.end(payload);
  });
}

let cachedToken: { key: string; value: string; expiresAt: number } | undefined;
let pendingToken: { key: string; promise: Promise<string> } | undefined;

async function token(current: CorreoConfig): Promise<string> {
  const basic = Buffer.from(`${current.username}:${current.password}`).toString(
    "base64",
  );
  const key = `${current.environment}:${basic}`;
  if (cachedToken?.key === key && cachedToken.expiresAt > Date.now()) {
    return cachedToken.value;
  }
  if (pendingToken?.key === key) return pendingToken.promise;
  const promise = (async () => {
    const result = await requestJson(current, "/token", `Basic ${basic}`);
    const value = string(record(result.body)?.token, 16_384);
    if (result.status !== 200 || !value) {
      throw new CorreoArgentinoError("UNAVAILABLE");
    }
    // A short cache avoids ambiguous timezone formatting in the expires field.
    cachedToken = { key, value, expiresAt: Date.now() + 5 * 60_000 };
    return value;
  })();
  pendingToken = { key, promise };
  try {
    return await promise;
  } finally {
    if (pendingToken?.promise === promise) pendingToken = undefined;
  }
}

async function authorizedRequest(
  current: CorreoConfig,
  path: "/rates" | "/shipping/tracking",
  body: unknown,
): Promise<unknown> {
  let result = await requestJson(
    current,
    path,
    `Bearer ${await token(current)}`,
    body,
  );
  if (result.status === 401) {
    cachedToken = undefined;
    result = await requestJson(
      current,
      path,
      `Bearer ${await token(current)}`,
      body,
    );
  }
  if (result.status === 404 && path === "/shipping/tracking") {
    throw new CorreoArgentinoError("NOT_FOUND");
  }
  if (result.status < 200 || result.status >= 300) {
    throw new CorreoArgentinoError("UNAVAILABLE");
  }
  return result.body;
}

export async function getCorreoRates(input: {
  postalCodeDestination: string;
  postalCodeOrigin?: string;
  package: CorreoPackage;
}): Promise<{ validTo: string | null; rates: CorreoRate[] }> {
  const current = config();
  if (!current?.customerId) throw new CorreoArgentinoError("NOT_CONFIGURED");
  const origin = postalCode(input.postalCodeOrigin ?? current.originPostalCode);
  const destination = postalCode(input.postalCodeDestination);
  const dimensions = input.package;
  if (
    !origin ||
    !destination ||
    !dimensions ||
    !Number.isInteger(dimensions.weight) ||
    dimensions.weight < 1 ||
    dimensions.weight > 25_000 ||
    ![dimensions.height, dimensions.width, dimensions.length].every(
      (value) => Number.isInteger(value) && value >= 1 && value <= 150,
    )
  ) {
    throw new CorreoArgentinoError("INVALID_INPUT");
  }
  const result = record(
    await authorizedRequest(current, "/rates", {
      customerId: current.customerId,
      postalCodeOrigin: origin,
      postalCodeDestination: destination,
      deliveredType: "D",
      dimensions,
    }),
  );
  if (!result || !Array.isArray(result.rates)) {
    throw new CorreoArgentinoError("INVALID_RESPONSE");
  }
  const rates: CorreoRate[] = [];
  for (const value of result.rates) {
    const rate = record(value);
    // CP is documented as Paq.ar Clásico. Never sell an unknown product as express.
    if (!rate || rate.deliveredType !== "D" || rate.productType !== "CP")
      continue;
    const price = rate.price;
    if (
      typeof price !== "number" ||
      !Number.isFinite(price) ||
      price <= 0 ||
      price > 100_000_000
    )
      continue;
    rates.push({
      method: "standard",
      cost: Math.round(price * 100) / 100,
      label: string(rate.productName) ?? "Correo Argentino · Paq.ar Clásico",
      estimatedDelivery: null,
      productType: "CP",
    });
  }
  if (!rates.length) throw new CorreoArgentinoError("NO_RATES");
  return { validTo: string(result.validTo), rates };
}

function trackingEventTime(value: string): number | null {
  const match =
    /^(\d{2})-(\d{2})-(\d{4})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (!match) return null;
  const [day, month, year, hour, minute] = match.slice(1, 6).map(Number);
  const second = Number(match[6] ?? 0);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, 0);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute ||
    date.getUTCSeconds() !== second
  )
    return null;
  // UTC is only a common ordering basis; the original carrier date is preserved.
  return date.getTime();
}

/** Only imported MiCorreo shipments are covered by the documented endpoint. */
export async function getCorreoTracking(
  shippingId: string,
  options?: { expectedTrackingNumber?: string },
): Promise<CorreoTracking> {
  const current = config();
  if (!current) throw new CorreoArgentinoError("NOT_CONFIGURED");
  const normalized = shippingId.trim().toUpperCase();
  if (!/^[A-Z0-9]{6,64}$/.test(normalized)) {
    throw new CorreoArgentinoError("INVALID_INPUT");
  }
  const expectedTracking =
    options?.expectedTrackingNumber?.trim().toUpperCase() ?? normalized;
  if (!/^[A-Z0-9]{6,64}$/.test(expectedTracking))
    throw new CorreoArgentinoError("INVALID_INPUT");
  const result = await authorizedRequest(current, "/shipping/tracking", {
    shippingId: normalized,
  });
  if (!Array.isArray(result))
    throw new CorreoArgentinoError("INVALID_RESPONSE");
  const events: CorreoTracking["events"] = [];
  for (const value of result) {
    const shipment = record(value);
    if (
      !shipment ||
      shipment.trackingNumber !== expectedTracking ||
      !Array.isArray(shipment.events)
    )
      continue;
    for (const item of shipment.events) {
      const event = record(item);
      const date = string(event?.date, 64);
      const description = string(event?.event);
      if (!date || !description) continue;
      events.push({ date, description, location: string(event?.branch) });
    }
  }
  if (!events.length) throw new CorreoArgentinoError("NOT_FOUND");
  const ordered = events
    .map((event, index) => ({
      event,
      index,
      time: trackingEventTime(event.date),
    }))
    .sort((a, b) => {
      if (a.time === null && b.time === null) return a.index - b.index;
      if (a.time === null) return 1;
      if (b.time === null) return -1;
      return b.time - a.time || a.index - b.index;
    })
    .map(({ event }) => event);
  return { events: ordered, status: ordered[0].description };
}

function importText(
  value: unknown,
  maxLength = 191,
  required = false,
): string | null {
  if (value === null || value === undefined || value === "") {
    if (required) throw new CorreoShipmentImportError("INVALID_INPUT");
    return null;
  }
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > maxLength ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw new CorreoShipmentImportError("INVALID_INPUT");
  return value.trim();
}

function importAddress(value: CorreoImportAddress) {
  if (!value || typeof value !== "object")
    throw new CorreoShipmentImportError("INVALID_INPUT");
  const code = importText(value.provinceCode, 1, true)!.toUpperCase();
  const zip = postalCode(value.postalCode);
  if (!"ABCDEFGHJKLMNPQRSTUVWXYZ".includes(code) || !zip)
    throw new CorreoShipmentImportError("INVALID_INPUT");
  return {
    streetName: importText(value.streetName, 191, true)!,
    streetNumber: importText(value.streetNumber, 30, true)!,
    // The official import contract truncates these to 3 characters. Fail before
    // HTTP rather than silently drop part of a recipient's delivery address.
    floor: importText(value.floor, 3) ?? "",
    apartment: importText(value.apartment, 3) ?? "",
    city: importText(value.city, 191, true)!,
    provinceCode: code,
    postalCode: zip,
  };
}

/**
 * POST /shipping/import (official manual, pp. 11–15, 2025 edition).
 * extOrderId is a stable external order reference; no idempotency/replay
 * contract is documented. Send exactly one import request per invocation.
 * Success documents only createdAt, not a tracking number or paid label.
 */
export async function importCorreoShipment(
  input: CorreoShipmentImport,
): Promise<{
  shippingId: string | null;
  trackingNumber: string | null;
  importedAt: string | null;
}> {
  const current = config();
  if (
    process.env.CORREO_ARGENTINO_IMPORT_ENABLED !== "true" ||
    !current?.customerId
  )
    throw new CorreoShipmentImportError("NOT_CONFIGURED");
  if (
    input?.expectedContext &&
    (input.expectedContext.customerId !== current.customerId ||
      input.expectedContext.environment !== current.environment)
  )
    throw new CorreoShipmentImportError("ACCOUNT_CHANGED");
  if (!input || typeof input !== "object")
    throw new CorreoShipmentImportError("INVALID_INPUT");
  const extOrderId = importText(input.extOrderId, 191, true)!;
  const orderNumber = importText(input.orderNumber, 100, true)!;
  const recipient = input.recipient;
  if (!recipient || typeof recipient !== "object")
    throw new CorreoShipmentImportError("INVALID_INPUT");
  const email = importText(recipient.email, 254, true)!;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new CorreoShipmentImportError("INVALID_INPUT");
  const parcel = input.package;
  if (
    !parcel ||
    !Number.isSafeInteger(parcel.weight) ||
    parcel.weight < 1 ||
    parcel.weight > 25_000 ||
    ![parcel.height, parcel.width, parcel.length].every(
      (value) => Number.isSafeInteger(value) && value >= 1 && value <= 150,
    ) ||
    typeof input.declaredValue !== "number" ||
    !Number.isFinite(input.declaredValue) ||
    input.declaredValue <= 0 ||
    input.declaredValue > 999_999_999_999.99 ||
    Math.abs(
      input.declaredValue * 100 - Math.round(input.declaredValue * 100),
    ) > 0.00001 ||
    (input.productType !== undefined && input.productType !== "CP")
  )
    throw new CorreoShipmentImportError("INVALID_INPUT");
  const sender = input.sender;
  if (
    sender !== undefined &&
    sender !== null &&
    (typeof sender !== "object" || Array.isArray(sender))
  )
    throw new CorreoShipmentImportError("INVALID_INPUT");
  const senderEmail = importText(sender?.email, 254);
  if (senderEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail))
    throw new CorreoShipmentImportError("INVALID_INPUT");
  const rawOrigin = sender?.originAddress;
  const origin =
    rawOrigin &&
    Object.values(rawOrigin).some(
      (value) => value !== null && value !== undefined && value !== "",
    )
      ? importAddress(rawOrigin as CorreoImportAddress)
      : {
          streetName: null,
          streetNumber: null,
          floor: null,
          apartment: null,
          city: null,
          provinceCode: null,
          postalCode: null,
        };
  const payload = {
    customerId: current.customerId,
    extOrderId,
    orderNumber,
    // The official example uses null sender fields. MiCorreo must have an
    // actual sender configured on the account; do not invent an origin here.
    sender: {
      name: importText(sender?.name),
      phone: importText(sender?.phone, 30),
      cellPhone: importText(sender?.cellPhone, 30),
      email: senderEmail,
      originAddress: origin,
    },
    recipient: {
      name: importText(recipient.name, 191, true)!,
      email,
      phone: importText(recipient.phone, 30) ?? "",
      cellPhone: importText(recipient.cellPhone, 30) ?? "",
    },
    shipping: {
      deliveryType: "D",
      productType: "CP",
      agency: null,
      address: importAddress(input.address),
      weight: parcel.weight,
      height: parcel.height,
      width: parcel.width,
      length: parcel.length,
      declaredValue: input.declaredValue,
    },
  };
  let bearer: string;
  try {
    bearer = await token(current);
  } catch {
    throw new CorreoShipmentImportError("REJECTED", null, false);
  }
  let result: HttpResult;
  try {
    result = await requestJson(
      current,
      "/shipping/import",
      `Bearer ${bearer}`,
      payload,
    );
  } catch {
    throw new CorreoShipmentImportError("UNKNOWN");
  }
  if (result.status === 401) cachedToken = undefined;
  if (result.status < 200 || result.status >= 300) {
    const message = record(result.body)?.message;
    const duplicate =
      typeof message === "string" &&
      /(?:ya\s+fue\s+importada|ya\s+(?:existe|importad)|already\s+(?:exists|imported))/i.test(
        message,
      );
    if (duplicate)
      throw new CorreoShipmentImportError("DUPLICATE", result.status, true);
    // 402 includes the documented "already imported" business error. If its
    // payload is missing/unknown, a new POST could duplicate an existing order.
    if (result.status === 402)
      throw new CorreoShipmentImportError("UNKNOWN", result.status, true);
    if (
      result.status >= 400 &&
      result.status < 500 &&
      result.status !== 408 &&
      result.status !== 409
    )
      throw new CorreoShipmentImportError("REJECTED", result.status, false);
    throw new CorreoShipmentImportError("UNKNOWN", result.status, true);
  }
  const createdAt = string(record(result.body)?.createdAt, 80);
  if (!createdAt || !Number.isFinite(Date.parse(createdAt)))
    throw new CorreoShipmentImportError("UNKNOWN", result.status, true);
  return { shippingId: null, trackingNumber: null, importedAt: createdAt };
}
