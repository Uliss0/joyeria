import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { shippingAdmin, shippingFailure } from "@/lib/shipping/admin-response";
import {
  enqueueShippingImport,
  processShippingImport,
} from "@/lib/shipping/imports";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(
  _: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  if (!(await shippingAdmin()))
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    const { orderId } = await params;
    await prisma.$transaction((tx) => enqueueShippingImport(tx, orderId));
    const result = await processShippingImport(orderId, { manual: true });
    const status = ["UNKNOWN", "BUSY", "NOT_QUEUED"].includes(result.status)
      ? 409
      : ["BLOCKED", "FAILED", "UNAVAILABLE"].includes(result.status)
        ? 422
        : 200;
    return NextResponse.json(
      {
        result,
        message:
          result.message ||
          (result.imported
            ? "Registrado en MiCorreo. El pago y el rótulo se gestionan en su portal."
            : "La importación está en curso o pendiente."),
      },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return shippingFailure(error);
  }
}
