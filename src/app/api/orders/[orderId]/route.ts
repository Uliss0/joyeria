import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth/config";
import { prisma } from "@/lib/prisma";
import { formatCurrency } from "@/lib/orders";
import { getOrderDestination } from "@/lib/shipping/destination";

function formatOrder(order: any) {
  const destination = getOrderDestination(order.shippingAddress, order.shippingPreparation, order.contactEmail);
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    total: Number(order.total),
    paymentMethod: order.paymentMethod,
    ...(order.modoPayment ? {
      modoPayment: {
        status: order.modoPayment.status,
        installments: order.modoPayment.installments,
        paidAmount: order.modoPayment.status === "ACCEPTED" && order.modoPayment.paidAmount !== null
          ? Number(order.modoPayment.paidAmount) : null,
      },
    } : {}),
    ...(order.paywayPayment ? {
      paywayPayment: {
        status: order.paywayPayment.status,
        cardBrand: order.paywayPayment.cardBrand,
        lastFourDigits: order.paywayPayment.lastFourDigits,
        installments: order.paywayPayment.installments,
        paidAmount: order.paywayPayment.status === "APPROVED" && order.paywayPayment.paidAmount !== null
          ? Number(order.paywayPayment.paidAmount) : null,
        ticket: order.paywayPayment.status === "APPROVED" ? order.paywayPayment.ticket : null,
        statusMessage: order.paywayPayment.statusMessage,
      },
    } : {}),
    contactEmail: destination.recipientEmail,
    shippingMethod: order.shippingMethod ?? null,
    shippingWorkflow: order.shippingWorkflow ?? "micorreo_csv",
    shippingPreparation: order.shippingPreparation ?? null,
    trackingNumber: order.trackingNumber || null,
    trackingSnapshot: order.trackingSnapshot ?? null,
    trackingCheckedAt: order.trackingCheckedAt?.toISOString() ?? null,
    shippingSnapshot: order.shippingSnapshot ?? null,
    shippedAt: order.shippedAt?.toISOString() ?? null,
    deliveredAt: order.deliveredAt?.toISOString() ?? null,
    createdAt: order.createdAt.toISOString(),
    subtotal: Number(order.subtotal),
    shipping: Number(order.shipping),
    currency: order.currency,
    formattedTotal: formatCurrency(Number(order.total)),
    shippingAddress: destination.shippingAddress,
    billingAddress: order.billingAddress,
    items: order.items.map((item: any) => ({
      id: item.id,
      productId: item.productId,
      name: item.product.name,
      slug: item.product.slug,
      quantity: item.quantity,
      price: Number(item.price),
      total: Number(item.total),
      image: item.product.images?.[0]?.url ?? null,
    })),
  };
}

export async function GET(_: Request, { params }: { params: Promise<{ orderId: string }> }) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    const { orderId } = await params;
    const isAdmin = session.user.role === "ADMIN";

    const order = await prisma.order.findFirst({
      where: {
        id: orderId,
        ...(isAdmin ? {} : { userId: session.user.id }),
      },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        total: true,
        subtotal: true,
        shipping: true,
        currency: true,
        paymentMethod: true,
        modoPayment: { select: { status: true, installments: true, paidAmount: true } },
        paywayPayment: {
          select: {
            status: true,
            cardBrand: true,
            lastFourDigits: true,
            installments: true,
            paidAmount: true,
            ticket: true,
            statusMessage: true,
          },
        },
        contactEmail: true,
        shippingMethod: true,
        shippingWorkflow: true,
        shippingPreparation: true,
        trackingNumber: true,
        trackingSnapshot: true,
        trackingCheckedAt: true,
        shippingSnapshot: true,
        shippedAt: true,
        deliveredAt: true,
        createdAt: true,
        shippingAddress: true,
        billingAddress: true,
        items: {
          select: {
            id: true,
            productId: true,
            quantity: true,
            price: true,
            total: true,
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
      },
    });

    if (!order) {
      return NextResponse.json({ message: "Pedido no encontrado." }, { status: 404 });
    }

    return NextResponse.json({ order: formatOrder(order) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("GET /api/orders/[orderId] error", error);
    return NextResponse.json({ message: "No se pudo cargar el pedido." }, { status: 500 });
  }
}
