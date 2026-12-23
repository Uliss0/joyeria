import { randomUUID } from "node:crypto";

const ALLOWED_SANDBOX_HOSTS = new Set([
  "developers.decidir.com",
  "developers-ventasonline.payway.com.ar",
  "api-sandbox.payway.com.ar",
]);

function resolveSandboxBase() {
  const override = process.env.PAYWAY_API_URL?.trim();
  if (!override) return "https://developers.decidir.com/api/v2";
  const parsed = new URL(override);
  if (parsed.protocol !== "https:" || !ALLOWED_SANDBOX_HOSTS.has(parsed.hostname)) {
    throw new Error(
      "PAYWAY_API_URL debe apuntar a un host oficial de Sandbox de Payway/Decidir.",
    );
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

async function postJson(url, apiKey, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      apikey: apiKey,
      "User-Agent": "Moksha",
    },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  const payload = await response.json().catch(() => null);
  return { status: response.status, ok: response.ok, payload };
}

async function main() {
  if (process.env.PAYWAY_ENVIRONMENT?.trim() === "production") {
    throw new Error(
      "Este script es solo para Sandbox. Cambiá PAYWAY_ENVIRONMENT=sandbox antes de ejecutarlo.",
    );
  }

  const publicKey = process.env.PAYWAY_PUBLIC_API_KEY?.trim();
  const privateKey = process.env.PAYWAY_PRIVATE_API_KEY?.trim();
  if (!publicKey || !privateKey) {
    throw new Error(
      "Completá PAYWAY_PUBLIC_API_KEY y PAYWAY_PRIVATE_API_KEY en .env.local.",
    );
  }

  const apiBase = resolveSandboxBase();
  console.log(`Probando Payway Sandbox en ${apiBase}...`);

  // Tarjeta oficial de pruebas Visa de Payway/Decidir Sandbox
  const tokenRes = await postJson(`${apiBase}/tokens`, publicKey, {
    card_number: "4507990000004905",
    card_expiration_month: "12",
    card_expiration_year: "30",
    security_code: "123",
    card_holder_name: "PRUEBA MOKSHA",
    card_holder_identification: {
      type: "dni",
      number: "25123456",
    },
  });

  if (!tokenRes.ok || typeof tokenRes.payload?.id !== "string") {
    throw new Error(
      `Falló la tokenización (HTTP ${tokenRes.status}). Revisá PAYWAY_PUBLIC_API_KEY y PAYWAY_API_URL.`,
    );
  }

  const token = tokenRes.payload.id;
  const bin =
    typeof tokenRes.payload.bin === "string" ? tokenRes.payload.bin : "450799";
  console.log(`1/2 Token creado correctamente (BIN ${bin}).`);

  const siteTransactionId = `TEST${randomUUID().replace(/-/g, "").slice(0, 20).toUpperCase()}`;
  const paymentRes = await postJson(`${apiBase}/payments`, privateKey, {
    site_transaction_id: siteTransactionId,
    token,
    payment_method_id: 1,
    bin,
    amount: 5000, // ARS 50,00 expresado en centavos
    currency: "ARS",
    installments: 1,
    description: "Prueba Payway Sandbox Moksha",
    payment_type: "single",
    sub_payments: [],
  });

  if (!paymentRes.ok) {
    throw new Error(
      `Falló POST /payments (HTTP ${paymentRes.status}). Revisá PAYWAY_PRIVATE_API_KEY y permisos de Pagos Online.`,
    );
  }

  const data = paymentRes.payload ?? {};
  console.log("2/2 Respuesta de Payway recibida:");
  console.log(`    Estado: ${data.status ?? "desconocido"}`);
  console.log(`    ID operación: ${data.id ?? "-"}`);
  console.log(`    Referencia: ${siteTransactionId}`);
  if (data.status_details?.ticket) {
    console.log(`    Ticket: ${data.status_details.ticket}`);
  }
  if (data.status_details?.card_authorization_code) {
    console.log(
      `    Código autorización: ${data.status_details.card_authorization_code}`,
    );
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
