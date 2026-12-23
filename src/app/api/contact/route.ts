import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { BRAND } from "@/lib/brand";
import { renderContactInquiryEmailHtml } from "@/lib/notifications/email-templates";
import { getOrderEmailConfigurationStatus } from "@/lib/notifications/orders";
import {
  parseOrderEmailSender,
  sendOrderEmail,
} from "@/lib/notifications/providers";

export const runtime = "nodejs";

const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { message: "Datos inválidos." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    // Silent honeypot for spam bots
    if (typeof body.website === "string" && body.website.trim().length > 0) {
      return NextResponse.json(
        { ok: true, message: "Recibimos tu mensaje. Te responderemos pronto." },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }

    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim() : "";
    const subject = typeof body.subject === "string" ? body.subject.trim() : "";
    const message = typeof body.message === "string" ? body.message.trim() : "";

    if (name.length < 2 || name.length > 120) {
      return NextResponse.json(
        { message: "Ingresá tu nombre completo." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (!EMAIL_PATTERN.test(email) || email.length > 254) {
      return NextResponse.json(
        { message: "Ingresá un correo electrónico válido." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (subject.length < 2 || subject.length > 160) {
      return NextResponse.json(
        { message: "Ingresá un asunto para tu consulta." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (message.length < 5 || message.length > 3000) {
      return NextResponse.json(
        { message: "Escribí un mensaje de al menos 5 caracteres." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const emailConfig = getOrderEmailConfigurationStatus();
    const sender = parseOrderEmailSender(process.env.ORDER_EMAIL_FROM);
    const inbox =
      process.env.CONTACT_INBOX_EMAIL?.trim() ||
      sender?.email ||
      BRAND.contactEmail;

    if (!emailConfig.ready || !emailConfig.provider || !sender) {
      return NextResponse.json(
        {
          message: `El envío por formulario todavía no está habilitado. Escribinos directamente a ${BRAND.contactEmail} o por WhatsApp.`,
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }

    const origin =
      process.env.PUBLIC_BASE_URL ||
      process.env.NEXTAUTH_URL ||
      BRAND.siteUrl;
    const html = renderContactInquiryEmailHtml({
      name,
      email,
      subject,
      message,
      origin,
    });
    const delivery = await sendOrderEmail(
      emailConfig.provider,
      {
        to: inbox,
        from: process.env.ORDER_EMAIL_FROM!.trim(),
        subject: `[Contacto Web] ${subject}`,
        text: `Nombre: ${name}\nEmail: ${email}\nAsunto: ${subject}\n\n${message}`,
        html,
      },
      `contact:${randomUUID()}`,
    );

    if (delivery.status !== "SENT") {
      return NextResponse.json(
        {
          message: `No pudimos entregar tu mensaje en este momento. También podés escribirnos a ${BRAND.contactEmail}.`,
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json(
      {
        ok: true,
        message: "Recibimos tu mensaje. Te responderemos a la brevedad.",
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    console.error("POST /api/contact error");
    return NextResponse.json(
      { message: "No pudimos enviar tu consulta. Intentá nuevamente." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
