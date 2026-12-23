import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { BRAND } from "@/lib/brand";
import { syncContactToBrevo } from "@/lib/notifications/brevo-marketing";
import { renderNewsletterWelcomeEmailHtml } from "@/lib/notifications/email-templates";
import { getOrderEmailConfigurationStatus } from "@/lib/notifications/orders";
import { sendOrderEmail } from "@/lib/notifications/providers";

export const runtime = "nodejs";

const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const ALLOWED_SOURCES = new Set(["footer", "checkout", "signup", "promo"]);

function resolvePublicOrigin(): string {
  const candidate =
    process.env.PUBLIC_BASE_URL ||
    process.env.NEXTAUTH_URL ||
    BRAND.siteUrl;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.origin;
    }
  } catch {
    // fallback to canonical brand URL
  }
  return BRAND.siteUrl;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { message: "Solicitud inválida." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    // Silent honeypot check for automated spam bots
    if (typeof body.website === "string" && body.website.trim().length > 0) {
      return NextResponse.json(
        {
          ok: true,
          message: "¡Gracias por sumarte! Te enviaremos nuestras novedades.",
        },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }

    const rawEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!rawEmail || rawEmail.length > 254 || !EMAIL_PATTERN.test(rawEmail)) {
      return NextResponse.json(
        { message: "Ingresá un correo electrónico válido." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const name =
      typeof body.name === "string" && body.name.trim()
        ? body.name.trim().slice(0, 120)
        : null;
    const rawSource =
      typeof body.source === "string" ? body.source.trim().toLowerCase() : "footer";
    const source = ALLOWED_SOURCES.has(rawSource) ? rawSource : "footer";

    const existing = await prisma.newsletterSubscriber.findUnique({
      where: { email: rawEmail },
      select: { id: true, status: true, unsubscribeToken: true },
    });

    const isFreshSubscription = !existing || existing.status !== "SUBSCRIBED";
    const unsubscribeToken =
      existing?.unsubscribeToken || randomBytes(24).toString("hex");

    const subscriber = existing
      ? await prisma.newsletterSubscriber.update({
          where: { id: existing.id },
          data: {
            status: "SUBSCRIBED",
            ...(name ? { name } : {}),
            source,
            unsubscribedAt: null,
          },
        })
      : await prisma.newsletterSubscriber.create({
          data: {
            email: rawEmail,
            name,
            source,
            status: "SUBSCRIBED",
            unsubscribeToken,
          },
        });

    const sync = await syncContactToBrevo({
      email: rawEmail,
      name: subscriber.name,
      source,
      subscribed: true,
    });

    if (!sync.skipped) {
      await prisma.newsletterSubscriber.update({
        where: { id: subscriber.id },
        data: sync.synced
          ? { brevoSyncedAt: new Date(), brevoLastError: null }
          : { brevoLastError: sync.error?.slice(0, 500) ?? "Error de sincronización" },
      });
    }

    // Send a luxury welcome email on fresh subscription if transactional mail is ready
    const emailConfig = getOrderEmailConfigurationStatus();
    if (isFreshSubscription && emailConfig.ready && emailConfig.provider) {
      const origin = resolvePublicOrigin();
      const unsubscribeUrl = `${origin}/api/newsletter/unsubscribe?token=${encodeURIComponent(unsubscribeToken)}`;
      const html = renderNewsletterWelcomeEmailHtml({
        name: subscriber.name,
        unsubscribeUrl,
        origin,
      });
      await sendOrderEmail(
        emailConfig.provider,
        {
          to: rawEmail,
          from: process.env.ORDER_EMAIL_FROM!.trim(),
          subject: "Bienvenido/a a MOKSHA Joyería · Novedades y beneficios",
          text: `Gracias por sumarte a las novedades de MOKSHA Joyería.\n\nExplorá la colección: ${origin}/coleccion\nPara darte de baja en cualquier momento: ${unsubscribeUrl}`,
          html,
        },
        `newsletter:welcome:${subscriber.id}:${subscriber.updatedAt.getTime()}`,
      ).catch(() => undefined);
    }

    return NextResponse.json(
      {
        ok: true,
        alreadySubscribed: !isFreshSubscription,
        message: isFreshSubscription
          ? "¡Te sumaste con éxito! Vas a recibir nuestras novedades y promociones exclusivas."
          : "Tu correo ya estaba suscripto a nuestras novedades.",
      },
      { status: isFreshSubscription ? 201 : 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    console.error("POST /api/newsletter error");
    return NextResponse.json(
      { message: "No pudimos registrar tu suscripción. Intentá nuevamente." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
