import { BRAND } from "@/lib/brand";
import { formatCurrency } from "@/lib/orders";

export function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character]!,
  );
}

function renderEmailShell(options: {
  preheader: string;
  eyebrow: string;
  heading: string;
  introHtml: string;
  bodyHtml: string;
  origin: string | null;
  footerExtraHtml?: string;
}): string {
  const siteBase = options.origin || BRAND.siteUrl;
  const logoUrl = `${siteBase.replace(/\/+$/, "")}/moksha-logo.png`;

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <title>${escapeHtml(options.heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#111215;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;color:#1e1a14;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(options.preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#111215;padding:32px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:#fbf9f5;border-radius:16px;overflow:hidden;border:1px solid #2c2822;">
          <!-- Header oscuro MOKSHA -->
          <tr>
            <td align="center" style="background-color:#15161a;padding:30px 28px 26px;border-bottom:2px solid #c19659;">
              <img src="${escapeHtml(logoUrl)}" alt="${BRAND.shortName}" width="44" height="44" style="display:block;width:44px;height:44px;border-radius:50%;margin:0 auto 12px;border:1px solid rgba(212,178,125,0.4);" />
              <div style="font-family:Georgia,'Times New Roman',serif;font-size:24px;letter-spacing:0.28em;color:#f5efe4;font-weight:400;line-height:1.2;">MOKSHA</div>
              <div style="margin-top:6px;font-size:10px;letter-spacing:0.26em;text-transform:uppercase;color:#d4b27d;">JOYERÍA CONTEMPORÁNEA</div>
            </td>
          </tr>
          <!-- Intro -->
          <tr>
            <td style="padding:32px 30px 10px;">
              <div style="font-size:11px;letter-spacing:0.22em;text-transform:uppercase;color:#a47a4a;font-weight:600;margin-bottom:8px;">${escapeHtml(options.eyebrow)}</div>
              <h1 style="margin:0 0 14px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.25;font-weight:400;color:#1b1814;">${escapeHtml(options.heading)}</h1>
              <div style="font-size:15px;line-height:1.65;color:#4a4339;">${options.introHtml}</div>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding:12px 30px 30px;">
              ${options.bodyHtml}
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="background-color:#15161a;padding:24px 30px;text-align:center;color:#b8b0a3;font-size:12px;line-height:1.6;">
              <div style="color:#f5efe4;font-family:Georgia,'Times New Roman',serif;letter-spacing:0.18em;font-size:13px;margin-bottom:8px;">MOKSHA JOYERÍA</div>
              <div>${escapeHtml(BRAND.address)}</div>
              <div style="margin-top:6px;">
                <a href="mailto:${escapeHtml(BRAND.contactEmail)}" style="color:#d4b27d;text-decoration:none;">${escapeHtml(BRAND.contactEmail)}</a>
                &nbsp;·&nbsp;
                <a href="${escapeHtml(siteBase)}" style="color:#d4b27d;text-decoration:none;">${escapeHtml(BRAND.domain)}</a>
              </div>
              ${options.footerExtraHtml ?? ""}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export interface OrderEmailTemplateData {
  type: "CREATED" | "CONFIRMED" | "SHIPPED" | "DELIVERED";
  orderNumber: string;
  orderUrl: string | null;
  origin: string | null;
  items: Array<{ name: string; quantity: number; total: number }>;
  subtotal: number;
  carrierCost: number;
  shippingLabel?: string | null;
  estimatedDelivery?: string | null;
  freeShippingThreshold?: number | null;
  insured: boolean;
  insuranceCost: number;
  declaredValue: number;
  insuranceConfirmed: boolean;
  insuranceReference?: string | null;
  total: number;
  recipientName: string;
  addressLine: string;
  trackingNumber: string | null;
  trackingUrl: string;
}

export function renderOrderEmailHtml(data: OrderEmailTemplateData): string {
  const copyByType: Record<
    OrderEmailTemplateData["type"],
    { eyebrow: string; heading: string; intro: string }
  > = {
    CREATED: {
      eyebrow: `Pedido #${data.orderNumber}`,
      heading: "Recibimos tu pedido",
      intro:
        "Registramos tu selección correctamente. La confirmación del pago se informa por separado apenas se acredite.",
    },
    CONFIRMED: {
      eyebrow: `Compra confirmada · #${data.orderNumber}`,
      heading: "¡Gracias por tu compra!",
      intro:
        "Confirmamos el pago de tu pedido. Ya estamos preparando tus piezas con el cuidado que merecen y te avisaremos por mail apenas comience el envío con tu código de seguimiento.",
    },
    SHIPPED: {
      eyebrow: `Envío en camino · #${data.orderNumber}`,
      heading: "Despachamos tu pedido",
      intro:
        "Tu compra ya está en camino con Correo Argentino. Usá el código y el enlace de abajo para seguir el recorrido hasta tu puerta.",
    },
    DELIVERED: {
      eyebrow: `Pedido entregado · #${data.orderNumber}`,
      heading: "Tu pedido fue entregado",
      intro:
        "Esperamos que disfrutes tus joyas MOKSHA. Ante cualquier consulta, estamos a disposición para ayudarte.",
    },
  };

  const copy = copyByType[data.type];

  const trackingBlock = data.trackingNumber
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 22px;background-color:#15161a;border-radius:12px;border:1px solid #c19659;">
        <tr>
          <td style="padding:20px 22px;">
            <div style="font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#d4b27d;font-weight:600;">Seguimiento Correo Argentino</div>
            <div style="margin-top:8px;font-family:'Courier New',Courier,monospace;font-size:20px;font-weight:700;letter-spacing:0.08em;color:#ffffff;">${escapeHtml(data.trackingNumber)}</div>
            <div style="margin-top:16px;">
              <a href="${escapeHtml(data.trackingUrl)}" style="display:inline-block;background-color:#c19659;color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;letter-spacing:0.06em;padding:12px 22px;border-radius:8px;">Seguir envío en Correo Argentino &rarr;</a>
            </div>
          </td>
        </tr>
      </table>`
    : `<div style="margin:16px 0 20px;padding:14px 16px;background-color:#f3ece0;border-left:3px solid #c19659;border-radius:6px;font-size:13px;line-height:1.5;color:#4a4339;">
        Te enviaremos otro correo con el código y enlace de seguimiento apenas despachemos tu paquete.
      </div>`;

  const itemsRows = data.items
    .map(
      (item) => `<tr>
        <td style="padding:10px 0;border-bottom:1px solid #e8dfd0;font-size:14px;color:#1e1a14;">
          <strong>${item.quantity} &times;</strong> ${escapeHtml(item.name)}
        </td>
        <td align="right" style="padding:10px 0;border-bottom:1px solid #e8dfd0;font-size:14px;color:#1e1a14;white-space:nowrap;">
          ${escapeHtml(formatCurrency(item.total))}
        </td>
      </tr>`,
    )
    .join("");

  const shippingNote = data.shippingLabel
    ? `<div style="font-size:12px;color:#6e6559;margin-top:4px;">${escapeHtml(data.shippingLabel)}${data.estimatedDelivery ? ` · Plazo estimado: ${escapeHtml(data.estimatedDelivery)}` : ""}</div>`
    : "";

  const promoNote =
    data.freeShippingThreshold !== null &&
    data.freeShippingThreshold !== undefined
      ? `<div style="font-size:12px;color:#8a642f;margin-top:4px;">Envío estándar bonificado desde ${escapeHtml(formatCurrency(data.freeShippingThreshold))}.</div>`
      : "";

  const insuranceRow = data.insured
    ? `<tr>
        <td style="padding:6px 0;font-size:13px;color:#5c5449;">
          Valor Declarado (sobre ${escapeHtml(formatCurrency(data.declaredValue))})
          <div style="font-size:11px;color:#7d7366;">${
            data.insuranceConfirmed
              ? `Contratado${data.insuranceReference ? ` · Ref. ${escapeHtml(data.insuranceReference)}` : ""}`
              : "Pendiente de contratación por la tienda antes del despacho"
          }</div>
        </td>
        <td align="right" style="padding:6px 0;font-size:13px;color:#1e1a14;white-space:nowrap;">${escapeHtml(formatCurrency(data.insuranceCost))}</td>
      </tr>`
    : "";

  const orderButton = data.orderUrl
    ? `<div style="margin-top:24px;text-align:center;">
        <a href="${escapeHtml(data.orderUrl)}" style="display:inline-block;background-color:#15161a;color:#f5efe4;text-decoration:none;font-size:13px;font-weight:600;letter-spacing:0.08em;padding:13px 26px;border-radius:8px;border:1px solid #c19659;">Ver tu pedido en MOKSHA</a>
      </div>`
    : "";

  const bodyHtml = `
    ${trackingBlock}
    <div style="margin-top:8px;background-color:#ffffff;border:1px solid #e6dccb;border-radius:12px;padding:18px 20px;">
      <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#a47a4a;font-weight:600;margin-bottom:8px;">Resumen de tu compra</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        ${itemsRows}
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;">
        <tr>
          <td style="padding:5px 0;font-size:13px;color:#5c5449;">Productos</td>
          <td align="right" style="padding:5px 0;font-size:13px;color:#1e1a14;white-space:nowrap;">${escapeHtml(formatCurrency(data.subtotal))}</td>
        </tr>
        <tr>
          <td style="padding:5px 0;font-size:13px;color:#5c5449;">
            Envío${shippingNote}${promoNote}
          </td>
          <td align="right" valign="top" style="padding:5px 0;font-size:13px;color:#1e1a14;white-space:nowrap;">${data.carrierCost === 0 ? "Gratis" : escapeHtml(formatCurrency(data.carrierCost))}</td>
        </tr>
        ${insuranceRow}
        <tr>
          <td style="padding:12px 0 2px;border-top:1px solid #d9cbb3;font-family:Georgia,'Times New Roman',serif;font-size:18px;color:#15161a;">Total</td>
          <td align="right" style="padding:12px 0 2px;border-top:1px solid #d9cbb3;font-family:Georgia,'Times New Roman',serif;font-size:18px;font-weight:700;color:#15161a;white-space:nowrap;">${escapeHtml(formatCurrency(data.total))}</td>
        </tr>
      </table>
    </div>

    <div style="margin-top:16px;background-color:#ffffff;border:1px solid #e6dccb;border-radius:12px;padding:16px 20px;">
      <div style="font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:#a47a4a;font-weight:600;margin-bottom:6px;">Datos de entrega</div>
      <div style="font-size:14px;color:#1e1a14;font-weight:600;">${escapeHtml(data.recipientName)}</div>
      <div style="font-size:13px;color:#5c5449;margin-top:3px;line-height:1.5;">${escapeHtml(data.addressLine)}</div>
    </div>

    ${orderButton}
  `;

  return renderEmailShell({
    preheader: `${copy.heading} · Pedido ${data.orderNumber}`,
    eyebrow: copy.eyebrow,
    heading: copy.heading,
    introHtml: escapeHtml(copy.intro),
    bodyHtml,
    origin: data.origin,
  });
}

export interface TrackingUpdateTemplateData {
  orderNumber: string;
  trackingNumber: string;
  trackingUrl: string;
  orderUrl: string | null;
  origin: string | null;
  latestEvent: {
    description: string;
    date?: string;
    location?: string | null;
  } | null;
  carrierStatus: string | null;
}

export function renderTrackingUpdateEmailHtml(
  data: TrackingUpdateTemplateData,
): string {
  const movementText = data.latestEvent
    ? `${data.latestEvent.description}${data.latestEvent.date ? ` · ${data.latestEvent.date}` : ""}${data.latestEvent.location ? ` · ${data.latestEvent.location}` : ""}`
    : data.carrierStatus || "Nuevo movimiento registrado por el correo.";

  const bodyHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:14px 0 20px;background-color:#15161a;border-radius:12px;border:1px solid #c19659;">
      <tr>
        <td style="padding:20px 22px;">
          <div style="font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#d4b27d;font-weight:600;">Código de seguimiento</div>
          <div style="margin-top:6px;font-family:'Courier New',Courier,monospace;font-size:19px;font-weight:700;color:#ffffff;">${escapeHtml(data.trackingNumber)}</div>
          <div style="margin-top:14px;padding-top:14px;border-top:1px solid rgba(255,255,255,0.12);font-size:14px;color:#f5efe4;line-height:1.5;">
            <strong style="color:#d4b27d;">Último movimiento:</strong><br />
            ${escapeHtml(movementText)}
          </div>
          <div style="margin-top:18px;">
            <a href="${escapeHtml(data.trackingUrl)}" style="display:inline-block;background-color:#c19659;color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;padding:11px 20px;border-radius:8px;">Consultar en Correo Argentino &rarr;</a>
          </div>
        </td>
      </tr>
    </table>
    <p style="font-size:12px;color:#6e6559;line-height:1.5;margin:0 0 18px;">
      Este aviso informa un movimiento del transportista y no modifica el estado del pago.
    </p>
    ${
      data.orderUrl
        ? `<div style="text-align:center;">
            <a href="${escapeHtml(data.orderUrl)}" style="display:inline-block;background-color:#15161a;color:#f5efe4;text-decoration:none;font-size:13px;font-weight:600;padding:12px 24px;border-radius:8px;border:1px solid #c19659;">Ver tu pedido en MOKSHA</a>
          </div>`
        : ""
    }
  `;

  return renderEmailShell({
    preheader: `Novedades de Correo Argentino para tu pedido ${data.orderNumber}`,
    eyebrow: `Seguimiento · Pedido #${data.orderNumber}`,
    heading: "Novedades de tu envío",
    introHtml: `Hay una nueva actualización de Correo Argentino para tu pedido <strong>#${escapeHtml(data.orderNumber)}</strong>.`,
    bodyHtml,
    origin: data.origin,
  });
}

export function renderContactInquiryEmailHtml(input: {
  name: string;
  email: string;
  subject: string;
  message: string;
  origin: string | null;
}): string {
  const bodyHtml = `
    <div style="background-color:#ffffff;border:1px solid #e6dccb;border-radius:12px;padding:18px 20px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:14px;color:#1e1a14;">
        <tr>
          <td style="padding:6px 0;color:#6e6559;width:110px;">Nombre</td>
          <td style="padding:6px 0;font-weight:600;">${escapeHtml(input.name)}</td>
        </tr>
        <tr>
          <td style="padding:6px 0;color:#6e6559;">Email</td>
          <td style="padding:6px 0;"><a href="mailto:${escapeHtml(input.email)}" style="color:#a47a4a;text-decoration:none;">${escapeHtml(input.email)}</a></td>
        </tr>
        <tr>
          <td style="padding:6px 0;color:#6e6559;">Asunto</td>
          <td style="padding:6px 0;">${escapeHtml(input.subject)}</td>
        </tr>
      </table>
      <div style="margin-top:14px;padding-top:14px;border-top:1px solid #e8dfd0;font-size:14px;line-height:1.65;color:#2b2620;">
        ${escapeHtml(input.message).replace(/\n/g, "<br />")}
      </div>
    </div>
  `;

  return renderEmailShell({
    preheader: `Nueva consulta de ${input.name}: ${input.subject}`,
    eyebrow: "Consulta desde la web",
    heading: "Nuevo mensaje de contacto",
    introHtml: "Recibiste una consulta desde el formulario de contacto de la tienda.",
    bodyHtml,
    origin: input.origin,
  });
}

export function renderNewsletterWelcomeEmailHtml(input: {
  name?: string | null;
  unsubscribeUrl: string;
  origin: string | null;
}): string {
  const greeting = input.name?.trim()
    ? `Hola ${escapeHtml(input.name.trim())},`
    : "¡Hola!";

  const bodyHtml = `
    <div style="background-color:#ffffff;border:1px solid #e6dccb;border-radius:12px;padding:20px 22px;font-size:14px;line-height:1.65;color:#3d372e;">
      <p style="margin:0 0 12px;">${greeting}</p>
      <p style="margin:0 0 12px;">Te sumaste a la lista exclusiva de <strong>MOKSHA Joyería</strong>. Vas a recibir antes que nadie nuestros nuevos ingresos, lanzamientos de piezas únicas y promociones especiales.</p>
      <div style="margin-top:20px;text-align:center;">
        <a href="${escapeHtml((input.origin || BRAND.siteUrl) + "/coleccion")}" style="display:inline-block;background-color:#c19659;color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;letter-spacing:0.08em;padding:12px 24px;border-radius:8px;">Explorar la colección &rarr;</a>
      </div>
    </div>
  `;

  return renderEmailShell({
    preheader: "Te damos la bienvenida al club de novedades de MOKSHA Joyería.",
    eyebrow: "Novedades & Beneficios",
    heading: "Gracias por sumarte a MOKSHA",
    introHtml: "Confirmamos tu suscripción a nuestras comunicaciones y promociones.",
    bodyHtml,
    origin: input.origin,
    footerExtraHtml: `<div style="margin-top:12px;font-size:11px;color:#8d8578;">Si en algún momento preferís no recibir promociones, podés <a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#d4b27d;text-decoration:underline;">darte de baja con un clic</a>.</div>`,
  });
}
