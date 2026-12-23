const BASE_URLS = {
  test: "https://apitest.correoargentino.com.ar/micorreo/v1",
  production: "https://api.correoargentino.com.ar/micorreo/v1",
};

async function main() {
  const environment = process.env.CORREO_ARGENTINO_ENVIRONMENT?.trim() || "test";
  if (environment !== "test" && environment !== "production") {
    throw new Error("CORREO_ARGENTINO_ENVIRONMENT debe ser 'test' o 'production'.");
  }

  const username = process.env.CORREO_ARGENTINO_USERNAME?.trim();
  const password = process.env.CORREO_ARGENTINO_PASSWORD;
  const customerId = process.env.CORREO_ARGENTINO_CUSTOMER_ID?.trim();
  const originPostalCode =
    process.env.CORREO_ARGENTINO_ORIGIN_POSTAL_CODE?.trim() || "8000";
  const destinationPostalCode = process.argv[2]?.trim() || "1000";

  if (!username || !password?.trim() || !customerId) {
    throw new Error(
      "Completá CORREO_ARGENTINO_USERNAME, CORREO_ARGENTINO_PASSWORD y CORREO_ARGENTINO_CUSTOMER_ID en .env.local.",
    );
  }

  const baseUrl = BASE_URLS[environment];
  console.log(
    `Probando MiCorreo (${environment}): origen CP ${originPostalCode} -> destino CP ${destinationPostalCode}...`,
  );

  const basic = Buffer.from(`${username}:${password}`).toString("base64");
  const tokenRes = await fetch(`${baseUrl}/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      Accept: "application/json",
    },
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  });

  if (!tokenRes.ok) {
    throw new Error(`Falló POST /token (HTTP ${tokenRes.status}).`);
  }

  const tokenBody = await tokenRes.json().catch(() => null);
  const jwt = typeof tokenBody?.token === "string" ? tokenBody.token : null;
  if (!jwt) {
    throw new Error("No se recibió token JWT desde MiCorreo.");
  }
  console.log("1/2 Autenticación /token OK.");

  const ratesRes = await fetch(`${baseUrl}/rates`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${jwt}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      customerId,
      postalCodeOrigin: originPostalCode,
      postalCodeDestination: destinationPostalCode,
      deliveredType: "D",
      dimensions: {
        weight: 250,
        height: 6,
        width: 12,
        length: 16,
      },
    }),
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  });

  const ratesBody = await ratesRes.json().catch(() => null);
  if (!ratesRes.ok || !Array.isArray(ratesBody?.rates)) {
    throw new Error(
      `Falló POST /rates (HTTP ${ratesRes.status}). Revisá customerId y código postal de origen.`,
    );
  }

  console.log(`2/2 Cotización /rates OK (vigente hasta ${ratesBody.validTo ?? "-"}):`);
  for (const rate of ratesBody.rates) {
    console.log(
      `    - [${rate.productType}] ${rate.productName ?? "Servicio"} (entrega ${rate.deliveredType}): ARS ${rate.price}`,
    );
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
