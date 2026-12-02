import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth/config";
import { prisma } from "@/lib/prisma";
import {
  getShippingSettings,
  validateShippingConfig,
  ShippingError,
} from "@/lib/shipping/settings";
import { getCorreoConfigurationStatus } from "@/lib/shipping/correo-argentino";
import { getShippingAutomationStatus } from "@/lib/shipping/tracking-automation";
import { getOrderEmailConfigurationStatus } from "@/lib/notifications/orders";

async function isAdmin() {
  return (await getServerSession(authOptions))?.user?.role === "ADMIN";
}
export async function GET() {
  if (!(await isAdmin()))
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(
      {
        config: await getShippingSettings(),
        connection: getCorreoConfigurationStatus(),
        automation: {
          ...getShippingAutomationStatus(),
          configured:
            getShippingAutomationStatus().cronConfigured &&
            getShippingAutomationStatus().trackingConfigured,
        },
        email: getOrderEmailConfigurationStatus(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { message: "No se pudo leer la configuración de envíos." },
      { status: 503 },
    );
  }
}
export async function PUT(req: Request) {
  if (!(await isAdmin()))
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    const config = validateShippingConfig(await req.json());
    if (
      config.mode === "correo" &&
      !getCorreoConfigurationStatus().ratesConfigured
    )
      throw new ShippingError(
        "Faltan habilitar las credenciales de Correo Argentino en el servidor.",
      );
    await prisma.shippingSettings.upsert({
      where: { id: "default" },
      create: {
        id: "default",
        config: { ...config, insurance: { ...config.insurance } },
      },
      update: { config: { ...config, insurance: { ...config.insurance } } },
    });
    return NextResponse.json(
      { config },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof ShippingError)
      return NextResponse.json(
        { message: error.message },
        { status: error.status },
      );
    return NextResponse.json(
      { message: "No se pudo guardar la configuración." },
      { status: 400 },
    );
  }
}
