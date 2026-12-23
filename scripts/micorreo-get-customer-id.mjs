import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

const BASE_URLS = {
  test: "https://apitest.correoargentino.com.ar/micorreo/v1",
  production: "https://api.correoargentino.com.ar/micorreo/v1",
};

async function askIfMissing(envName, label) {
  const fromEnv = process.env[envName]?.trim();
  if (fromEnv) return fromEnv;
  const rl = readline.createInterface({ input, output });
  try {
    const answer = (await rl.question(`${label}: `)).trim();
    if (!answer) {
      throw new Error(`Falta completar ${label}.`);
    }
    return answer;
  } finally {
    rl.close();
  }
}

async function main() {
  const environment = process.env.CORREO_ARGENTINO_ENVIRONMENT?.trim() || "test";
  if (environment !== "test" && environment !== "production") {
    throw new Error("CORREO_ARGENTINO_ENVIRONMENT debe ser 'test' o 'production'.");
  }

  const apiUsername = process.env.CORREO_ARGENTINO_USERNAME?.trim();
  const apiPassword = process.env.CORREO_ARGENTINO_PASSWORD;
  if (!apiUsername || !apiPassword?.trim()) {
    throw new Error(
      "Completá CORREO_ARGENTINO_USERNAME y CORREO_ARGENTINO_PASSWORD (credenciales de integración API) en .env.local.",
    );
  }

  const portalEmail = await askIfMissing(
    "MICORREO_PORTAL_EMAIL",
    "Email de tu cuenta del portal MiCorreo",
  );
  const portalPassword = await askIfMissing(
    "MICORREO_PORTAL_PASSWORD",
    "Contraseña de tu cuenta del portal MiCorreo",
  );

  const baseUrl = BASE_URLS[environment];
  console.log(`Consultando MiCorreo (${environment})...`);

  const basic = Buffer.from(`${apiUsername}:${apiPassword}`).toString("base64");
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
    throw new Error(
      `Falló POST /token (HTTP ${tokenRes.status}). Revisá usuario y contraseña de integración API.`,
    );
  }

  const tokenBody = await tokenRes.json().catch(() => null);
  const jwt = typeof tokenBody?.token === "string" ? tokenBody.token : null;
  if (!jwt) {
    throw new Error("MiCorreo no devolvió un token JWT válido.");
  }

  const validateRes = await fetch(`${baseUrl}/users/validate`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${jwt}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      email: portalEmail,
      password: portalPassword,
    }),
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  });

  const validateBody = await validateRes.json().catch(() => null);
  if (!validateRes.ok || typeof validateBody?.customerId !== "string") {
    throw new Error(
      `Falló POST /users/validate (HTTP ${validateRes.status}). Verificá email y contraseña de tu cuenta web MiCorreo.`,
    );
  }

  console.log("\nListo! Copiá esta línea en tu .env.local y en Vercel:");
  console.log(`CORREO_ARGENTINO_CUSTOMER_ID=${validateBody.customerId}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
