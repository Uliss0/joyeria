"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  CheckCircle,
  CreditCard,
  Mail,
  MapPin,
  Phone,
  Truck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatCurrency, getPaymentMethodLabel } from "@/lib/orders";
import type { ShippingQuote } from "@/lib/checkout-pricing";
import {
  tokenizePaywayCard,
  type PaywayPublicCheckoutConfig,
} from "@/lib/payments/payway-cards";
import {
  createInitialPaywayCardState,
  PaywayCardForm,
  type PaywayCardFormState,
} from "../components/PaywayCardForm";
import { ShippingQuoteNotice } from "../components/ShippingQuoteNotice";
import type {
  CheckoutItem,
  CheckoutOrderResponse,
  PaymentInfo,
  ShippingInfo,
} from "../types";

interface ReviewStepProps {
  shippingData: ShippingInfo;
  paymentData: PaymentInfo;
  items: CheckoutItem[];
  quote: ShippingQuote | null;
  quoteLoading?: boolean;
  quoteError?: string | null;
  onQuoteRetry?: () => void;
  paywayConfig?: PaywayPublicCheckoutConfig | null;
  onComplete: (order: CheckoutOrderResponse, paymentUrl?: string) => void;
  onBack: () => void;
  className?: string;
}

export function ReviewStep({
  shippingData,
  paymentData,
  items,
  quote,
  quoteLoading,
  quoteError,
  onQuoteRetry,
  paywayConfig = null,
  onComplete,
  onBack,
  className,
}: ReviewStepProps) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requiresLogin, setRequiresLogin] = useState(false);
  const [paywayCard, setPaywayCard] = useState<PaywayCardFormState>(
    createInitialPaywayCardState,
  );
  const processingRef = useRef(false);
  const quoteRef = useRef(quote);
  quoteRef.current = quote;
  const requestRef = useRef<{
    fingerprint: string;
    key: string;
    digest: string | null;
  } | null>(null);

  const cartSubtotal =
    items.reduce(
      (sum, item) => sum + Math.round(item.price * 100) * item.quantity,
      0,
    ) / 100;
  const subtotal = quote?.subtotal ?? cartSubtotal;
  const option = quote?.options.find(
    (entry) => entry.method === shippingData.shippingMethod,
  );
  const total = option
    ? (Math.round(subtotal * 100) +
        Math.round(option.cost * 100) +
        Math.round((quote?.insurance.cost ?? 0) * 100)) /
      100
    : null;
  const paymentLabel = getPaymentMethodLabel(paymentData.paymentMethod);
  const paysWithModo = paymentData.paymentMethod === "MODO";
  const paysWithPayway = paymentData.paymentMethod === "PAYWAY";

  const resetIdempotencyForRetry = () => {
    const digest = requestRef.current?.digest;
    if (digest) {
      try {
        sessionStorage.removeItem(`moksha-checkout-idempotency:${digest}`);
      } catch {
        // ignore storage failures
      }
    }
    requestRef.current = null;
  };

  const handleCompleteOrder = async () => {
    if (processingRef.current) return;
    if (
      !quote ||
      !option ||
      Date.parse(quote.expiresAt) <= Date.now() ||
      total === null
    ) {
      setError("Necesitamos una cotización vigente para confirmar el pedido.");
      return;
    }
    if (paysWithPayway && !paywayConfig) {
      setError("El pago con tarjeta no está disponible en este momento.");
      return;
    }
    processingRef.current = true;
    setIsProcessing(true);
    setError(null);
    setRequiresLogin(false);
    let redirecting = false;

    try {
      // 1) For Payway card checkout, tokenize straight from browser -> Payway BEFORE creating the order.
      let paywayToken: {
        token: string;
        bin: string;
        lastFourDigits: string;
      } | null = null;

      if (paysWithPayway && paywayConfig) {
        const [expMonth = "", expYear = ""] = paywayCard.expiration.split("/");
        paywayToken = await tokenizePaywayCard(paywayConfig, {
          cardNumber: paywayCard.cardNumber,
          expirationMonth: expMonth,
          expirationYear: expYear,
          securityCode: paywayCard.securityCode,
          cardHolderName: paywayCard.cardHolderName,
          identificationType: paywayCard.identificationType,
          identificationNumber: paywayCard.identificationNumber,
        });
      }

      const requestData = {
        shippingData: {
          ...shippingData,
          insuranceSelected: quote.insurance.selected,
        },
        paymentData: { paymentMethod: paymentData.paymentMethod },
        expectedTotal: total,
        items: items.map(({ productId, quantity, variants, name }) => ({
          productId,
          quantity,
          variants,
          name,
        })),
      };
      const fingerprint = JSON.stringify(requestData);
      if (requestRef.current?.fingerprint !== fingerprint) {
        let key: string = crypto.randomUUID();
        let digest: string | null = null;
        {
          const hash = await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(fingerprint),
          );
          digest = Array.from(new Uint8Array(hash), (byte) =>
            byte.toString(16).padStart(2, "0"),
          ).join("");
          try {
            const storageKey = `moksha-checkout-idempotency:${digest}`;
            const previousKey = sessionStorage.getItem(storageKey);
            if (
              previousKey &&
              /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
                previousKey,
              )
            ) {
              key = previousKey;
            } else {
              sessionStorage.setItem(storageKey, key);
            }
          } catch {
            // The ref still preserves this key for network retries while mounted.
          }
        }
        requestRef.current = { fingerprint, key, digest };
      }
      if (
        quoteRef.current !== quote ||
        Date.parse(quote.expiresAt) <= Date.now()
      ) {
        throw new Error(
          "El envío cambió. Revisá la cotización antes de confirmar.",
        );
      }
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...requestData,
          idempotencyKey: requestRef.current.key,
        }),
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        if (response.status === 409) onQuoteRetry?.();
        if (response.status === 401) {
          setRequiresLogin(true);
          throw new Error(
            "Tu sesión venció. Iniciá sesión para continuar con tu compra.",
          );
        }
        throw new Error(payload?.message || "No se pudo crear el pedido.");
      }

      if (!payload?.order?.id)
        throw new Error("No se pudo recuperar el pedido.");
      if (requestRef.current.digest) {
        try {
          sessionStorage.setItem(
            `moksha-checkout-order:${payload.order.id}`,
            requestRef.current.digest,
          );
        } catch {
          // Continue safely with the in-memory idempotency key if storage is unavailable.
        }
      }

      if (paysWithPayway && paywayToken) {
        const chargeResponse = await fetch(
          `/api/orders/${encodeURIComponent(payload.order.id)}/payway`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              token: paywayToken.token,
              bin: paywayToken.bin,
              lastFourDigits: paywayToken.lastFourDigits,
              paymentMethodId: paywayCard.paymentMethodId,
              installments:
                paywayCard.cardType === "debit" ? 1 : paywayCard.installments,
            }),
          },
        );
        const chargePayload = await chargeResponse.json().catch(() => null);

        if (chargeResponse.status === 402) {
          // Order was cancelled and stock restored by backend: rotate idempotency key for clean retry.
          resetIdempotencyForRetry();
          throw new Error(
            chargePayload?.message ||
              "El pago con tarjeta fue rechazado. Probá con otra tarjeta o medio de pago.",
          );
        }

        if (!chargeResponse.ok && chargeResponse.status !== 202) {
          throw new Error(
            chargePayload?.message ||
              "No pudimos procesar el pago con Payway. Consultá tus pedidos antes de reintentar.",
          );
        }

        onComplete(payload.order as CheckoutOrderResponse);
      } else if (paysWithModo && typeof payload.checkout?.url === "string") {
        onComplete(
          payload.order as CheckoutOrderResponse,
          payload.checkout.url,
        );
      } else {
        onComplete(payload.order as CheckoutOrderResponse);
      }
      redirecting = true;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudo crear el pedido.",
      );
    } finally {
      if (!redirecting) {
        processingRef.current = false;
        setIsProcessing(false);
      }
    }
  };

  return (
    <div className={cn("max-w-4xl mx-auto text-foreground", className)}>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <div>
            <h3 className="mb-4 text-xl font-serif font-light text-foreground">
              Revisar y confirmar
            </h3>

            <div className="mb-4 rounded-2xl bg-card border border-border p-5 shadow-sm">
              <div className="mb-3 flex items-center space-x-2 border-b border-border/50 pb-2">
                <MapPin className="h-5 w-5 text-gold-600 dark:text-gold-400" />
                <h4 className="font-medium text-foreground">
                  Dirección de envío
                </h4>
              </div>
              <div className="space-y-1 text-sm text-muted-foreground font-sans">
                <p className="font-medium text-foreground">
                  {shippingData.firstName} {shippingData.lastName}
                </p>
                <p>{shippingData.address1}</p>
                {shippingData.address2 && <p>{shippingData.address2}</p>}
                <p>
                  {shippingData.city}, {shippingData.state}{" "}
                  {shippingData.zipCode}
                </p>
                <p>Argentina</p>
              </div>
              <div className="mt-3 flex items-center space-x-2 pt-2 border-t border-border/40">
                <Phone className="h-4 w-4 text-gold-600/70 dark:text-gold-400/70" />
                <span className="text-sm text-muted-foreground">
                  {shippingData.phone}
                </span>
              </div>
              <div className="flex items-center space-x-2 mt-1">
                <Mail className="h-4 w-4 text-gold-600/70 dark:text-gold-400/70" />
                <span className="text-sm text-muted-foreground">
                  {shippingData.email}
                </span>
              </div>
            </div>

            <div className="mb-4 rounded-2xl bg-card border border-border p-5 shadow-sm">
              <div className="mb-3 flex items-center space-x-2 border-b border-border/50 pb-2">
                <Truck className="h-5 w-5 text-gold-600 dark:text-gold-400" />
                <h4 className="font-medium text-foreground">Método de envío</h4>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">
                  {option?.label ?? "Envío pendiente de cotización"}
                </span>
                <span className="text-sm font-medium text-foreground">
                  {option
                    ? option.freeShipping
                      ? "Gratis"
                      : formatCurrency(option.cost)
                    : "A calcular"}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground/80 font-sans">
                {option && (
                  <>
                    {option.source === "correo"
                      ? "Correo Argentino"
                      : "Tarifa de la tienda"}
                    {option.estimatedDelivery &&
                      ` · Estimado desde el despacho: ${option.estimatedDelivery}`}
                  </>
                )}
              </p>
              {quote?.insurance.selected && (
                <div className="mt-3 border-t border-border/40 pt-3 text-sm">
                  <div className="flex justify-between gap-3">
                    <span>{quote.insurance.label}</span>
                    <span className="font-medium">
                      {formatCurrency(quote.insurance.cost)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Valor a declarar:{" "}
                    {formatCurrency(quote.insurance.declaredValue)}. Se contrata
                    al despachar.
                  </p>
                  {quote.insurance.terms && (
                    <p className="mt-1 whitespace-pre-line text-xs text-muted-foreground">
                      {quote.insurance.terms}
                    </p>
                  )}
                </div>
              )}
              <ShippingQuoteNotice
                loading={quoteLoading}
                error={quoteError}
                onRetry={onQuoteRetry}
              />
              {!quote && !quoteLoading && !quoteError && (
                <p className="mt-2 text-sm text-muted-foreground">
                  Volvé a los datos de envío para obtener una cotización.
                </p>
              )}
              {quote && !option && (
                <p className="mt-2 text-sm text-muted-foreground">
                  El método elegido ya no está disponible. Volvé a los datos de
                  envío para elegir otro.
                </p>
              )}
            </div>

            <div className="rounded-2xl bg-card border border-border p-5 shadow-sm">
              <div className="mb-3 flex items-center space-x-2 border-b border-border/50 pb-2">
                <CreditCard className="h-5 w-5 text-gold-600 dark:text-gold-400" />
                <h4 className="font-medium text-foreground">Método de pago</h4>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">
                  {paymentLabel}
                </span>
                <span className="text-sm font-medium text-foreground">
                  {paysWithModo || paysWithPayway
                    ? "Pago online"
                    : "Pago pendiente"}
                </span>
              </div>
            </div>

            {paysWithPayway && paywayConfig && (
              <div className="mt-4">
                <PaywayCardForm
                  config={paywayConfig}
                  value={paywayCard}
                  onChange={setPaywayCard}
                  total={total}
                  disabled={isProcessing}
                />
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-1">
          <div className="sticky top-4 rounded-2xl bg-card border border-border p-6 shadow-sm">
            <h4 className="mb-4 font-serif font-semibold text-lg text-foreground border-b border-border/50 pb-2">
              Resumen del pedido
            </h4>

            <div className="space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Subtotal</span>
                <span className="font-medium text-foreground">
                  {formatCurrency(subtotal)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Envío</span>
                <span className="font-medium text-foreground">
                  {option
                    ? option.freeShipping
                      ? "Gratis"
                      : formatCurrency(option.cost)
                    : "A calcular"}
                </span>
              </div>
              {quote?.insurance.selected && (
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">
                    {quote.insurance.label}
                  </span>
                  <span className="font-medium text-foreground">
                    {formatCurrency(quote.insurance.cost)}
                  </span>
                </div>
              )}
              <div className="mt-3 flex justify-between border-t border-border pt-3 text-lg font-serif font-semibold text-foreground">
                <span>Total</span>
                <span>
                  {total !== null ? formatCurrency(total) : "A calcular"}
                </span>
              </div>
            </div>

            <div className="mt-6 space-y-3">
              <Button
                onClick={handleCompleteOrder}
                disabled={isProcessing || !quote || !option}
                className="w-full btn-gold text-white cursor-pointer shadow-md"
                size="lg"
              >
                {isProcessing ? (
                  <>
                    <div className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    Procesando...
                  </>
                ) : (
                  <>
                    <CheckCircle className="mr-2 h-4 w-4" />
                    {paysWithPayway
                      ? "Pagar con tarjeta"
                      : paysWithModo
                        ? "Pagá con MODO"
                        : "Registrar pedido"}
                  </>
                )}
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={onBack}
                disabled={isProcessing}
                className="w-full border-border text-foreground hover:bg-muted cursor-pointer"
              >
                Volver
              </Button>
            </div>

            <div className="mt-4 text-center text-xs text-muted-foreground">
              <p>Al confirmar, aceptas nuestros términos y condiciones.</p>
            </div>

            {error && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400"
              >
                {error}
                {requiresLogin && (
                  <Link
                    href="/auth/signin?callbackUrl=%2Fcheckout"
                    className="mt-2 block font-medium underline"
                  >
                    Iniciar sesión y continuar
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
