import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  BULK_ORDER_SELECT,
  parsePreparation,
  getOrderPreparation,
  preparationIssues,
} from "@/lib/shipping/bulk-export";
import { shippingAdmin, shippingFailure } from "@/lib/shipping/admin-response";
import { ShippingError, getShippingSettings } from "@/lib/shipping/settings";
import { enqueueShippingImport } from "@/lib/shipping/imports";

export async function GET(
  _: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  if (!(await shippingAdmin()))
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    const { orderId } = await params;
    const [order, settings] = await Promise.all([
      prisma.order.findUnique({
        where: { id: orderId },
        select: BULK_ORDER_SELECT,
      }),
      getShippingSettings(),
    ]);
    if (!order) throw new ShippingError("Pedido no encontrado.", 404);
    const preparation = getOrderPreparation(order, settings);
    return NextResponse.json(
      {
        orderNumber: order.orderNumber,
        preparation,
        issues: preparationIssues(preparation),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return shippingFailure(error);
  }
}
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  if (!(await shippingAdmin()))
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    const { orderId } = await params;
    const body = await req.json();
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        ...BULK_ORDER_SELECT,
        shippingImport: { select: { status: true } },
      },
    });
    if (!order) throw new ShippingError("Pedido no encontrado.", 404);
    if (
      !["CONFIRMED", "PROCESSING"].includes(order.status) ||
      order.trackingNumber ||
      (order.shippingImport &&
        ["PROCESSING", "UNKNOWN", "IMPORTED"].includes(
          order.shippingImport.status,
        ))
    )
      throw new ShippingError(
        "Este pedido no está disponible para modificar su envío. Revisá primero la importación existente en MiCorreo.",
        409,
      );
    const preparation = parsePreparation(body, order);
    if (
      order.shippingWorkflow === "api" &&
      preparation.streetNumber.length > 30
    )
      throw new ShippingError(
        "Ingresá hasta 30 caracteres para la altura de la dirección.",
        422,
      );
    if (
      order.shippingWorkflow === "api" &&
      [
        preparation.recipientName,
        preparation.streetName,
        preparation.city,
      ].some((value) => value.length > 191)
    )
      throw new ShippingError(
        "El nombre, la calle y la localidad admiten hasta 191 caracteres cada uno.",
        422,
      );
    if (
      order.shippingWorkflow === "api" &&
      (preparation.floor.length > 3 ||
        preparation.apartment.length > 3 ||
        preparation.weightGrams! > 25000 ||
        [
          preparation.heightCm!,
          preparation.widthCm!,
          preparation.lengthCm!,
        ].some((side) => side > 150))
    )
      throw new ShippingError(
        "Revisá el paquete API (máximo local 25 kg y 150 cm por lado) y el piso/departamento (hasta 3 caracteres).",
        422,
      );
    const changed = await prisma.$transaction(async (tx) => {
      const result = await tx.order.updateMany({
        where: {
          id: order.id,
          updatedAt: order.updatedAt,
          status: order.status,
          shippingWorkflow: order.shippingWorkflow,
          trackingNumber: null,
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
          shippingWorkflow: order.shippingWorkflow ?? "micorreo_csv",
          shippingPreparation: { ...preparation },
        },
      });
      if (result.count !== 1) return result;
      if (order.shippingWorkflow === "api") {
        await tx.shippingImport.updateMany({
          where: { orderId, status: { in: ["BLOCKED", "FAILED"] } },
          data: { status: "PENDING", nextAttemptAt: null, lastError: null },
        });
        await enqueueShippingImport(tx, orderId);
      }
      return result;
    });
    if (changed.count !== 1)
      throw new ShippingError(
        "El pedido cambió. Actualizá la vista antes de guardar.",
        409,
      );
    return NextResponse.json(
      { orderId, preparation },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return shippingFailure(error);
  }
}
