import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { AddressType, Prisma } from "@prisma/client";
import { authOptions } from "@/lib/auth/config";
import { prisma } from "@/lib/prisma";
import {
  getEnabledModoConfig,
  type ModoConfig,
} from "@/lib/payments/modo-client";
import {
  MODO_MAXIMUM,
  MODO_MINIMUM,
  newModoPayment,
  startModoPayment,
} from "@/lib/payments/modo-orders";
import { getEnabledPaywayConfig } from "@/lib/payments/payway-client";
import {
  newPaywayPayment,
  PAYWAY_MAXIMUM,
  PAYWAY_MINIMUM,
} from "@/lib/payments/payway-orders";
import { resolveShippingQuote } from "@/lib/shipping/quote";
import { normalizePostalCode, ShippingError } from "@/lib/shipping/settings";
import { provinceCode } from "@/lib/shipping/bulk-export";
import {
  enqueueOrderNotification,
  dispatchOrderNotifications,
} from "@/lib/notifications/orders";
import {
  buildOrderNumber,
  PAYMENT_METHOD_OPTIONS,
  type PaymentMethodValue,
} from "@/lib/orders";

export const runtime = "nodejs";

const orderSelect = {
  id: true,
  orderNumber: true,
  status: true,
  total: true,
  paymentMethod: true,
  contactEmail: true,
  shippingMethod: true,
  shipping: true,
  shippingSnapshot: true,
  shippingWorkflow: true,
  trackingNumber: true,
  createdAt: true,
  shippingAddress: {
    select: {
      firstName: true,
      lastName: true,
      city: true,
      state: true,
      zipCode: true,
    },
  },
  items: {
    select: {
      id: true,
      productId: true,
      quantity: true,
      price: true,
      product: {
        select: {
          name: true,
          slug: true,
          images: {
            where: { isMain: true },
            orderBy: [{ isMain: "desc" }, { order: "asc" }],
            take: 1,
            select: { url: true },
          },
        },
      },
    },
  },
} satisfies Prisma.OrderSelect;

type CheckoutOrder = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;
const replaySelect = {
  ...orderSelect,
  userId: true,
  checkoutRequestHash: true,
} satisfies Prisma.OrderSelect;
type ReplayOrder = Prisma.OrderGetPayload<{ select: typeof replaySelect }>;
type CheckoutReplay = {
  key: string;
  requestHash: string;
  userId: string;
  method: PaymentMethodValue;
};
type OrderItemInput = {
  productId: string;
  quantity: number;
  variants: Record<string, string>;
};

class CheckoutError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

function formatOrderResponse(order: CheckoutOrder) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    total: Number(order.total),
    paymentMethod: order.paymentMethod,
    contactEmail: order.contactEmail,
    shippingMethod: order.shippingMethod,
    shipping: Number(order.shipping),
    shippingSnapshot: order.shippingSnapshot,
    shippingWorkflow: order.shippingWorkflow ?? "micorreo_csv",
    trackingNumber: order.trackingNumber || null,
    createdAt: order.createdAt.toISOString(),
    shippingAddress: order.shippingAddress,
    items: order.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      name: item.product.name,
      slug: item.product.slug,
      image: item.product.images[0]?.url ?? null,
      quantity: item.quantity,
      price: Number(item.price),
    })),
  };
}

async function orderCheckout(orderId: string, modo: ModoConfig | null) {
  if (!modo) return null;
  try {
    const url = await startModoPayment(modo, orderId);
    return url ? { url } : null;
  } catch {
    console.error("No se pudo iniciar el pago MODO", orderId);
    return null;
  }
}

async function replayResponse(order: ReplayOrder, replay: CheckoutReplay) {
  if (
    order.userId !== replay.userId ||
    order.checkoutRequestHash !== replay.requestHash ||
    order.paymentMethod !== replay.method
  ) {
    throw new CheckoutError(
      "La solicitud de pago ya corresponde a otro pedido.",
      409,
    );
  }
  // Recover an email left pending if the previous process stopped after commit.
  // Dispatch claims are idempotent and delivery failures never undo the order.
  await dispatchOrderNotifications(order.id);
  const checkout =
    order.status === "PENDING" && order.paymentMethod === "MODO"
      ? await orderCheckout(order.id, getEnabledModoConfig())
      : null;
  return NextResponse.json(
    { order: formatOrderResponse(order), checkout },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id)
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    const orders = await prisma.order.findMany({
      where: { userId: session.user.id },
      orderBy: { createdAt: "desc" },
      select: orderSelect,
    });
    return NextResponse.json(
      { orders: orders.map(formatOrderResponse) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("GET /api/orders error", error);
    return NextResponse.json(
      { message: "No se pudieron cargar los pedidos." },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  let replay: CheckoutReplay | null = null;
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id)
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    const body = await req.json();
    const shipping = body?.shippingData;
    const method = body?.paymentData?.paymentMethod as PaymentMethodValue;
    if (!PAYMENT_METHOD_OPTIONS.includes(method))
      throw new CheckoutError("Selecciona un método de pago válido.");
    const modo = method === "MODO" ? getEnabledModoConfig() : null;
    if (method === "MODO" && !modo)
      throw new CheckoutError("MODO no está disponible en este momento.", 503);
    const payway = method === "PAYWAY" ? getEnabledPaywayConfig() : null;
    if (method === "PAYWAY" && !payway)
      throw new CheckoutError(
        "El pago con tarjeta Payway no está disponible en este momento.",
        503,
      );
    const requiredShipping = [
      "firstName",
      "lastName",
      "address1",
      "city",
      "state",
      "zipCode",
      "email",
    ];
    if (
      !shipping ||
      requiredShipping.some(
        (key) =>
          typeof shipping[key] !== "string" ||
          !shipping[key].trim() ||
          shipping[key].length > (key === "email" ? 254 : 191),
      )
    ) {
      throw new CheckoutError("Faltan datos de envío o son inválidos.");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(shipping.email.trim())) {
      throw new CheckoutError("El email de contacto es inválido.");
    }
    for (const key of ["address2", "phone", "company"]) {
      if (
        shipping[key] !== undefined &&
        (typeof shipping[key] !== "string" || shipping[key].length > 191)
      )
        throw new CheckoutError("Los datos de envío son inválidos.");
    }
    if (!["standard", "express"].includes(shipping.shippingMethod))
      throw new CheckoutError("Seleccioná un envío válido.");
    shipping.zipCode = normalizePostalCode(shipping.zipCode);
    for (const key of ["streetName", "streetNumber", "floor", "apartment"]) {
      if (
        shipping[key] !== undefined &&
        (typeof shipping[key] !== "string" || shipping[key].length > 191)
      )
        throw new CheckoutError("Los datos del domicilio son inválidos.");
    }
    if (
      shipping.insuranceSelected !== undefined &&
      typeof shipping.insuranceSelected !== "boolean"
    )
      throw new CheckoutError("La selección de Valor Declarado es inválida.");
    if (
      !Array.isArray(body.items) ||
      !body.items.length ||
      body.items.length > 100
    )
      throw new CheckoutError(
        "El carrito no puede estar vacío y admite hasta 100 productos.",
      );
    const items: OrderItemInput[] = body.items.map((item: OrderItemInput) => {
      if (
        !item ||
        typeof item.productId !== "string" ||
        !item.productId.trim() ||
        !Number.isSafeInteger(item.quantity) ||
        item.quantity < 1 ||
        item.quantity > 1000
      )
        throw new CheckoutError(
          "Hay productos o cantidades inválidas en el carrito.",
        );
      const variants = item.variants ?? {};
      if (
        typeof variants !== "object" ||
        Array.isArray(variants) ||
        Object.entries(variants).some(
          ([key, value]) =>
            key.length > 100 || typeof value !== "string" || value.length > 100,
        )
      )
        throw new CheckoutError("Las opciones del producto son inválidas.");
      return {
        productId: item.productId.trim(),
        quantity: item.quantity,
        variants: Object.fromEntries(
          Object.entries(variants).sort(([a], [b]) => a.localeCompare(b)),
        ),
      };
    });
    if (
      body.expectedTotal !== undefined &&
      (typeof body.expectedTotal !== "number" ||
        !Number.isFinite(body.expectedTotal) ||
        body.expectedTotal <= 0)
    ) {
      throw new CheckoutError(
        "El precio o total cambió. Revisá el carrito antes de confirmar.",
        409,
      );
    }

    {
      const key = body.idempotencyKey;
      if (
        typeof key !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          key,
        )
      )
        throw new CheckoutError(
          "La referencia de la solicitud de pago es inválida.",
        );
      const normalizedShipping = Object.fromEntries(
        [
          ...requiredShipping,
          "address2",
          "phone",
          "company",
          "shippingMethod",
        ].map((key) => [key, shipping[key] || ""]),
      );
      const requestHash = createHash("sha256")
        .update(
          JSON.stringify({
            paymentMethod: method,
            expectedTotal: body.expectedTotal,
            shipping: normalizedShipping,
            ...(shipping.streetName || shipping.streetNumber
              ? {
                  structuredAddress: {
                    streetName: shipping.streetName?.trim() || "",
                    streetNumber: shipping.streetNumber?.trim() || "",
                    floor: shipping.floor?.trim() || "",
                    apartment: shipping.apartment?.trim() || "",
                  },
                }
              : {}),
            ...(shipping.insuranceSelected === true
              ? { insuranceSelected: true }
              : {}),
            saveAddress: Boolean(shipping.saveAddress),
            items: [...items].sort((a, b) =>
              JSON.stringify(a).localeCompare(JSON.stringify(b)),
            ),
          }),
        )
        .digest("hex");
      replay = { key, requestHash, userId: session.user.id, method };
      const existing = await prisma.order.findUnique({
        where: { checkoutKey: key },
        select: replaySelect,
      });
      if (existing) {
        return await replayResponse(existing, replay);
      }
    }

    const grouped = new Map<string, number>();
    for (const item of items)
      grouped.set(
        item.productId,
        (grouped.get(item.productId) ?? 0) + item.quantity,
      );
    const products = await prisma.product.findMany({
      where: { id: { in: [...grouped.keys()] }, isActive: true },
      select: {
        id: true,
        name: true,
        price: true,
        stock: true,
        variants: {
          select: {
            id: true,
            name: true,
            value: true,
            stock: true,
            price: true,
          },
        },
      },
    });
    const productMap = new Map(
      products.map((product) => [product.id, product]),
    );
    let subtotal = new Prisma.Decimal(0);
    for (const [id, quantity] of grouped) {
      const product = productMap.get(id);
      if (!product)
        throw new CheckoutError(
          "Uno de los productos del carrito ya no está disponible.",
        );
      if (product.stock < quantity)
        throw new CheckoutError(
          `Sin stock suficiente para ${product.name}.`,
          409,
        );
      if (product.price.isNegative() || product.price.decimalPlaces() > 2)
        throw new CheckoutError("No se pudo calcular el importe del pedido.");
      subtotal = subtotal.plus(product.price.mul(quantity));
    }
    const variantReservations = new Map<
      string,
      { variantId: string; quantity: number; price: Prisma.Decimal | null }
    >();
    {
      for (const item of items) {
        const product = productMap.get(item.productId)!;
        const groups = [
          ...new Set(product.variants.map((variant) => variant.name)),
        ];
        if (
          Object.keys(item.variants).length !== groups.length ||
          groups.some((name) => !item.variants[name])
        ) {
          throw new CheckoutError(
            `Seleccioná las opciones disponibles de ${product.name}.`,
          );
        }
        for (const [name, value] of Object.entries(item.variants)) {
          const variant = product.variants.find(
            (candidate) => candidate.name === name && candidate.value === value,
          );
          if (!variant)
            throw new CheckoutError(
              `Una opción de ${product.name} ya no está disponible.`,
            );
          // The current catalogue displays the base price. Never charge an undisclosed variant surcharge.
          if (variant.price !== null && !variant.price.equals(product.price)) {
            throw new CheckoutError(
              `El precio de la opción elegida para ${product.name} requiere actualización. Contactanos antes de pagar.`,
              409,
            );
          }
          if (variant.stock !== null) {
            const quantity =
              (variantReservations.get(variant.id)?.quantity ?? 0) +
              item.quantity;
            if (quantity > variant.stock)
              throw new CheckoutError(
                `Sin stock suficiente para ${product.name}, ${name}: ${value}.`,
                409,
              );
            variantReservations.set(variant.id, {
              variantId: variant.id,
              quantity,
              price: variant.price,
            });
          }
        }
      }
    }
    const quote = await resolveShippingQuote({
      zipCode: shipping.zipCode,
      subtotal: subtotal.toNumber(),
      itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
      insuranceSelected: shipping.insuranceSelected === true,
    });
    const shippingOption = quote.options.find(
      (option) => option.method === shipping.shippingMethod,
    );
    let structuredPreparation: Prisma.InputJsonObject | undefined;
    if (quote.workflow === "api") {
      if (!shipping.streetName?.trim() || !shipping.streetNumber?.trim())
        throw new CheckoutError(
          "Volvé a Dirección y completá calle y altura para el envío de MiCorreo.",
          409,
        );
      if (shipping.streetNumber.trim().length > 30)
        throw new CheckoutError(
          "Ingresá hasta 30 caracteres para la altura de la dirección.",
        );
      if (
        `${shipping.streetName.trim()} ${shipping.streetNumber.trim()}`.length >
        191
      )
        throw new CheckoutError(
          "La calle y altura juntas deben tener hasta 191 caracteres.",
        );
      if (
        `${shipping.firstName.trim()} ${shipping.lastName.trim()}`.length > 191
      )
        throw new CheckoutError(
          "El nombre completo del destinatario debe tener hasta 191 caracteres.",
        );
      if (
        (shipping.floor?.trim().length || 0) > 3 ||
        (shipping.apartment?.trim().length || 0) > 3
      )
        throw new CheckoutError(
          "MiCorreo admite hasta 3 caracteres para piso y departamento.",
        );
      const code = provinceCode(shipping.state);
      if (!code)
        throw new CheckoutError("Seleccioná una provincia argentina válida.");
      const phone = (shipping.phone || "").replace(/\D/g, "");
      if (!/^\d{8,15}$/.test(phone))
        throw new CheckoutError(
          "Ingresá un teléfono válido, con código de área.",
        );
      structuredPreparation = {
        recipientName: `${shipping.firstName.trim()} ${shipping.lastName.trim()}`,
        recipientFirstName: shipping.firstName.trim(),
        recipientLastName: shipping.lastName.trim(),
        recipientEmail: shipping.email.trim(),
        recipientPhone: phone,
        documentNumber: "",
        streetName: shipping.streetName.trim(),
        streetNumber: shipping.streetNumber.trim(),
        floor: shipping.floor?.trim() || "",
        apartment: shipping.apartment?.trim() || "",
        city: shipping.city.trim(),
        provinceCode: code,
        postalCode: shipping.zipCode,
        declaredValue: subtotal.toNumber(),
      };
    }
    if (!shippingOption)
      throw new CheckoutError(
        "El método de envío ya no está disponible. Volvé a cotizar el envío.",
        409,
      );
    const shippingCost = new Prisma.Decimal(shippingOption.cost).plus(
      quote.insurance.cost,
    );
    const total = subtotal.plus(shippingCost);
    if (!total.isPositive() || total.greaterThan("999999999999.99"))
      throw new CheckoutError("El importe del pedido es inválido.");
    if (
      modo &&
      (total.lessThan(MODO_MINIMUM) || total.greaterThan(MODO_MAXIMUM))
    )
      throw new CheckoutError(
        "El importe del pedido está fuera de los límites de MODO.",
      );
    if (
      payway &&
      (total.lessThan(PAYWAY_MINIMUM) || total.greaterThan(PAYWAY_MAXIMUM))
    )
      throw new CheckoutError(
        "El importe del pedido está fuera de los límites de Payway.",
      );
    if (
      body.expectedTotal !== undefined &&
      !total.equals(new Prisma.Decimal(body.expectedTotal))
    ) {
      throw new CheckoutError(
        "El precio o total cambió. Revisá el carrito antes de confirmar.",
        409,
      );
    }
    const variantNotes =
      items
        .map((item) => {
          const options = Object.entries(item.variants)
            .filter(([, value]) => value)
            .map(([key, value]) => `${key}: ${value}`);
          return options.length
            ? `${productMap.get(item.productId)?.name} × ${item.quantity} · ${options.join(", ")}`
            : null;
        })
        .filter(Boolean)
        .join(" | ") || null;

    const created = await prisma.$transaction(async (tx) => {
      // Reserve stock atomically, including concurrent checkouts.
      for (const [id, quantity] of [...grouped].sort(([a], [b]) =>
        a.localeCompare(b),
      )) {
        const reserved = await tx.product.updateMany({
          where: {
            id,
            isActive: true,
            stock: { gte: quantity },
            price: productMap.get(id)!.price,
          },
          data: { stock: { decrement: quantity } },
        });
        if (reserved.count !== 1)
          throw new CheckoutError(
            "Cambió el precio o el stock de un producto. Revisá el carrito.",
            409,
          );
      }
      for (const reservation of [...variantReservations.values()].sort((a, b) =>
        a.variantId.localeCompare(b.variantId),
      )) {
        const reserved = await tx.productVariant.updateMany({
          where: {
            id: reservation.variantId,
            stock: { gte: reservation.quantity },
            price: reservation.price,
          },
          data: { stock: { decrement: reservation.quantity } },
        });
        if (reserved.count !== 1)
          throw new CheckoutError(
            "Cambió la disponibilidad de una opción. Revisá el carrito.",
            409,
          );
      }
      const addressData = {
        userId: session.user.id!,
        type: AddressType.SHIPPING,
        firstName: shipping.firstName,
        lastName: shipping.lastName,
        company: shipping.company || undefined,
        address1: structuredPreparation
          ? `${structuredPreparation.streetName} ${structuredPreparation.streetNumber}`
          : shipping.address1,
        address2: structuredPreparation
          ? [
              structuredPreparation.floor &&
                `Piso ${structuredPreparation.floor}`,
              structuredPreparation.apartment &&
                `Dpto ${structuredPreparation.apartment}`,
            ]
              .filter(Boolean)
              .join(", ") || undefined
          : shipping.address2 || undefined,
        city: shipping.city,
        state: shipping.state,
        zipCode: shipping.zipCode,
        country: "Argentina",
        phone: shipping.phone || undefined,
      };
      // Keep the order's address immutable when the customer edits their book.
      const address = await tx.address.create({
        data: { ...addressData, isDefault: false, isSaved: false },
      });
      if (shipping.saveAddress) {
        await tx.address.updateMany({
          where: { userId: session.user.id!, isDefault: true },
          data: { isDefault: false },
        });
        await tx.address.create({
          data: { ...addressData, isDefault: true, isSaved: true },
        });
      }
      const order = await tx.order.create({
        data: {
          userId: session.user.id!,
          orderNumber: buildOrderNumber(),
          status: "PENDING",
          subtotal,
          shipping: shippingCost,
          discount: 0,
          total,
          currency: "ARS",
          paymentMethod: method,
          paymentId: null,
          ...(modo ? { modoPayment: { create: newModoPayment(modo) } } : {}),
          ...(payway
            ? { paywayPayment: { create: newPaywayPayment(payway) } }
            : {}),
          checkoutKey: replay!.key,
          checkoutRequestHash: replay!.requestHash,
          contactEmail: shipping.email.trim(),
          shippingMethod: shipping.shippingMethod,
          shippingWorkflow: quote.workflow ?? "micorreo_csv",
          ...(structuredPreparation
            ? { shippingPreparation: structuredPreparation }
            : {}),
          shippingSnapshot: {
            workflow: quote.workflow ?? "micorreo_csv",
            ...shippingOption,
            quotedAt: new Date().toISOString(),
            expiresAt: quote.expiresAt,
            freeShippingThreshold: quote.freeShippingThreshold,
            postalCode: shipping.zipCode,
            insurance: {
              ...quote.insurance,
              status: quote.insurance.selected ? "PENDING" : "NOT_REQUESTED",
            },
          },
          variantReservations: [...variantReservations.values()].map(
            ({ variantId, quantity }) => ({ variantId, quantity }),
          ),
          shippingAddressId: address.id,
          notes: variantNotes,
          items: {
            create: [...grouped].map(([id, quantity]) => ({
              productId: id,
              quantity,
              price: productMap.get(id)!.price,
              total: productMap.get(id)!.price.mul(quantity),
            })),
          },
        },
      });
      // Online instant payment methods (MODO & Payway) send their first email
      // only once payment is actually CONFIRMED (not before paying).
      if (method !== "MODO" && method !== "PAYWAY") {
        await enqueueOrderNotification(
          tx,
          order.id,
          "CREATED",
          `${order.id}:created`,
        );
      }
      return order.id;
    });

    await dispatchOrderNotifications(created);
    const order = await prisma.order.findUniqueOrThrow({
      where: { id: created },
      select: orderSelect,
    });
    const checkout = await orderCheckout(created, modo);
    return NextResponse.json(
      { order: formatOrderResponse(order), checkout },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof ShippingError)
      return NextResponse.json(
        { message: error.message },
        { status: error.status },
      );
    if (error instanceof CheckoutError)
      return NextResponse.json(
        { message: error.message },
        { status: error.status },
      );
    if (error instanceof SyntaxError)
      return NextResponse.json(
        { message: "La solicitud es inválida." },
        { status: 400 },
      );
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      if (replay) {
        const existing = await prisma.order.findUnique({
          where: { checkoutKey: replay.key },
          select: replaySelect,
        });
        if (existing) {
          try {
            return await replayResponse(existing, replay);
          } catch {
            return NextResponse.json(
              {
                message:
                  "Revisá el estado de tu pedido antes de volver a intentar.",
              },
              { status: 409 },
            );
          }
        }
      }
      return NextResponse.json(
        {
          message:
            "El pedido ya existe o la referencia está en uso. Revisá tus pedidos.",
        },
        { status: 409 },
      );
    }
    // Never log request bodies, provider forms, card data, or credentials.
    console.error(
      "POST /api/orders failed",
      error instanceof Error ? error.name : "UnknownError",
    );
    return NextResponse.json(
      { message: "No se pudo crear el pedido." },
      { status: 500 },
    );
  }
}
