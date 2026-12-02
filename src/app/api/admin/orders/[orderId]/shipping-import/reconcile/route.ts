import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { shippingAdmin, shippingFailure } from "@/lib/shipping/admin-response";
import { ShippingError } from "@/lib/shipping/settings";
export async function POST(
  req: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const session = await shippingAdmin();
  if (!session)
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    const { orderId } = await params;
    const body = await req.json();
    if (
      body.confirmedPortalChecked !== true ||
      !["imported", "not_imported"].includes(body.resolution) ||
      typeof body.note !== "string" ||
      !body.note.trim() ||
      body.note.length > 2000
    )
      throw new ShippingError(
        "Revisá primero MiCorreo, elegí el resultado y registrá una nota de la comprobación.",
      );
    const tracking =
      typeof body.trackingNumber === "string"
        ? body.trackingNumber.trim().toUpperCase()
        : "";
    if (tracking && !/^[A-Z0-9]{6,40}$/.test(tracking))
      throw new ShippingError("Código de seguimiento inválido.");
    if (
      body.externalShippingId !== undefined &&
      (typeof body.externalShippingId !== "string" ||
        body.externalShippingId.length > 191)
    )
      throw new ShippingError("Referencia externa inválida.");
    await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        select: {
          status: true,
          updatedAt: true,
          shippingWorkflow: true,
          trackingNumber: true,
          shippingImport: true,
        },
      });
      if (!order || !order.shippingImport)
        throw new ShippingError("Importación no encontrada.", 404);
      const entry = order.shippingImport;
      if (
        order.shippingWorkflow !== "api" ||
        !["CONFIRMED", "PROCESSING"].includes(order.status) ||
        (entry.status !== "UNKNOWN" &&
          !(
            entry.status === "PROCESSING" &&
            Date.now() - entry.updatedAt.getTime() >= 90000
          ))
      )
        throw new ShippingError(
          "La importación no admite conciliación en este estado. Actualizá la vista.",
          409,
        );
      if (order.trackingNumber && tracking && order.trackingNumber !== tracking)
        throw new ShippingError(
          "El tracking no coincide con el ya registrado en el pedido.",
          409,
        );
      if (body.resolution === "not_imported" && order.trackingNumber)
        throw new ShippingError(
          "El pedido ya tiene un seguimiento. Revisá el envío existente antes de habilitar otra importación.",
          409,
        );
      const claimed = await tx.order.updateMany({
        where: {
          id: orderId,
          updatedAt: order.updatedAt,
          status: order.status,
          shippingWorkflow: "api",
        },
        data: {
          updatedAt: new Date(),
          ...(body.resolution === "imported" && tracking
            ? { trackingNumber: tracking }
            : {}),
        },
      });
      if (claimed.count !== 1)
        throw new ShippingError("El pedido cambió durante la revisión.", 409);
      const saved = await tx.shippingImport.updateMany({
        where: {
          id: entry.id,
          updatedAt: entry.updatedAt,
          status: entry.status,
        },
        data: {
          status: body.resolution === "imported" ? "IMPORTED" : "FAILED",
          reviewedAt: new Date(),
          reviewedBy: session.user.id,
          reviewNote: body.note.trim(),
          nextAttemptAt: null,
          lastError:
            body.resolution === "imported"
              ? null
              : "El administrador verificó en MiCorreo que no se creó el envío. Puede reintentar explícitamente o elegir CSV.",
          ...(body.resolution === "imported"
            ? {
                importedAt: entry.importedAt || new Date(),
                trackingNumber: tracking || null,
                externalShippingId:
                  body.externalShippingId?.trim() || entry.externalShippingId,
              }
            : {}),
        },
      });
      if (saved.count !== 1)
        throw new ShippingError(
          "Otra operación modificó la importación. Volvé a revisar el portal.",
          409,
        );
    });
    return NextResponse.json(
      {
        message:
          body.resolution === "imported"
            ? "Revisión registrada: el pedido ya existe en MiCorreo y no se volverá a importar."
            : "Revisión registrada. El próximo intento requiere una acción explícita desde el panel.",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return shippingFailure(error);
  }
}
