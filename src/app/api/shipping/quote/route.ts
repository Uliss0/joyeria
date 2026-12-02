import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { Prisma } from "@prisma/client";
import { authOptions } from "@/lib/auth/config";
import { prisma } from "@/lib/prisma";
import { resolveShippingQuote } from "@/lib/shipping/quote";
import { normalizePostalCode, ShippingError } from "@/lib/shipping/settings";

export const runtime = "nodejs";
export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id)
      return NextResponse.json(
        { message: "Iniciá sesión para cotizar el envío." },
        { status: 401 },
      );
    const body = await req.json();
    const zipCode = normalizePostalCode(body?.zipCode);
    if (body.insuranceSelected !== undefined && typeof body.insuranceSelected !== "boolean") throw new ShippingError("La selección de Valor Declarado es inválida.");
    if (
      !Array.isArray(body?.items) ||
      !body.items.length ||
      body.items.length > 100
    )
      throw new ShippingError("Carrito inválido.");
    const grouped = new Map<string, number>();
    for (const item of body.items) {
      if (
        !item ||
        typeof item.productId !== "string" ||
        item.productId.length > 191 ||
        !Number.isSafeInteger(item.quantity) ||
        item.quantity < 1 ||
        item.quantity > 1000
      )
        throw new ShippingError("Productos o cantidades inválidos.");
      grouped.set(
        item.productId,
        (grouped.get(item.productId) ?? 0) + item.quantity,
      );
    }
    const products = await prisma.product.findMany({
      where: { id: { in: [...grouped.keys()] }, isActive: true },
      select: { id: true, price: true },
    });
    if (products.length !== grouped.size)
      throw new ShippingError("Un producto ya no está disponible.", 409);
    let subtotal = new Prisma.Decimal(0);
    for (const product of products) {
      const quantity = grouped.get(product.id)!;
      if (product.price.isNegative() || product.price.decimalPlaces() > 2)
        throw new ShippingError(
          "No se pudo calcular el importe del carrito.",
          409,
        );
      // A previous successful checkout may already have reserved these units.
      // Keep quoting possible after a lost response so its idempotent retry can
      // recover the order. Availability is checked atomically on confirmation.
      subtotal = subtotal.plus(product.price.mul(quantity));
    }
    const quote = await resolveShippingQuote({
      zipCode,
      subtotal: subtotal.toNumber(),
      itemCount: [...grouped.values()].reduce(
        (sum, quantity) => sum + quantity,
        0,
      ),
      insuranceSelected: body.insuranceSelected === true,
    });
    return NextResponse.json(
      { quote },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof ShippingError)
      return NextResponse.json(
        { message: error.message },
        { status: error.status },
      );
    if (error instanceof SyntaxError)
      return NextResponse.json(
        { message: "Solicitud inválida." },
        { status: 400 },
      );
    return NextResponse.json(
      { message: "No se pudo calcular el envío." },
      { status: 503 },
    );
  }
}
