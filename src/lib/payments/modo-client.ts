import { isDeepStrictEqual } from "node:util";
import {
  createRemoteJWKSet,
  errors as joseErrors,
  flattenedVerify,
  type FlattenedJWSInput,
} from "jose";

const environments = {
  preprod: {
    api: "https://merchants.preprod.playdigital.com.ar",
    checkout: "https://site.preprod.modo.com.ar/checkout",
  },
  production: {
    api: "https://merchants.playdigital.com.ar",
    checkout: "https://site.modo.com.ar/checkout",
  },
};

type ModoEnvironment = keyof typeof environments;

export function isModoEnvironment(value: string): value is ModoEnvironment {
  return value === "preprod" || value === "production";
}

export function getModoConfig() {
  const environment = process.env.MODO_ENVIRONMENT ?? "";
  const username = process.env.MODO_USERNAME?.trim();
  const password = process.env.MODO_PASSWORD;
  const processorCode = process.env.MODO_PROCESSOR_CODE?.trim();
  const conditionCode = process.env.MODO_CC_CODE?.trim() || "1CSI";
  const publicUrl = process.env.PUBLIC_BASE_URL || process.env.NEXTAUTH_URL;
  if (
    !isModoEnvironment(environment) ||
    !username ||
    !password ||
    !processorCode ||
    !publicUrl
  )
    return null;

  try {
    const base = new URL(publicUrl);
    if (base.protocol !== "https:" || base.username || base.password)
      return null;
    return {
      environment,
      username,
      password,
      processorCode,
      conditionCode,
      origin: base.origin,
    };
  } catch {
    return null;
  }
}

export type ModoConfig = NonNullable<ReturnType<typeof getModoConfig>>;

export function getEnabledModoConfig() {
  return process.env.MODO_ENABLED === "true" ? getModoConfig() : null;
}

export class ModoApiError extends Error {
  constructor(readonly status: number) {
    super(`MODO devolvió HTTP ${status}.`);
  }
}

async function request(
  config: ModoConfig,
  path: string,
  body?: object,
  token?: string,
) {
  return fetch(`${environments[config.environment].api}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      "User-Agent": "Moksha",
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
}

type Token = { value: string; expiresAt: number };
let tokenCache:
  | {
      environment: ModoEnvironment;
      username: string;
      password: string;
      promise: Promise<Token>;
    }
  | undefined;

async function getToken(config: ModoConfig): Promise<Token> {
  const cached = tokenCache;
  if (
    cached?.environment === config.environment &&
    cached.username === config.username &&
    cached.password === config.password
  ) {
    const token = await cached.promise;
    if (token.expiresAt > Date.now() + 60_000) return token;
    if (tokenCache !== cached) return getToken(config);
  }
  const promise = (async () => {
    const response = await request(config, "/v2/stores/companies/token", {
      username: config.username,
      password: config.password,
    });
    if (!response.ok) throw new ModoApiError(response.status);
    const token = await response.json();
    if (
      typeof token.access_token !== "string" ||
      !token.access_token ||
      !Number.isFinite(token.expires_in) ||
      token.expires_in <= 0
    )
      throw new Error("Respuesta de autenticación de MODO inválida.");
    return {
      value: token.access_token as string,
      expiresAt: Date.now() + token.expires_in * 1000,
    };
  })();
  tokenCache = {
    environment: config.environment,
    username: config.username,
    password: config.password,
    promise,
  };
  try {
    return await promise;
  } catch (error) {
    if (tokenCache?.promise === promise) tokenCache = undefined;
    throw error;
  }
}

async function authenticatedRequest(
  config: ModoConfig,
  path: string,
  body?: object,
) {
  const token = await getToken(config);
  const response = await request(config, path, body, token.value);
  if (response.status !== 401) return response;
  const cached = tokenCache;
  if (
    cached &&
    (await cached.promise.catch(() => null)) === token &&
    tokenCache === cached
  ) {
    tokenCache = undefined;
  }
  return request(config, path, body, (await getToken(config)).value);
}

const requestIdPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export async function createModoPaymentRequest(
  config: ModoConfig,
  input: { description: string; amount: number; reference: string },
) {
  const webhook = new URL(
    `/api/payments/modo/${config.environment}`,
    config.origin,
  );
  const response = await authenticatedRequest(config, "/v2/payment-requests/", {
    description: input.description,
    amount: input.amount,
    currency: "ARS",
    external_intention_id: input.reference,
    processor_code: config.processorCode,
    cc_code: config.conditionCode,
    webhook_notification: webhook.href,
  });
  if (!response.ok) throw new ModoApiError(response.status);
  const data = await response.json();
  const expiresAt = new Date(data.expiration_date);
  if (
    typeof data.id !== "string" ||
    !requestIdPattern.test(data.id) ||
    typeof data.qr !== "string" ||
    !data.qr ||
    !Number.isFinite(expiresAt.getTime())
  )
    throw new Error(
      "MODO no devolvió un QR y una fecha de vencimiento válidos.",
    );
  return { id: data.id as string, expiresAt };
}

export function modoCheckoutUrl(
  config: ModoConfig,
  orderId: string,
  paymentRequestId: string,
) {
  const checkout = new URL(environments[config.environment].checkout);
  const back = new URL("/checkout/success", config.origin);
  back.searchParams.set("orderId", orderId);
  back.searchParams.set("modo", "incompleto");
  checkout.searchParams.set("id", paymentRequestId);
  checkout.searchParams.set("callback", back.href);
  back.searchParams.set("modo", "retorno");
  checkout.searchParams.set("callbackSuccess", back.href);
  return checkout.href;
}

export async function getModoPaymentData(
  config: ModoConfig,
  id: string,
): Promise<{
  id: string;
  status: string;
  transaction_data?:
    | (ModoPaymentDetails & { status?: string; payment_request_id?: string })
    | null;
}> {
  const response = await authenticatedRequest(
    config,
    `/v2/payment-requests/${encodeURIComponent(id)}/data`,
  );
  if (!response.ok) throw new ModoApiError(response.status);
  const data = await response.json();
  if (data?.id !== id || typeof data.status !== "string") {
    throw new Error("MODO devolvió datos para otra solicitud de pago.");
  }
  return data;
}

export type ModoPaymentDetails = {
  amount?: unknown;
  gateway_transaction_id?: unknown;
  payment_method?: unknown;
  installments?: {
    real_quantity?: unknown;
    realQuantity?: unknown;
    quantity?: unknown;
    cft?: unknown;
  } | null;
};

export type ModoNotification = ModoPaymentDetails & {
  id: string;
  external_intention_id: string;
  status: string;
};

const keys = {
  preprod: createRemoteJWKSet(
    new URL(
      "/v2/payment-requests/.well-known/jwks.json",
      environments.preprod.api,
    ),
  ),
  production: createRemoteJWKSet(
    new URL(
      "/v2/payment-requests/.well-known/jwks.json",
      environments.production.api,
    ),
  ),
};

export async function verifyModoNotification(
  environment: ModoEnvironment,
  data: unknown,
) {
  if (!data || typeof data !== "object" || !("signature" in data)) return null;
  const { signature, ...body } = data as {
    signature?: FlattenedJWSInput;
  } & Record<string, unknown>;
  if (!signature || typeof signature !== "object" || Array.isArray(signature))
    return null;

  try {
    const { payload } = await flattenedVerify(signature, keys[environment], {
      algorithms: ["RS256", "RS384", "RS512", "PS256", "PS384", "PS512"],
    });
    if (!isDeepStrictEqual(JSON.parse(new TextDecoder().decode(payload)), body))
      return null;
  } catch (error) {
    if (
      error instanceof SyntaxError ||
      error instanceof joseErrors.JWSInvalid ||
      error instanceof joseErrors.JOSEAlgNotAllowed ||
      error instanceof joseErrors.JWSSignatureVerificationFailed
    )
      return null;
    throw error;
  }

  return typeof body.id === "string" &&
    requestIdPattern.test(body.id) &&
    typeof body.external_intention_id === "string" &&
    requestIdPattern.test(body.external_intention_id) &&
    typeof body.status === "string"
    ? (body as ModoNotification)
    : null;
}
