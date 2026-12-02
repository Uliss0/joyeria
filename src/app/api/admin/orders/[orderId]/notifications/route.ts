import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth/config";
import { prisma } from "@/lib/prisma";
import { dispatchOrderNotifications } from "@/lib/notifications/orders";

async function retryNotifications({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "ADMIN")
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  const { orderId } = await params;
  if (
    !(await prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true },
    }))
  )
    return NextResponse.json(
      { message: "Pedido no encontrado." },
      { status: 404 },
    );
  const result = await dispatchOrderNotifications(orderId);
  return NextResponse.json(
    {
      ...result,
      message: !result.ready
        ? "Los mails están deshabilitados o falta configurar el proveedor seleccionado, remitente y URL pública."
        : result.failed
          ? "Algunos correos requieren revisión. Consultá su estado antes de volver a intentar."
          : "Reintento completado. Los correos ya enviados no se duplican.",
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(
  _: Request,
  context: { params: Promise<{ orderId: string }> },
) {
  try {
    return await retryNotifications(context);
  } catch {
    return NextResponse.json(
      { message: "No se pudieron consultar los avisos. Intentá nuevamente." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
