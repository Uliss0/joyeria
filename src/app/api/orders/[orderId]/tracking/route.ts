import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth/config";
import { refreshOrderTracking } from "@/lib/shipping/tracking";

export const runtime = "nodejs";
export async function POST(
  _: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id)
      return NextResponse.json(
        { message: "Iniciá sesión para consultar el envío." },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    const { orderId } = await params;
    const result = await refreshOrderTracking(orderId, {
      actor: { id: session.user.id, role: session.user.role },
    });
    return NextResponse.json(result.payload, {
      status: result.httpStatus,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json(
      { message: "No pudimos consultar el envío. Intentá nuevamente." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
