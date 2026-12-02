import { NextResponse } from "next/server";
import { parseOrderIds, previewBatch } from "@/lib/shipping/bulk-export";
import { shippingAdmin, shippingFailure } from "@/lib/shipping/admin-response";
export async function GET(req: Request) {
  if (!(await shippingAdmin()))
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    const ids = parseOrderIds(
      (new URL(req.url).searchParams.get("ids") || "")
        .split(",")
        .filter(Boolean),
    );
    const result = await previewBatch(ids);
    return NextResponse.json(
      {
        orders: result.preview,
        format: {
          ready: Boolean(result.profile?.confirmed),
          message: result.profile?.confirmed
            ? "Se utilizará el formato verificado de tu cuenta MiCorreo."
            : "Cargá y verificá la plantilla CSV de tu cuenta en Configuración de envíos.",
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return shippingFailure(error);
  }
}
