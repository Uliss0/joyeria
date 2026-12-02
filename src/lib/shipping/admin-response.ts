import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth/config";
import { ShippingError } from "./settings";

export async function shippingAdmin() {
  const session = await getServerSession(authOptions);
  return session?.user?.role === "ADMIN" && session.user.id ? session : null;
}
export function shippingFailure(error: unknown) {
  if (error instanceof ShippingError)
    return NextResponse.json(
      { message: error.message },
      { status: error.status, headers: { "Cache-Control": "no-store" } },
    );
  if (error instanceof SyntaxError)
    return NextResponse.json(
      { message: "Solicitud inválida." },
      { status: 400 },
    );
  return NextResponse.json(
    { message: "No se pudo completar la operación de envíos." },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}
