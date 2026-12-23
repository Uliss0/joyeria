import type {
  PaywayEnvironment,
  PaywayPublicCheckoutConfig,
} from "./payway-cards";

const DEFAULT_API_BASES: Record<PaywayEnvironment, string> = {
  sandbox: "https://developers.decidir.com/api/v2",
  production: "https://live.decidir.com/api/v2",
};

const ALLOWED_PAYWAY_HOSTS = new Set([
  "developers.decidir.com",
  "live.decidir.com",
  "developers-ventasonline.payway.com.ar",
  "ventasonline.payway.com.ar",
  "api-sandbox.payway.com.ar",
  "api.payway.com.ar",
]);

export function isPaywayEnvironment(value: string): value is PaywayEnvironment {
  return value === "sandbox" || value === "production";
}

function resolvePaywayApiBase(environment: PaywayEnvironment): string | null {
  const override = process.env.PAYWAY_API_URL?.trim();
  if (!override) return DEFAULT_API_BASES[environment];
  try {
    const parsed = new URL(override);
    if (
      parsed.protocol !== "https:" ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash ||
      !ALLOWED_PAYWAY_HOSTS.has(parsed.hostname)
    ) {
      return null;
    }
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

export function parsePaywayInstallments(raw: string | undefined): number[] {
  if (!raw?.trim()) return [1, 3];
  const parsed = raw
    .split(",")
    .map((part) => Number(part.trim()))
    .filter((n) => Number.isSafeInteger(n) && n >= 1 && n <= 24);
  const unique = Array.from(new Set([1, ...parsed])).sort((a, b) => a - b);
  return unique.length > 0 ? unique : [1, 3];
}

export interface PaywayConfig {
  environment: PaywayEnvironment;
  apiBase: string;
  publicApiKey: string;
  privateApiKey: string;
  installments: number[];
}

export function getPaywayConfig(): PaywayConfig | null {
  const environment = process.env.PAYWAY_ENVIRONMENT?.trim() ?? "";
  const publicApiKey = process.env.PAYWAY_PUBLIC_API_KEY?.trim() ?? "";
  const privateApiKey = process.env.PAYWAY_PRIVATE_API_KEY?.trim() ?? "";
  if (!isPaywayEnvironment(environment) || !publicApiKey || !privateApiKey) {
    return null;
  }
  const apiBase = resolvePaywayApiBase(environment);
  if (!apiBase) return null;
  return {
    environment,
    apiBase,
    publicApiKey,
    privateApiKey,
    installments: parsePaywayInstallments(process.env.PAYWAY_INSTALLMENTS),
  };
}

export function getEnabledPaywayConfig(): PaywayConfig | null {
  return process.env.PAYWAY_ENABLED === "true" ? getPaywayConfig() : null;
}

/** Safe subset for the browser checkout. Never includes privateApiKey. */
export function getPaywayPublicCheckoutConfig(): PaywayPublicCheckoutConfig | null {
  const config = getEnabledPaywayConfig();
  if (!config) return null;
  return {
    environment: config.environment,
    apiBase: config.apiBase,
    publicApiKey: config.publicApiKey,
    installments: config.installments,
  };
}

export interface PaywayPaymentRequest {
  siteTransactionId: string;
  token: string;
  paymentMethodId: number;
  bin: string;
  amountCents: number;
  installments: number;
  description: string;
}

export type PaywayChargeResult =
  | {
      outcome: "approved";
      paywayPaymentId: string;
      siteTransactionId: string;
      amountCents: number;
      installments: number | null;
      ticket: string | null;
      authorizationCode: string | null;
    }
  | {
      outcome: "rejected";
      paywayPaymentId: string | null;
      reason: string;
      httpStatus: number;
    }
  | {
      outcome: "review";
      paywayPaymentId: string | null;
      reason: string;
      httpStatus: number | null;
    };

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function cleanString(value: unknown, maxLength: number): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    const str = String(value);
    return str.length <= maxLength ? str : null;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= maxLength ? trimmed : null;
}

function mapRejectionReason(payload: Record<string, unknown> | null): string {
  const details = record(payload?.status_details);
  const error = record(details?.error);
  const reason = record(error?.reason);
  const description =
    cleanString(reason?.description, 160) ||
    cleanString(details?.reply_message, 160) ||
    cleanString(payload?.message, 160);
  if (description) {
    return `El pago fue rechazado por la tarjeta (${description}).`;
  }
  return "El pago con tarjeta fue rechazado. Probá con otro medio de pago o consultá con tu banco.";
}

function interpretPaywayPaymentPayload(
  raw: unknown,
  httpStatus: number,
  expectedSiteTransactionId: string,
): PaywayChargeResult {
  const payload = record(raw);
  const status =
    typeof payload?.status === "string" ? payload.status.toLowerCase() : null;
  const paywayPaymentId = cleanString(payload?.id, 64);
  const details = record(payload?.status_details);

  if (status === "approved") {
    const amountCents =
      typeof payload?.amount === "number" && Number.isSafeInteger(payload.amount)
        ? payload.amount
        : null;
    const siteTransactionId =
      cleanString(payload?.site_transaction_id, 40) ?? expectedSiteTransactionId;
    const installments =
      typeof payload?.installments === "number" &&
      Number.isSafeInteger(payload.installments) &&
      payload.installments > 0
        ? payload.installments
        : null;

    if (!paywayPaymentId || amountCents === null) {
      return {
        outcome: "review",
        paywayPaymentId,
        reason: "Payway aprobó la operación pero faltaron datos para conciliarla.",
        httpStatus,
      };
    }

    return {
      outcome: "approved",
      paywayPaymentId,
      siteTransactionId,
      amountCents,
      installments,
      ticket: cleanString(details?.ticket, 64),
      authorizationCode: cleanString(details?.card_authorization_code, 64),
    };
  }

  if (status === "rejected" || status === "annulled") {
    return {
      outcome: "rejected",
      paywayPaymentId,
      reason: mapRejectionReason(payload),
      httpStatus,
    };
  }

  if (
    httpStatus >= 400 &&
    httpStatus < 500 &&
    httpStatus !== 408 &&
    httpStatus !== 409 &&
    httpStatus !== 429 &&
    status !== "pre_approved" &&
    status !== "review"
  ) {
    return {
      outcome: "rejected",
      paywayPaymentId,
      reason: mapRejectionReason(payload),
      httpStatus,
    };
  }

  return {
    outcome: "review",
    paywayPaymentId,
    reason:
      "No pudimos confirmar la respuesta de Payway en este momento. Verificaremos el estado del pago automáticamente.",
    httpStatus,
  };
}

export async function createPaywayPayment(
  config: PaywayConfig,
  input: PaywayPaymentRequest,
): Promise<PaywayChargeResult> {
  try {
    const response = await fetch(`${config.apiBase}/payments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        apikey: config.privateApiKey,
        "User-Agent": "Moksha",
      },
      body: JSON.stringify({
        site_transaction_id: input.siteTransactionId,
        token: input.token,
        payment_method_id: input.paymentMethodId,
        bin: input.bin,
        amount: input.amountCents,
        currency: "ARS",
        installments: input.installments,
        description: input.description,
        payment_type: "single",
        sub_payments: [],
      }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });

    const payload = await response.json().catch(() => null);
    return interpretPaywayPaymentPayload(
      payload,
      response.status,
      input.siteTransactionId,
    );
  } catch {
    return {
      outcome: "review",
      paywayPaymentId: null,
      reason:
        "La conexión con Payway se interrumpió antes de recibir confirmación. Revisaremos tu pago antes de volver a cobrar.",
      httpStatus: null,
    };
  }
}

export async function lookupPaywayPaymentBySiteTransactionId(
  config: PaywayConfig,
  siteTransactionId: string,
): Promise<PaywayChargeResult | null> {
  const response = await fetch(
    `${config.apiBase}/payments?siteOperationId=${encodeURIComponent(siteTransactionId)}`,
    {
      method: "GET",
      headers: {
        Accept: "application/json",
        apikey: config.privateApiKey,
        "User-Agent": "Moksha",
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) return null;
  const payload = await response.json().catch(() => null);
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(record(payload)?.results)
      ? (record(payload)!.results as unknown[])
      : [];
  const matching = list
    .map((entry) => record(entry))
    .filter(
      (entry): entry is Record<string, unknown> =>
        Boolean(entry) &&
        cleanString(entry?.site_transaction_id, 40) === siteTransactionId,
    );
  if (matching.length === 0) return null;
  const approved = matching.find(
    (entry) =>
      typeof entry.status === "string" &&
      entry.status.toLowerCase() === "approved",
  );
  const chosen = approved ?? matching[matching.length - 1];
  return interpretPaywayPaymentPayload(chosen, response.status, siteTransactionId);
}
