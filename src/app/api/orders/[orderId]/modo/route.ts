import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth/config";
import { getEnabledModoConfig } from "@/lib/payments/modo-client";
import { startModoPayment } from "@/lib/payments/modo-orders";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function POST(
  _: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id)
    return NextResponse.json(
      { message: "Iniciá sesión para pagar." },
      { status: 401 },
    );

  const config = getEnabledModoConfig();
  if (!config)
    return NextResponse.json(
      { message: "MODO no está disponible en este momento." },
      { status: 503 },
    );

  const { orderId } = await params;
  try {
    const order = await prisma.order.findFirst({
      where: { id: orderId, userId: session.user.id, paymentMethod: "MODO" },
      select: { id: true },
    });
    if (!order)
      return NextResponse.json(
        { message: "Pedido no encontrado." },
        { status: 404 },
      );

    const url = await startModoPayment(config, order.id);
    if (!url) {
      return NextResponse.json(
        {
          message:
            "El pago no está disponible para este pedido. Actualizá su estado.",
        },
        { status: 409 },
      );
    }
    return NextResponse.json(
      { url },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    console.error("No se pudo continuar el pago MODO", orderId);
    return NextResponse.json(
      { message: "No pudimos abrir MODO. Volvé a intentar." },
      { status: 503 },
    );
  }
}
