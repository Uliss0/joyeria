import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { OrderStatus, Prisma } from "@prisma/client";
import { authOptions } from "@/lib/auth/config";
import { prisma } from "@/lib/prisma";
import {
  dispatchOrderNotifications,
  enqueueOrderNotification,
} from "@/lib/notifications/orders";
import { readOrderInsurance } from "@/lib/shipping/insurance-view";
import { enqueueShippingImport } from "@/lib/shipping/imports";

class AdminOrderError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function assertAdminSession() {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.role !== "ADMIN") {
    return null;
  }

  return session;
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const session = await assertAdminSession();
  if (!session) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const { orderId } = await params;
  const body = await req.json().catch(() => null);
  const status = body?.status as OrderStatus | undefined;
  const trackingNumber =
    typeof body?.trackingNumber === "string"
      ? body.trackingNumber.trim().toUpperCase()
      : undefined;
  const insuranceConfirmed = body?.insuranceConfirmed;
  const insuranceReference =
    typeof body?.insuranceReference === "string"
      ? body.insuranceReference.trim()
      : undefined;
  if (
    (insuranceConfirmed !== undefined &&
      typeof insuranceConfirmed !== "boolean") ||
    (body?.insuranceReference !== undefined &&
      (insuranceReference === undefined || insuranceReference.length > 191))
  )
    return NextResponse.json(
      { message: "La confirmación de Valor Declarado es inválida." },
      { status: 400 },
    );

  if (
    body?.trackingNumber !== undefined &&
    typeof body.trackingNumber !== "string"
  ) {
    return NextResponse.json(
      { message: "El código de seguimiento es inválido." },
      { status: 400 },
    );
  }
  if (trackingNumber && !/^[A-Z0-9]{6,40}$/.test(trackingNumber)) {
    return NextResponse.json(
      {
        message:
          "El seguimiento debe contener entre 6 y 40 letras o números, sin espacios ni guiones.",
      },
      { status: 400 },
    );
  }

  if (!status) {
    return NextResponse.json(
      { message: "Debes indicar un estado válido." },
      { status: 400 },
    );
  }

  if (!Object.values(OrderStatus).includes(status)) {
    return NextResponse.json({ message: "Estado inválido." }, { status: 400 });
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const current = await tx.order.findUnique({
        where: { id: orderId },
        select: {
          status: true,
          paymentMethod: true,
          modoPayment: { select: { status: true, environment: true } },
          paywayPayment: { select: { status: true, environment: true } },
          trackingNumber: true,
          shippedAt: true,
          deliveredAt: true,
          shippingSnapshot: true,
          updatedAt: true,
          shippingImport: { select: { status: true } },
        },
      });
      if (!current) throw new AdminOrderError("Pedido no encontrado.", 404);
      if (
        current.paymentMethod === "MODO" &&
        (current.modoPayment?.status !== "ACCEPTED" ||
          current.modoPayment.environment !== "production" ||
          status === "PENDING")
      ) {
        throw new AdminOrderError("El estado de este pedido depende de la confirmación de MODO.", 409);
      }
      if (
        current.paymentMethod === "PAYWAY" &&
        (current.paywayPayment?.status !== "APPROVED" ||
          current.paywayPayment.environment !== "production" ||
          status === "PENDING")
      ) {
        throw new AdminOrderError("El estado de este pedido depende de la confirmación de Payway.", 409);
      }
      if (
        current.shippingImport &&
        ["PROCESSING", "UNKNOWN"].includes(current.shippingImport.status) &&
        ["CANCELLED", "REFUNDED", "SHIPPED", "DELIVERED"].includes(status)
      )
        throw new AdminOrderError(
          "Revisá y conciliá la importación de MiCorreo antes de cancelar o despachar este pedido.",
          409,
        );

      const nextTracking =
        trackingNumber === undefined
          ? current.trackingNumber
          : trackingNumber || null;
      const insurance = readOrderInsurance(current.shippingSnapshot);
      const codeChanged = nextTracking !== current.trackingNumber;
      const snapshot =
        current.shippingSnapshot &&
        typeof current.shippingSnapshot === "object" &&
        !Array.isArray(current.shippingSnapshot)
          ? current.shippingSnapshot
          : null;
      let nextSnapshot: Prisma.InputJsonObject | undefined;
      let coverageConfirmed =
        insurance?.status === "CONFIRMED" &&
        insurance.trackingNumber === nextTracking &&
        !codeChanged;
      if (insurance?.selected) {
        if (insuranceConfirmed === true) {
          if (!nextTracking || !insuranceReference)
            throw new AdminOrderError(
              "Para registrar Valor Declarado, cargá el seguimiento y la referencia del comprobante de contratación.",
              400,
            );
          if (!coverageConfirmed || insurance.reference !== insuranceReference)
            nextSnapshot = {
              ...snapshot,
              insurance: {
                ...insurance,
                status: "CONFIRMED",
                trackingNumber: nextTracking,
                reference: insuranceReference,
                confirmedAt: new Date().toISOString(),
                confirmedBy: session.user.id,
              },
            };
          coverageConfirmed = true;
        } else if (codeChanged || insuranceConfirmed === false) {
          nextSnapshot = {
            ...snapshot,
            insurance: {
              ...insurance,
              status: "PENDING",
              trackingNumber: null,
              reference: null,
              confirmedAt: null,
              confirmedBy: null,
            },
          };
          coverageConfirmed = false;
        }
        if (
          (status === "SHIPPED" || status === "DELIVERED") &&
          !coverageConfirmed
        )
          throw new AdminOrderError(
            "Registrá la contratación de Valor Declarado para este seguimiento antes de despachar el pedido.",
            409,
          );
      } else if (insuranceConfirmed === true)
        throw new AdminOrderError(
          "Este pedido no tiene Valor Declarado seleccionado.",
          400,
        );
      if ((status === "SHIPPED" || status === "DELIVERED") && !nextTracking) {
        throw new AdminOrderError(
          "Cargá el código de Correo Argentino antes de registrar el despacho o la entrega.",
          400,
        );
      }

      const claimed = await tx.order.updateMany({
        where: {
          id: orderId,
          status: current.status,
          updatedAt: current.updatedAt,
          trackingNumber: current.trackingNumber,
          shippedAt: current.shippedAt,
          deliveredAt: current.deliveredAt,
          ...(["CANCELLED", "REFUNDED", "SHIPPED", "DELIVERED"].includes(status)
            ? {
                OR: [
                  { shippingImport: { is: null } },
                  {
                    shippingImport: {
                      is: { status: { notIn: ["PROCESSING", "UNKNOWN"] } },
                    },
                  },
                ],
              }
            : {}),
        },
        data: {
          status,
          trackingNumber: nextTracking,
          ...(nextSnapshot ? { shippingSnapshot: nextSnapshot } : {}),
          ...(codeChanged
            ? {
                trackingSnapshot: Prisma.DbNull,
                trackingCheckedAt: null,
                trackingAttemptedAt: null,
                trackingLastError: null,
                trackingCompletedAt: null,
              }
            : {}),
          shippedAt:
            (status === "SHIPPED" || status === "DELIVERED") &&
            !current.shippedAt
              ? new Date()
              : undefined,
          deliveredAt:
            status === "DELIVERED" && !current.deliveredAt
              ? new Date()
              : undefined,
        },
      });
      if (claimed.count !== 1)
        throw new AdminOrderError(
          "El pedido cambió mientras lo actualizabas. Actualizá la vista y revisá su estado.",
          409,
        );
      const order = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        select: {
          id: true,
          status: true,
          trackingNumber: true,
          shippedAt: true,
          deliveredAt: true,
          shippingSnapshot: true,
        },
      });
      if (
        ["CONFIRMED", "SHIPPED", "DELIVERED"].includes(status) &&
        (current.status !== status ||
          (status === "SHIPPED" && nextTracking !== current.trackingNumber))
      ) {
        const type = status as "CONFIRMED" | "SHIPPED" | "DELIVERED";
        await enqueueOrderNotification(
          tx,
          orderId,
          type,
          `${orderId}:${type.toLowerCase()}${type === "SHIPPED" ? `:${nextTracking}` : ""}`,
        );
      }
      if (["CONFIRMED", "PROCESSING"].includes(status))
        await enqueueShippingImport(tx, orderId);
      return {
        order,
        warning:
          current.shippingImport?.status === "IMPORTED" &&
          ["CANCELLED", "REFUNDED"].includes(status)
            ? "Cambio operativo registrado. Revisá y anulá el envío en MiCorreo por separado; este panel no cancela la orden postal."
            : undefined,
      };
    });

    const email = await dispatchOrderNotifications(orderId);

    return NextResponse.json({
      order: {
        ...result.order,
        shippedAt: result.order.shippedAt?.toISOString() ?? null,
        deliveredAt: result.order.deliveredAt?.toISOString() ?? null,
      },
      ...(result.warning ? { warning: result.warning } : {}),
      email,
    });
  } catch (error) {
    if (error instanceof AdminOrderError)
      return NextResponse.json(
        { message: error.message },
        { status: error.status },
      );
    console.error("PATCH /api/admin/orders/[orderId] error", error);
    return NextResponse.json(
      { message: "No se pudo actualizar el pedido." },
      { status: 500 },
    );
  }
}
