import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth/config";
import { getOrderEmailConfigurationStatus } from "@/lib/notifications/orders";
import { getCorreoConfigurationStatus } from "@/lib/shipping/correo-argentino";
import {
  getShippingAutomationStatus,
  runShippingAutomation,
} from "@/lib/shipping/tracking-automation";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST() {
  try {
    const session = await getServerSession(authOptions);
    if (session?.user?.role !== "ADMIN")
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    if (
      !getShippingAutomationStatus().trackingConfigured &&
      !getOrderEmailConfigurationStatus().ready &&
      !getCorreoConfigurationStatus().importsConfigured
    )
      return NextResponse.json(
        {
          message:
            "Configurá el proveedor de mails para reintentar avisos, o una integración API para los pedidos que la utilicen.",
        },
        { status: 503 },
      );
    const result = await runShippingAutomation({ limit: 10, force: true });
    return NextResponse.json(
      {
        result,
        message:
          "Sincronización finalizada. Los pedidos sin novedades conservan su estado y no repiten avisos.",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      {
        message:
          "No pudimos sincronizar los envíos. Reintentá en unos minutos.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
