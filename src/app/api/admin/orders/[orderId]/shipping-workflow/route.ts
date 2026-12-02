import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { shippingAdmin, shippingFailure } from "@/lib/shipping/admin-response";
import { ShippingError } from "@/lib/shipping/settings";
import { enqueueShippingImport } from "@/lib/shipping/imports";
export async function POST(
  req: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  if (!(await shippingAdmin()))
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    const { orderId } = await params;
    const { workflow } = await req.json();
    if (workflow !== "api" && workflow !== "micorreo_csv")
      throw new ShippingError("Modalidad inválida.");
    await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        select: {
          id: true,
          status: true,
          updatedAt: true,
          shippingWorkflow: true,
          shippingSnapshot: true,
          trackingNumber: true,
          shippingExportedAt: true,
          shippingBatchId: true,
          shippingImport: true,
        },
      });
      if (!order) throw new ShippingError("Pedido no encontrado.", 404);
      if (
        !["CONFIRMED", "PROCESSING"].includes(order.status) ||
        order.trackingNumber ||
        order.shippingExportedAt ||
        order.shippingBatchId ||
        (order.shippingImport &&
          ["PROCESSING", "UNKNOWN", "IMPORTED"].includes(
            order.shippingImport.status,
          ))
      )
        throw new ShippingError(
          "No se puede cambiar la modalidad mientras exista un envío registrado, exportado o de resultado incierto. Revisá MiCorreo antes de crear otro.",
          409,
        );
      const snapshot =
        order.shippingSnapshot &&
        typeof order.shippingSnapshot === "object" &&
        !Array.isArray(order.shippingSnapshot)
          ? order.shippingSnapshot
          : {};
      const changed = await tx.order.updateMany({
        where: {
          id: order.id,
          updatedAt: order.updatedAt,
          status: order.status,
          shippingWorkflow: order.shippingWorkflow,
          trackingNumber: null,
          shippingBatchId: null,
          OR: [
            { shippingImport: { is: null } },
            {
              shippingImport: {
                is: {
                  status: { in: ["PENDING", "BLOCKED", "FAILED", "CANCELLED"] },
                },
              },
            },
          ],
        },
        data: {
          shippingWorkflow: workflow,
          shippingSnapshot: { ...snapshot, workflow },
        },
      });
      if (changed.count !== 1)
        throw new ShippingError("El envío cambió. Actualizá el pedido.", 409);
      if (workflow === "micorreo_csv")
        await tx.shippingImport.updateMany({
          where: { orderId, status: { in: ["PENDING", "BLOCKED", "FAILED"] } },
          data: { status: "CANCELLED", nextAttemptAt: null },
        });
      else {
        await tx.shippingImport.updateMany({
          where: { orderId, status: "CANCELLED" },
          data: { status: "PENDING", lastError: null },
        });
        await enqueueShippingImport(tx, orderId);
      }
    });
    return NextResponse.json(
      {
        workflow,
        message:
          workflow === "api"
            ? "Pedido preparado para importar por API MiCorreo."
            : "Alternativa CSV habilitada. Revisá los datos antes de generar el archivo.",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return shippingFailure(error);
  }
}
