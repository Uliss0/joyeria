import { NextResponse } from "next/server";
import { getModoConfig } from "@/lib/payments/modo-client";
import { reconcileDueModoPayments } from "@/lib/payments/modo-orders";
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
    const config = getModoConfig();
    const [result, modo] = await Promise.all([
      runShippingAutomation({
        limit: rawLimit === null ? undefined : Number(rawLimit),
      }),
      config ? reconcileDueModoPayments(config) : null,
    ]);
    return NextResponse.json(modo ? { ...result, modo } : result, {
      headers: { "Cache-Control": "no-store" },
    });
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
