import { after, NextResponse } from "next/server";
import { dispatchOrderNotifications } from "@/lib/notifications/orders";
import {
  isModoEnvironment,
  verifyModoNotification,
} from "@/lib/payments/modo-client";
import { applyModoNotification } from "@/lib/payments/modo-orders";

export const runtime = "nodejs";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ environment: string }> },
) {
  const { environment } = await params;
  if (!isModoEnvironment(environment)) {
    return NextResponse.json({ ok: false }, { status: 404 });
  }

  try {
    const notification = await verifyModoNotification(
      environment,
      await req.json().catch(() => null),
    );
    if (!notification) return NextResponse.json({ ok: false }, { status: 400 });

    const confirmedOrderId = await applyModoNotification(
      environment,
      notification,
    );
    if (confirmedOrderId) {
      after(() =>
        dispatchOrderNotifications(confirmedOrderId).then(() => undefined),
      );
    }
    return NextResponse.json({ ok: true });
  } catch {
    console.error("No se pudo procesar una notificación de MODO", environment);
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
