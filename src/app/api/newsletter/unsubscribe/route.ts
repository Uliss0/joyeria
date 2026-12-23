import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { BRAND } from "@/lib/brand";
import { syncContactToBrevo } from "@/lib/notifications/brevo-marketing";
import { escapeHtml } from "@/lib/notifications/email-templates";

export const runtime = "nodejs";

function htmlPage(title: string, message: string, status = 200) {
  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(title)} · ${BRAND.shortName}</title>
</head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#111215;color:#f5efe4;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;padding:24px;">
  <div style="max-width:460px;width:100%;background:#18191d;border:1px solid rgba(212,178,125,0.3);border-radius:18px;padding:36px 28px;text-align:center;">
    <div style="font-family:Georgia,serif;letter-spacing:0.26em;font-size:20px;color:#d4b27d;margin-bottom:18px;">MOKSHA</div>
    <h1 style="font-family:Georgia,serif;font-weight:400;font-size:24px;margin:0 0 12px;color:#fff8ee;">${escapeHtml(title)}</h1>
    <p style="font-size:14px;line-height:1.6;color:#c9c1b4;margin:0 0 24px;">${escapeHtml(message)}</p>
    <a href="${escapeHtml(BRAND.siteUrl)}" style="display:inline-block;background:#c19659;color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;padding:11px 22px;border-radius:8px;">Volver a la tienda</a>
  </div>
</body>
</html>`;
  return new NextResponse(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token")?.trim() ?? "";
  if (!/^[a-f0-9]{32,64}$/i.test(token)) {
    return htmlPage(
      "Enlace inválido",
      "No pudimos verificar este enlace de baja. Si necesitás ayuda, escribinos a " +
        BRAND.contactEmail +
        ".",
      400,
    );
  }

  try {
    const subscriber = await prisma.newsletterSubscriber.findUnique({
      where: { unsubscribeToken: token },
      select: { id: true, email: true, status: true },
    });

    if (!subscriber) {
      return htmlPage(
        "Suscripción no encontrada",
        "Este enlace ya no es válido o el correo ya no se encuentra registrado.",
        404,
      );
    }

    if (subscriber.status !== "UNSUBSCRIBED") {
      await prisma.newsletterSubscriber.update({
        where: { id: subscriber.id },
        data: {
          status: "UNSUBSCRIBED",
          unsubscribedAt: new Date(),
        },
      });
      await syncContactToBrevo({
        email: subscriber.email,
        subscribed: false,
      });
    }

    return htmlPage(
      "Suscripción cancelada",
      "Diste de baja tu correo de nuestras promociones. Seguirás recibiendo los avisos importantes de tus compras si realizás un pedido.",
      200,
    );
  } catch {
    console.error("GET /api/newsletter/unsubscribe error");
    return htmlPage(
      "No pudimos procesar la baja",
      "Ocurrió un error temporal. Intentá nuevamente en unos minutos o escribinos a " +
        BRAND.contactEmail +
        ".",
      500,
    );
  }
}
