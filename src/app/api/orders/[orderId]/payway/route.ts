import { after, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth/config";
import { dispatchOrderNotifications } from "@/lib/notifications/orders";
import { getEnabledPaywayConfig } from "@/lib/payments/payway-client";
import { chargePaywayOrder } from "@/lib/payments/payway-orders";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const FORBIDDEN_RAW_CARD_FIELDS = [
  "cardNumber",
  "card_number",
  "securityCode",
  "security_code",
  "cvv",
  "cvc",
  "card_expiration_month",
  "card_expiration_year",
];

export async function POST(
  req: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json(
      { message: "Iniciá sesión para completar el pago." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const config = getEnabledPaywayConfig();
  if (!config) {
    return NextResponse.json(
      { message: "El pago con tarjeta no está disponible en este momento." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const body = (await req.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { message: "Solicitud de pago inválida." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  // Defense in depth: never accept raw PAN/CVV/expiry on our backend (No-PCI boundary).
  if (FORBIDDEN_RAW_CARD_FIELDS.some((key) => key in body)) {
    return NextResponse.json(
      { message: "Los datos de tarjeta deben tokenizarse directamente en Payway." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const token = typeof body.token === "string" ? body.token : "";
  const bin = typeof body.bin === "string" ? body.bin : "";
  const lastFourDigits =
    typeof body.lastFourDigits === "string" ? body.lastFourDigits : undefined;
  const paymentMethodId =
    typeof body.paymentMethodId === "number" ? body.paymentMethodId : NaN;
  const installments =
    typeof body.installments === "number" ? body.installments : NaN;

  const { orderId } = await params;

  try {
    const order = await prisma.order.findFirst({
      where: {
        id: orderId,
        userId: session.user.id,
        paymentMethod: "PAYWAY",
      },
      select: { id: true },
    });

    if (!order) {
      return NextResponse.json(
        { message: "Pedido no encontrado." },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }

    const result = await chargePaywayOrder(config, order.id, {
      token,
      bin,
      lastFourDigits,
      paymentMethodId,
      installments,
    });

    if (result.status === "APPROVED") {
      if (result.confirmedProductionOrder) {
        after(() =>
          dispatchOrderNotifications(result.orderId).then(() => undefined),
        );
      }
      return NextResponse.json(
        {
          status: result.status,
          orderId: result.orderId,
          installments: result.installments,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (result.status === "REJECTED") {
      return NextResponse.json(
        { status: result.status, orderId: result.orderId, message: result.message },
        { status: 402, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (result.status === "REVIEW") {
      return NextResponse.json(
        { status: result.status, orderId: result.orderId, message: result.message },
        { status: 202, headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json(
      { status: result.status, message: result.message },
      { status: 409, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    console.error("No se pudo procesar el pago Payway", orderId);
    return NextResponse.json(
      { message: "No pudimos procesar el pago con tarjeta. Intentá nuevamente." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
