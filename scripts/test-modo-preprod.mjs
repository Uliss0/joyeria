import { randomUUID } from "node:crypto";

const apiBase = "https://merchants.preprod.playdigital.com.ar";
const checkoutBase = "https://site.preprod.modo.com.ar/checkout";

async function post(path, body, token) {
  let response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Moksha",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    const reason = error.cause?.code ?? error.name;
    throw new Error(`No se pudo conectar a MODO Preprod (${reason}).`);
  }

  if (response.status !== 201) {
    throw new Error(`MODO Preprod devolvió HTTP ${response.status} en ${path}.`);
  }
  return response.json();
}

async function main() {
  const username = process.env.MODO_PREPROD_USERNAME?.trim();
  const password = process.env.MODO_PREPROD_PASSWORD;
  if (!username || !password) {
    throw new Error("Completá MODO_PREPROD_USERNAME y MODO_PREPROD_PASSWORD.");
  }

  const returnOrigin = new URL(
    process.env.MODO_PREPROD_RETURN_ORIGIN || "http://localhost:3000",
  );
  if (!["http:", "https:"].includes(returnOrigin.protocol)) {
    throw new Error("MODO_PREPROD_RETURN_ORIGIN debe ser una URL HTTP o HTTPS.");
  }

  const { access_token: token } = await post("/v2/stores/companies/token", {
    username,
    password,
  });
  if (typeof token !== "string" || !token) {
    throw new Error("La respuesta de autenticación de MODO no incluyó un token.");
  }

  const { id } = await post(
    "/v2/payment-requests/",
    {
      description: "Prueba de MODO y Payway para Moksha",
      amount: 50,
      currency: "ARS",
      cc_code: "1CSI",
      processor_code: process.env.MODO_PREPROD_PROCESSOR_CODE?.trim() || "P1019",
      external_intention_id: randomUUID(),
    },
    token,
  );
  if (typeof id !== "string" || !id) {
    throw new Error("MODO no devolvió un ID para la solicitud de pago.");
  }

  const checkout = new URL(checkoutBase);
  checkout.searchParams.set("id", id);
  checkout.searchParams.set(
    "callbackSuccess",
    new URL("/checkout?modoPrueba=aprobado", returnOrigin).href,
  );
  checkout.searchParams.set(
    "callback",
    new URL("/checkout?modoPrueba=incompleto", returnOrigin).href,
  );

  console.log(`Solicitud de prueba creada por ARS 50. Abrí ${checkout.href}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
