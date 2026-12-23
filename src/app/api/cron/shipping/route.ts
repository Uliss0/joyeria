import { NextResponse } from "next/server";
import { getModoConfig } from "@/lib/payments/modo-client";
import { reconcileDueModoPayments } from "@/lib/payments/modo-orders";
import { getPaywayConfig } from "@/lib/payments/payway-client";
import { reconcileDuePaywayPayments } from "@/lib/payments/payway-orders";
import {
  isAuthorizedShippingCron,
  runShippingAutomation,
} from "@/lib/shipping/tracking-automation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function synchronize(req: Request) {
  if (!isAuthorizedShippingCron(req))
    return NextResponse.json(
      { message: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  try {
    const rawLimit = new URL(req.url).searchParams.get("limit");
    const modoConfig = getModoConfig();
    const paywayConfig = getPaywayConfig();
    // Reconcile pending/uncertain online payments first so newly confirmed orders
    // immediately get their confirmation email & MiCorreo import in this same pass.
    const [modo, payway] = await Promise.all([
      modoConfig ? reconcileDueModoPayments(modoConfig) : null,
      paywayConfig ? reconcileDuePaywayPayments(paywayConfig) : null,
    ]);
    const result = await runShippingAutomation({
      limit: rawLimit === null ? undefined : Number(rawLimit),
    });
    return NextResponse.json(
      {
        ...result,
        ...(modo ? { modo } : {}),
        ...(payway ? { payway } : {}),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      {
        message:
          "No se pudo completar la sincronización de envíos. Reintentá en la próxima ejecución.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export const GET = synchronize;
export const POST = synchronize;
