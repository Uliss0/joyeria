import { randomUUID } from "node:crypto";

const CORREO_URL = "https://www.correoargentino.com.ar/seguimiento-de-envios";

function parseSender(raw) {
  const match = /^(?:([^<>]+)\s*<([^<>]+)>|([^<>]+))$/.exec((raw || "").trim());
  const email = (match?.[2] || match?.[3] || "").trim();
  const name = match?.[1]?.trim();
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return null;
  return { email, ...(name ? { name } : {}) };
}

function sampleHtml(mode, siteUrl) {
  const isShipped = mode === "shipped";
  const logoUrl = `${siteUrl.replace(/\/+$/, "")}/moksha-logo.png`;
  const trackingBox = isShipped
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 22px;background-color:#15161a;border-radius:12px;border:1px solid #c19659;">
        <tr>
          <td style="padding:20px 22px;">
            <div style="font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#d4b27d;font-weight:600;">Seguimiento Correo Argentino</div>
            <div style="margin-top:8px;font-family:'Courier New',Courier,monospace;font-size:20px;font-weight:700;letter-spacing:0.08em;color:#ffffff;">CP123456789AR</div>
            <div style="margin-top:16px;">
              <a href="${CORREO_URL}" style="display:inline-block;background-color:#c19659;color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;padding:12px 22px;border-radius:8px;">Seguir envío en Correo Argentino &rarr;</a>
            </div>
          </td>
        </tr>
      </table>`
    : `<div style="margin:16px 0 20px;padding:14px 16px;background-color:#f3ece0;border-left:3px solid #c19659;border-radius:6px;font-size:13px;line-height:1.5;color:#4a4339;">
        Te enviaremos otro correo con el código y enlace de seguimiento apenas despachemos tu paquete.
      </div>`;

  return `<!DOCTYPE html>
<html lang="es">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background-color:#111215;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;color:#1e1a14;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#111215;padding:32px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:#fbf9f5;border-radius:16px;overflow:hidden;border:1px solid #2c2822;">
          <tr>
            <td align="center" style="background-color:#15161a;padding:30px 28px 26px;border-bottom:2px solid #c19659;">
              <img src="${logoUrl}" alt="MOKSHA" width="44" height="44" style="display:block;width:44px;height:44px;border-radius:50%;margin:0 auto 12px;border:1px solid rgba(212,178,125,0.4);" />
              <div style="font-family:Georgia,'Times New Roman',serif;font-size:24px;letter-spacing:0.28em;color:#f5efe4;">MOKSHA</div>
              <div style="margin-top:6px;font-size:10px;letter-spacing:0.26em;text-transform:uppercase;color:#d4b27d;">JOYERÍA CONTEMPORÁNEA</div>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 30px 26px;">
              <div style="font-size:11px;letter-spacing:0.22em;text-transform:uppercase;color:#a47a4a;font-weight:600;margin-bottom:8px;">${isShipped ? "Envío en camino · #MOK-TEST-01" : "Compra confirmada · #MOK-TEST-01"}</div>
              <h1 style="margin:0 0 14px;font-family:Georgia,'Times New Roman',serif;font-size:26px;font-weight:400;color:#1b1814;">${isShipped ? "Despachamos tu pedido" : "¡Gracias por tu compra!"}</h1>
              <p style="font-size:15px;line-height:1.65;color:#4a4339;margin:0 0 14px;">
                ${isShipped ? "Tu compra ya está en camino con Correo Argentino. Usá el código y el enlace de abajo para seguir el recorrido hasta tu puerta." : "Confirmamos el pago de tu pedido de prueba. Así recibirán tus clientes los mails transaccionales de MOKSHA."}
              </p>
              ${trackingBox}
              <div style="background-color:#ffffff;border:1px solid #e6dccb;border-radius:12px;padding:18px 20px;">
                <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#a47a4a;font-weight:600;margin-bottom:8px;">Resumen de prueba</div>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:14px;">
                  <tr><td style="padding:8px 0;border-bottom:1px solid #e8dfd0;"><strong>1 &times;</strong> Collar Solitario Oro 18k</td><td align="right" style="padding:8px 0;border-bottom:1px solid #e8dfd0;">$ 128.000</td></tr>
                  <tr><td style="padding:8px 0;color:#5c5449;">Envío</td><td align="right" style="padding:8px 0;">Gratis</td></tr>
                  <tr><td style="padding:12px 0 0;border-top:1px solid #d9cbb3;font-family:Georgia,serif;font-size:18px;">Total</td><td align="right" style="padding:12px 0 0;border-top:1px solid #d9cbb3;font-family:Georgia,serif;font-size:18px;font-weight:700;">$ 128.000</td></tr>
                </table>
              </div>
              <div style="margin-top:24px;text-align:center;">
                <a href="${siteUrl}/cuenta/pedidos" style="display:inline-block;background-color:#15161a;color:#f5efe4;text-decoration:none;font-size:13px;font-weight:600;padding:13px 26px;border-radius:8px;border:1px solid #c19659;">Ver tu pedido en MOKSHA</a>
              </div>
            </td>
          </tr>
          <tr>
            <td style="background-color:#15161a;padding:22px 30px;text-align:center;color:#b8b0a3;font-size:12px;">
              MOKSHA Joyería · mokshajoyeria.com
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function main() {
  const recipient = process.argv[2]?.trim();
  const mode = process.argv[3]?.trim() === "shipped" ? "shipped" : "confirmed";
  if (!recipient || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(recipient)) {
    throw new Error(
      "Uso: node --env-file=.env.local scripts/test-brevo-email.mjs <tu-email@ejemplo.com> [confirmed|shipped]",
    );
  }

  const apiKey = process.env.BREVO_API_KEY?.trim();
  const sender = parseSender(process.env.ORDER_EMAIL_FROM);
  const siteUrl =
    process.env.PUBLIC_BASE_URL?.trim() || "https://mokshajoyeria.com";

  if (!apiKey) {
    throw new Error("Falta BREVO_API_KEY en .env.local.");
  }
  if (!sender) {
    throw new Error(
      'Falta ORDER_EMAIL_FROM válido (ej: "MOKSHA Joyería <hola@mokshajoyeria.com>").',
    );
  }

  console.log(`Enviando correo de prueba (${mode}) vía Brevo a ${recipient}...`);

  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      sender,
      to: [{ email: recipient }],
      subject:
        mode === "shipped"
          ? "[Prueba] Despachamos tu pedido · #MOK-TEST-01"
          : "[Prueba] ¡Gracias por tu compra! · #MOK-TEST-01",
      textContent: `Correo de prueba MOKSHA (${mode}). Sitio: ${siteUrl}`,
      htmlContent: sampleHtml(mode, siteUrl),
      headers: { idempotencyKey: randomUUID() },
    }),
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      `Brevo devolvió HTTP ${response.status}: ${payload?.message ?? "revisá BREVO_API_KEY y que el dominio del remitente esté autenticado."}`,
    );
  }

  console.log(`Enviado correctamente! Brevo messageId: ${payload?.messageId ?? "-"}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
