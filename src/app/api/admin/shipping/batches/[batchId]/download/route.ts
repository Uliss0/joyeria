import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { shippingAdmin, shippingFailure } from "@/lib/shipping/admin-response";
export const runtime = "nodejs";
export async function GET(
  _: Request,
  { params }: { params: Promise<{ batchId: string }> },
) {
  if (!(await shippingAdmin()))
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    const { batchId } = await params;
    const batch = await prisma.shippingBatch.findUnique({
      where: { id: batchId },
      select: { csvContent: true, filename: true },
    });
    if (!batch)
      return NextResponse.json(
        { message: "Lote no encontrado." },
        { status: 404 },
      );
    return new Response(batch.csvContent, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${batch.filename.replace(/[^a-zA-Z0-9._-]/g, "_")}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return shippingFailure(error);
  }
}
