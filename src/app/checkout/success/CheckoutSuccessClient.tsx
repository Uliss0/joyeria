"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  CheckCircle,
  Clock,
  Package,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { BRAND } from "@/lib/brand";
import {
  formatCurrency,
  getOrderStatusLabel,
  getPaymentMethodLabel,
} from "@/lib/orders";
import type { CheckoutOrderResponse } from "@/features/checkout/types";
import { useCartStore } from "@/shared/store/cartStore";

export function CheckoutSuccessClient() {
  const searchParams = useSearchParams();
  const orderId = searchParams.get("orderId");
  const [order, setOrder] = useState<CheckoutOrderResponse | null>(null);
  const [loading, setLoading] = useState(Boolean(orderId));
  const [error, setError] = useState<string | null>(null);
  const [requiresLogin, setRequiresLogin] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);
  const [openingPayment, setOpeningPayment] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  useEffect(() => {
    setOrder(null);
    setError(null);
    setPaymentError(null);
    setRequiresLogin(false);
    setLoading(Boolean(orderId));
    if (!orderId) return;

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    async function loadOrder() {
      try {
        const response = await fetch(
          `/api/orders/${encodeURIComponent(orderId!)}`,
          {
            cache: "no-store",
            signal: controller.signal,
          },
        );
        const payload = await response.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setRequiresLogin(response.status === 401);
          throw new Error(
            response.status === 401
              ? "Iniciá sesión para consultar el estado de tu pedido."
              : payload?.message || "No se pudo cargar el pedido.",
          );
        }
        if (!payload?.order?.id) throw new Error("No se encontró el pedido.");
        if (controller.signal.aborted) return;

        const nextOrder = payload.order as CheckoutOrderResponse;
        setOrder(nextOrder);
        if (
          nextOrder.paymentMethod === "MODO" &&
          nextOrder.status === "PENDING" &&
          nextOrder.modoPayment?.status !== "REVIEW" &&
          ++attempts < 12
        ) {
          timer = setTimeout(() => void loadOrder(), 2500);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(
          err instanceof Error ? err.message : "No se pudo cargar el pedido.",
        );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadOrder();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [orderId, refreshCount]);

  useEffect(() => {
    if (!order) return;
    if (order.paymentMethod === "MODO" && order.status === "PENDING") return;
    try {
      const orderKey = `moksha-checkout-order:${order.id}`;
      const digest = sessionStorage.getItem(orderKey);
      if (digest && /^[a-f0-9]{64}$/.test(digest)) {
        sessionStorage.removeItem(`moksha-checkout-idempotency:${digest}`);
      }
      sessionStorage.removeItem(orderKey);
      if (order.paymentMethod === "MODO") {
        const cartKey = `moksha-modo-cart:${order.id}`;
        const snapshot = JSON.parse(
          sessionStorage.getItem(cartKey) ?? "[]",
        ) as Array<{
          id: string;
          quantity: number;
        }>;
        sessionStorage.removeItem(cartKey);
        if (
          order.modoPayment?.status === "ACCEPTED" &&
          Array.isArray(snapshot)
        ) {
          const cart = useCartStore.getState();
          for (const { id, quantity } of snapshot) {
            const item = cart.items.find((entry) => entry.id === id);
            if (item && Number.isSafeInteger(quantity) && quantity > 0) {
              cart.updateQuantity(id, item.quantity - quantity);
            }
          }
        }
      }
    } catch {
      // A failed cleanup retains the existing key and cannot create another order.
    }
  }, [order]);

  const cancelled =
    order?.status === "CANCELLED" || order?.status === "REFUNDED";
  const confirmed = Boolean(
    order &&
    ["CONFIRMED", "PROCESSING", "SHIPPED", "DELIVERED"].includes(order.status),
  );
  const modo = order?.paymentMethod === "MODO" ? order.modoPayment : undefined;
  const payway =
    order?.paymentMethod === "PAYWAY" ? order.paywayPayment : undefined;
  const pendingModo = Boolean(modo && order?.status === "PENDING");
  const canOpenModo =
    pendingModo &&
    searchParams.get("modo") !== "retorno" &&
    ["PENDING", "STARTING", "OPEN"].includes(modo?.status ?? "");
  const cancelledModo =
    cancelled && (modo?.status === "REJECTED" || modo?.status === "EXPIRED");
  const cancelledPayway =
    cancelled && (payway?.status === "REJECTED" || payway?.status === "EXPIRED");

  async function openModo() {
    if (!order || openingPayment) return;
    setOpeningPayment(true);
    setPaymentError(null);
    try {
      const response = await fetch(
        `/api/orders/${encodeURIComponent(order.id)}/modo`,
        { method: "POST" },
      );
      const result = await response.json();
      if (!response.ok || typeof result?.url !== "string") {
        throw new Error(result?.message || "No pudimos abrir MODO.");
      }
      window.location.assign(result.url);
    } catch (err) {
      setPaymentError(
        err instanceof Error ? err.message : "No pudimos abrir MODO.",
      );
      setOpeningPayment(false);
    }
  }
  const Icon =
    error || cancelled
      ? TriangleAlert
      : confirmed
        ? CheckCircle
        : order
          ? Clock
          : Package;
  const title = loading
    ? "Consultando pedido..."
    : error
      ? "No pudimos consultar el pedido"
      : !order
        ? "Consulta de pedido"
        : cancelled
          ? `Pedido ${getOrderStatusLabel(order.status).toLowerCase()}`
          : modo?.status === "ACCEPTED" || payway?.status === "APPROVED"
            ? "Pago confirmado"
            : "Pedido registrado";
  const description = loading
    ? "Estamos recuperando el estado de tu compra."
    : error
      ? error
      : !order
        ? "Abrí el pedido desde tu cuenta para consultar los detalles."
        : payway?.status === "REVIEW"
          ? "Estamos verificando tu pago con Payway. Consultá el estado antes de volver a pagar."
          : cancelledPayway
            ? payway?.statusMessage ||
              (payway?.status === "REJECTED"
                ? "Payway rechazó el pago con tarjeta. Podés volver al checkout para intentar con otro medio."
                : "El plazo para completar el pago con tarjeta venció.")
            : modo?.status === "REVIEW"
              ? "Estamos revisando el pago con MODO. Consultá el estado antes de volver a pagar."
              : cancelledModo
                ? modo?.status === "REJECTED"
                  ? "MODO rechazó el pago. Podés volver al checkout para intentarlo de nuevo."
                  : "El plazo para pagar con MODO venció. Podés volver al checkout para intentarlo de nuevo."
                : cancelled
                  ? "Consultá los detalles del pedido en tu cuenta o contactanos para recibir ayuda."
                  : confirmed
                    ? "Podés seguir el estado del pedido desde tu cuenta."
                    : pendingModo
                      ? "Estamos esperando la confirmación de MODO. Si ya pagaste, podés actualizar el estado en esta pantalla."
                      : "Recibimos tu pedido con el pago pendiente. Contactanos con el número de pedido para coordinar el pago y la entrega.";

  return (
    <div className="flex min-h-screen items-center justify-center bg-transparent px-4 py-12 text-foreground">
      <div className="w-full max-w-md text-center" aria-live="polite">
        <div
          className={`mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full ${confirmed ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "bg-gold-500/15 text-gold-600 dark:text-gold-400"}`}
        >
          <Icon className="h-8 w-8" />
        </div>
        <h1 className="mb-2 text-2xl md:text-3xl font-serif font-light text-foreground">
          {title}
        </h1>
        <p className="mb-8 text-muted-foreground font-sans text-sm md:text-base">
          {description}
        </p>

        {order && !error && (
          <div className="mb-8 rounded-2xl border border-border bg-card p-6 text-sm shadow-sm">
            <h2 className="mb-4 border-b border-border/50 pb-2 font-serif text-lg font-medium">
              Detalles del pedido
            </h2>
            <div className="space-y-3">
              <div className="flex justify-between gap-4">
                <span className="text-muted-foreground">Número de pedido:</span>
                <span className="font-medium">#{order.orderNumber}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-muted-foreground">Estado:</span>
                <span className="font-medium">
                  {getOrderStatusLabel(order.status)}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-muted-foreground">Método de pago:</span>
                <span className="font-medium">
                  {getPaymentMethodLabel(order.paymentMethod)}
                </span>
              </div>
              {modo?.status === "ACCEPTED" && modo.installments !== null && (
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Cuotas:</span>
                  <span className="font-medium">{modo.installments}</span>
                </div>
              )}
              {payway?.status === "APPROVED" && (
                <>
                  {(payway.cardBrand || payway.lastFourDigits) && (
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Tarjeta:</span>
                      <span className="font-medium">
                        {[
                          payway.cardBrand,
                          payway.lastFourDigits
                            ? `•••• ${payway.lastFourDigits}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" ")}
                      </span>
                    </div>
                  )}
                  {payway.installments !== null && (
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Cuotas:</span>
                      <span className="font-medium">{payway.installments}</span>
                    </div>
                  )}
                  {payway.ticket && (
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Comprobante:</span>
                      <span className="font-medium">{payway.ticket}</span>
                    </div>
                  )}
                </>
              )}
              <div className="flex justify-between gap-4 border-t border-border/50 pt-2 font-semibold">
                <span className="text-muted-foreground">Total:</span>
                <span>{formatCurrency(order.total)}</span>
              </div>
              {modo?.status === "ACCEPTED" &&
                typeof modo.paidAmount === "number" &&
                modo.paidAmount !== order.total && (
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">
                      Cobrado por MODO:
                    </span>
                    <span className="font-medium">
                      {formatCurrency(modo.paidAmount)}
                    </span>
                  </div>
                )}
            </div>
          </div>
        )}

        <div className="space-y-3">
          {canOpenModo && (
            <Button
              className="w-full btn-gold text-white cursor-pointer shadow-md"
              disabled={openingPayment}
              onClick={() => void openModo()}
            >
              {openingPayment ? "Abriendo MODO..." : "Continuar con MODO"}
            </Button>
          )}
          {paymentError && (
            <p role="alert" className="text-sm text-muted-foreground">
              {paymentError}
            </p>
          )}
          {(cancelledModo || cancelledPayway) && (
            <Button
              asChild
              className="w-full btn-gold text-white cursor-pointer shadow-md"
            >
              <Link href="/checkout">Volver al checkout</Link>
            </Button>
          )}
          {orderId && (error || pendingModo) && !requiresLogin && (
            <Button
              variant="outline"
              onClick={() => setRefreshCount((value) => value + 1)}
              disabled={loading}
              className="w-full"
            >
              <RefreshCw className="mr-2 h-4 w-4" />
              Actualizar estado
            </Button>
          )}
          <Button
            asChild
            className="w-full btn-gold text-white cursor-pointer shadow-md"
          >
            <Link
              href={
                requiresLogin
                  ? `/auth/signin?callbackUrl=${encodeURIComponent(`/checkout/success?orderId=${encodeURIComponent(orderId || "")}`)}`
                  : order
                    ? `/cuenta/pedidos/${encodeURIComponent(order.id)}`
                    : "/cuenta/pedidos"
              }
            >
              {requiresLogin ? "Iniciar sesión" : "Ver estado del pedido"}
            </Link>
          </Button>
          <Button
            variant="outline"
            asChild
            className="w-full border-border text-foreground hover:bg-muted cursor-pointer"
          >
            <Link href="/coleccion">Continuar comprando</Link>
          </Button>
        </div>

        <div className="mt-8 text-center text-xs text-muted-foreground">
          <p>¿Necesitás ayuda? Contactanos:</p>
          <p className="mt-1">
            <a
              href={`mailto:${BRAND.contactEmail}`}
              className="text-gold-600 hover:text-gold-700 dark:text-gold-400"
            >
              {BRAND.contactEmail}
            </a>
            {" • "}
            <a
              href="tel:2915666668"
              className="text-gold-600 hover:text-gold-700 dark:text-gold-400"
            >
              2915666668
            </a>
          </p>
        </div>
      </div>
    </div>
  );
}
