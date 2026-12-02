import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseOrderIds, createShippingBatch } from "@/lib/shipping/bulk-export";
import { shippingAdmin, shippingFailure } from "@/lib/shipping/admin-response";
import { ShippingError } from "@/lib/shipping/settings";
export async function GET() {
  if (!(await shippingAdmin()))
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    const batches = await prisma.shippingBatch.findMany({
      take: 30,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        filename: true,
        status: true,
        orderNumbers: true,
        createdAt: true,
      },
    });
    return NextResponse.json(
      {
        batches: batches.map((batch) => ({
          ...batch,
          createdAt: batch.createdAt.toISOString(),
          orderCount: Array.isArray(batch.orderNumbers)
            ? batch.orderNumbers.length
            : 0,
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return shippingFailure(error);
  }
}
export async function POST(req: Request) {
  const session = await shippingAdmin();
  if (!session)
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    const body = await req.json();
    if (
      body.confirmReexport !== undefined &&
      typeof body.confirmReexport !== "boolean"
    )
      throw new ShippingError("Confirmación de reexportación inválida.");
    const result = await createShippingBatch(
      parseOrderIds(body.orderIds),
      session.user.id!,
      body.confirmReexport === true,
    );
    if (result.issues)
      return NextResponse.json(
        {
          message: "Completá los datos de preparación antes de exportar.",
          issues: result.issues,
        },
        { status: 422 },
      );
    return NextResponse.json(
      {
        batch: result.batch,
        downloadUrl: `/api/admin/shipping/batches/${result.batch!.id}/download`,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return shippingFailure(error);
  }
}
