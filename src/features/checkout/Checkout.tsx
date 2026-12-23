"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShoppingBag } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  useCartClearCart,
  useCartItems,
  useCartOpenCart,
} from "@/shared/store/cartStore";
import type { ShippingMethod } from "@/lib/checkout-pricing";
import { PAYMENT_METHOD_OPTIONS } from "@/lib/orders";
import type { PaywayPublicCheckoutConfig } from "@/lib/payments/payway-cards";
import { CheckoutSteps } from "./components/CheckoutSteps";
import { OrderSummary } from "./components/OrderSummary";
import { PaymentStep } from "./steps/PaymentStep";
import { ReviewStep } from "./steps/ReviewStep";
import { ShippingStep } from "./steps/ShippingStep";
import type { CheckoutOrderResponse, PaymentInfo, ShippingInfo } from "./types";
import { useShippingQuote } from "./useShippingQuote";
import { ShippingQuoteNotice } from "./components/ShippingQuoteNotice";

const steps = [
  { id: "shipping", title: "Envío", description: "Dirección y envío" },
  { id: "payment", title: "Pago", description: "Información de pago" },
  { id: "review", title: "Revisar", description: "Confirmar pedido" },
];

const draftKey = "moksha-checkout-draft";

function isShippingDraft(value: unknown): value is ShippingInfo {
  if (!value || typeof value !== "object") return false;
  const data = value as Record<string, unknown>;
  return (
    [
      "email",
      "firstName",
      "lastName",
      "address1",
      "address2",
      "city",
      "state",
      "zipCode",
      "phone",
    ].every(
      (key) =>
        typeof data[key] === "string" && (data[key] as string).length <= 191,
    ) &&
    typeof data.saveAddress === "boolean" &&
    ["streetName", "streetNumber", "floor", "apartment"].every(
      (key) =>
        data[key] === undefined ||
        (typeof data[key] === "string" && (data[key] as string).length <= 191),
    ) &&
    (data.insuranceSelected === undefined ||
      typeof data.insuranceSelected === "boolean") &&
    (data.shippingMethod === "standard" || data.shippingMethod === "express")
  );
}

export default function Checkout({
  customerId,
  shippingWorkflow,
  modoEnabled = false,
  paywayConfig = null,
}: {
  customerId?: string;
  shippingWorkflow?: "api" | "micorreo_csv";
  modoEnabled?: boolean;
  paywayConfig?: PaywayPublicCheckoutConfig | null;
}) {
  const [currentStep, setCurrentStep] = useState("shipping");
  const [shippingMethod, setShippingMethod] =
    useState<ShippingMethod>("standard");
  const [draftReady, setDraftReady] = useState(false);
  const completedRef = useRef(false);
  const [checkoutData, setCheckoutData] = useState<{
    shipping: ShippingInfo | null;
    payment: PaymentInfo | null;
  }>({
    shipping: null,
    payment: null,
  });
  const items = useCartItems();
  const clearCart = useCartClearCart();
  const openCart = useCartOpenCart();
  const router = useRouter();
  const shippingQuote = useShippingQuote(
    checkoutData.shipping,
    items,
    draftReady && Boolean(customerId),
  );
  useEffect(() => {
    if (
      (shippingQuote.quote?.workflow ?? shippingWorkflow) === "api" &&
      checkoutData.shipping &&
      (!checkoutData.shipping.streetName?.trim() ||
        !checkoutData.shipping.streetNumber?.trim()) &&
      currentStep !== "shipping"
    ) {
      setCurrentStep("shipping");
    }
  }, [
    shippingQuote.quote?.workflow,
    shippingWorkflow,
    checkoutData.shipping,
    currentStep,
  ]);

  useEffect(() => {
    completedRef.current = false;
    setDraftReady(false);
    setCheckoutData({ shipping: null, payment: null });
    setCurrentStep("shipping");
    setShippingMethod("standard");
    try {
      const saved = JSON.parse(sessionStorage.getItem(draftKey) || "null");
      if (customerId && saved?.customerId === customerId) {
        const shipping = isShippingDraft(saved.shipping)
          ? saved.shipping
          : null;
        const method = saved.payment?.paymentMethod;
        const payment =
          PAYMENT_METHOD_OPTIONS.includes(method) &&
          (method !== "MODO" || modoEnabled) &&
          (method !== "PAYWAY" || Boolean(paywayConfig))
            ? ({ paymentMethod: saved.payment.paymentMethod } as PaymentInfo)
            : null;
        setCheckoutData({ shipping, payment });
        if (shipping) {
          setShippingMethod(shipping.shippingMethod);
          const completeShipping = [
            shipping.email,
            shipping.firstName,
            shipping.lastName,
            shipping.address1,
            shipping.city,
            shipping.state,
            shipping.zipCode,
            shipping.phone,
          ].every((value) => value.trim());
          if (completeShipping && saved.currentStep === "review" && payment)
            setCurrentStep("review");
          else if (
            completeShipping &&
            (saved.currentStep === "payment" || saved.currentStep === "review")
          )
            setCurrentStep("payment");
        }
      } else {
        sessionStorage.removeItem(draftKey);
      }
    } catch {
      // A blocked or invalid draft never prevents starting a new checkout.
    }
    setDraftReady(true);
  }, [customerId, modoEnabled, paywayConfig]);

  useEffect(() => {
    if (!draftReady || !customerId || completedRef.current) return;
    try {
      sessionStorage.setItem(
        draftKey,
        JSON.stringify({ customerId, ...checkoutData, currentStep }),
      );
    } catch {
      // Keep the form usable when the browser does not allow session storage.
    }
  }, [checkoutData, currentStep, customerId, draftReady]);

  useEffect(() => {
    if (draftReady && items.length === 0) {
      setCurrentStep("shipping");
    }
  }, [draftReady, items.length]);

  const handleShippingNext = (data: ShippingInfo) => {
    if (
      !shippingQuote.quote?.options.some(
        (option) => option.method === data.shippingMethod,
      )
    )
      return;
    setCheckoutData((prev) => ({ ...prev, shipping: data }));
    setShippingMethod(data.shippingMethod);
    setCurrentStep("payment");
  };

  const handlePaymentNext = (data: PaymentInfo) => {
    if (
      !shippingQuote.quote?.options.some(
        (option) => option.method === shippingMethod,
      )
    )
      return;
    setCheckoutData((prev) => ({ ...prev, payment: data }));
    setCurrentStep("review");
  };

  const handleReviewComplete = (
    order: CheckoutOrderResponse,
    paymentUrl?: string,
  ) => {
    completedRef.current = true;
    try {
      sessionStorage.removeItem(draftKey);
      if (order.paymentMethod === "MODO") {
        sessionStorage.setItem(
          `moksha-modo-cart:${order.id}`,
          JSON.stringify(items.map(({ id, quantity }) => ({ id, quantity }))),
        );
      }
    } catch {
      /* Storage may be unavailable. */
    }
    if (order.paymentMethod !== "MODO") clearCart();
    if (paymentUrl) {
      window.location.assign(paymentUrl);
      return;
    }
    router.push(`/checkout/success?orderId=${encodeURIComponent(order.id)}`);
  };

  const handleBack = () => {
    if (currentStep === "payment") {
      setCurrentStep("shipping");
    } else if (currentStep === "review") {
      setCurrentStep("payment");
    }
  };

  const handleEditCart = () => {
    openCart();
  };

  const renderCurrentStep = () => {
    switch (currentStep) {
      case "shipping":
        return (
          <ShippingStep
            initialData={checkoutData.shipping || undefined}
            workflow={shippingWorkflow}
            quote={shippingQuote.quote}
            quoteLoading={shippingQuote.loading}
            quoteError={shippingQuote.error}
            onQuoteRetry={shippingQuote.retry}
            onShippingMethodChange={setShippingMethod}
            onDraftChange={(shipping) =>
              setCheckoutData((prev) => ({ ...prev, shipping }))
            }
            onNext={handleShippingNext}
          />
        );
      case "payment":
        return (
          <div className="space-y-4">
            <ShippingQuoteNotice
              loading={shippingQuote.loading}
              error={shippingQuote.error}
              onRetry={shippingQuote.retry}
            />
            <PaymentStep
              modoEnabled={modoEnabled}
              paywayEnabled={Boolean(paywayConfig)}
              paywayInstallments={paywayConfig?.installments}
              initialData={checkoutData.payment || undefined}
              onNext={handlePaymentNext}
              onBack={handleBack}
              canContinue={Boolean(
                shippingQuote.quote?.options.some(
                  (option) => option.method === shippingMethod,
                ),
              )}
            />
          </div>
        );
      case "review":
        return (
          <ReviewStep
            shippingData={checkoutData.shipping as ShippingInfo}
            paymentData={checkoutData.payment as PaymentInfo}
            items={items}
            quote={shippingQuote.quote}
            quoteLoading={shippingQuote.loading}
            quoteError={shippingQuote.error}
            onQuoteRetry={shippingQuote.retry}
            paywayConfig={paywayConfig}
            onComplete={handleReviewComplete}
            onBack={handleBack}
          />
        );
      default:
        return null;
    }
  };

  if (!draftReady) {
    return (
      <div className="container mx-auto px-4 py-12 text-center text-muted-foreground">
        Preparando tu compra...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-transparent py-6 md:py-10 text-foreground">
      <div className="container mx-auto px-4">
        {items.length === 0 ? (
          <div className="mx-auto flex max-w-2xl flex-col items-center rounded-3xl border border-border bg-card p-10 text-center shadow-md">
            <div className="mb-4 rounded-full bg-gold-500/10 p-4 text-gold-600 dark:text-gold-400">
              <ShoppingBag className="h-8 w-8" />
            </div>
            <h1 className="text-3xl font-serif font-light text-foreground">
              Tu carrito está vacío
            </h1>
            <p className="mt-3 max-w-lg text-muted-foreground font-sans">
              Agregá productos antes de continuar al checkout. Así podemos
              generar un pedido real con tu selección.
            </p>
            <Button asChild className="mt-6 btn-gold text-white">
              <Link href="/coleccion">Explorar colección</Link>
            </Button>
          </div>
        ) : (
          <>
            <div className="mb-10 text-center">
              <h1 className="mb-2 text-3xl md:text-4xl font-serif font-light text-foreground">
                Checkout
              </h1>
              <p className="text-muted-foreground font-sans">
                Completa tu pedido de manera segura
              </p>
            </div>

            <CheckoutSteps currentStep={currentStep} steps={steps} />

            <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-3">
              <div className="lg:col-span-2">{renderCurrentStep()}</div>

              {(currentStep === "shipping" || currentStep === "payment") && (
                <div className="lg:col-span-1">
                  <OrderSummary
                    shippingMethod={shippingMethod}
                    quote={shippingQuote.quote}
                    onEditCart={handleEditCart}
                  />
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
