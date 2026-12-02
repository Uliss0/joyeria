import { createHash } from "node:crypto";

export type OrderEmailProvider = "resend" | "brevo";
export type OrderEmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  from: string;
};
export type EmailDeliveryResult = {
  status: "SENT" | "FAILED" | "UNKNOWN" | "REVIEW";
  providerId?: string;
  lastError?: string;
  retryable: boolean;
};

export function selectedOrderEmailProvider(): OrderEmailProvider | null {
  const provider = process.env.ORDER_EMAIL_PROVIDER || "resend";
  return provider === "resend" || provider === "brevo" ? provider : null;
}

export function parseOrderEmailSender(
  value: unknown,
): { email: string; name?: string } | null {
  if (typeof value !== "string" || value.length > 350 || /[\r\n]/.test(value))
    return null;
  const match = /^(?:([^<>]+)\s*<([^<>]+)>|([^<>]+))$/.exec(value.trim());
  const email = (match?.[2] || match?.[3] || "").trim();
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) || email.length > 254)
    return null;
  const name = match?.[1]?.trim();
  return { email, ...(name ? { name } : {}) };
}

export function providerIsConfigured(provider: OrderEmailProvider): boolean {
  return Boolean(
    (provider === "resend"
      ? process.env.RESEND_API_KEY
      : process.env.BREVO_API_KEY
    )?.trim(),
  );
}

// Resend retains keys for 24h. Brevo's current guide says 30min, while its
// original changelog says 15min; 14min stays safely within both contracts.
// https://resend.com/docs/dashboard/emails/idempotency-keys
// https://developers.brevo.com/docs/heterogenous-versions-batch-emails
export function providerRetryWindow(provider: OrderEmailProvider): number {
  return provider === "brevo" ? 14 * 60_000 : 23 * 60 * 60_000;
}

function brevoIdempotencyKey(eventKey: string): string {
  const bytes = createHash("sha256")
    .update(`moksha-order-email:${eventKey}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Exactly one provider per attempt. Never fall back after an ambiguous result. */
export async function sendOrderEmail(
  provider: OrderEmailProvider,
  message: OrderEmailMessage,
  eventKey: string,
  timeoutMs = 10_000,
): Promise<EmailDeliveryResult> {
  const sender = parseOrderEmailSender(message.from);
  if (!sender || !providerIsConfigured(provider))
    return {
      status: "FAILED",
      retryable: false,
      lastError: `Falta configurar el remitente o la credencial de ${provider === "brevo" ? "Brevo" : "Resend"}.`,
    };
  const unknown = (): EmailDeliveryResult => ({
    status: "UNKNOWN",
    retryable: true,
    lastError:
      "No se pudo confirmar si el proveedor aceptó el correo. Se conserva el mismo mensaje para evitar duplicados.",
  });
  try {
    // Official contract: https://developers.brevo.com/reference/send-transac-email
    const response = await fetch(
      provider === "brevo"
        ? "https://api.brevo.com/v3/smtp/email"
        : "https://api.resend.com/emails",
      {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(Math.max(1, Math.min(10_000, timeoutMs))),
        headers:
          provider === "brevo"
            ? {
                "api-key": process.env.BREVO_API_KEY!.trim(),
                "Content-Type": "application/json",
                Accept: "application/json",
              }
            : {
                Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
                "Content-Type": "application/json",
                "Idempotency-Key": eventKey,
              },
        body: JSON.stringify(
          provider === "brevo"
            ? {
                sender,
                to: [{ email: message.to }],
                subject: message.subject,
                textContent: message.text,
                htmlContent: message.html,
                headers: { idempotencyKey: brevoIdempotencyKey(eventKey) },
              }
            : {
                from: message.from,
                to: [message.to],
                subject: message.subject,
                text: message.text,
                html: message.html,
              },
        ),
      },
    );
    const payload = (await response.json().catch(() => null)) as {
      id?: unknown;
      messageId?: unknown;
      code?: unknown;
      name?: unknown;
    } | null;
    if (response.ok) {
      const id = provider === "brevo" ? payload?.messageId : payload?.id;
      return typeof id === "string" && id.length > 0 && id.length <= 191
        ? { status: "SENT", providerId: id, retryable: false }
        : unknown();
    }
    if (provider === "brevo" && payload?.code === "duplicate_parameter")
      return {
        status: "REVIEW",
        retryable: false,
        lastError:
          "Brevo informó una solicitud duplicada. Revisá su historial para confirmar la aceptación antes de reenviar.",
      };
    if (
      payload?.name === "invalid_idempotent_request" ||
      payload?.code === "invalid_idempotent_request"
    )
      return {
        status: "REVIEW",
        retryable: false,
        lastError:
          "El proveedor detectó una diferencia en el mensaje de un reintento. Revisá su historial.",
      };
    if (response.status === 429)
      return {
        status: "FAILED",
        retryable: true,
        lastError:
          "El proveedor limitó temporalmente los envíos. Se reintentará con una espera progresiva.",
      };
    if (
      response.status >= 400 &&
      response.status < 500 &&
      response.status !== 408 &&
      response.status !== 409
    )
      return {
        status: "FAILED",
        retryable: false,
        lastError: `El proveedor rechazó el correo (HTTP ${response.status}). Revisá la configuración antes de reintentar.`,
      };
    return unknown();
  } catch {
    return unknown();
  }
}
