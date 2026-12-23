"use client";

import { useState } from "react";
import {
  Banknote,
  CreditCard,
  HandCoins,
  Landmark,
  Lock,
  Shield,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PAYMENT_METHOD_LABELS, type PaymentMethodValue } from "@/lib/orders";
import type { PaymentInfo } from "../types";

interface PaymentStepProps {
  initialData?: PaymentInfo;
  onNext: (data: PaymentInfo) => void;
  onBack: () => void;
  canContinue?: boolean;
  modoEnabled?: boolean;
  paywayEnabled?: boolean;
  paywayInstallments?: number[];
  className?: string;
}

const paymentChoices = [
  {
    value: "PAYWAY",
    description: "Pagá online con tarjeta de crédito o débito de forma segura.",
    icon: CreditCard,
  },
  {
    value: "MODO",
    description: "Pagá con tarjeta desde MODO o la app de tu banco.",
    icon: CreditCard,
  },
  {
    value: "MERCADO_PAGO",
    description:
      "Registramos el pedido y coordinamos el pago por Mercado Pago.",
    icon: Landmark,
  },
  {
    value: "TRANSFERENCIA",
    description: "Coordinamos los datos bancarios para completar el pago.",
    icon: Banknote,
  },
  {
    value: "EFECTIVO",
    description: "Coordinamos el pago con la entrega o el retiro.",
    icon: HandCoins,
  },
] as const;

export function PaymentStep({
  initialData,
  onNext,
  onBack,
  canContinue = true,
  modoEnabled = false,
  paywayEnabled = false,
  paywayInstallments,
  className,
}: PaymentStepProps) {
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodValue>(
    initialData?.paymentMethod ?? "TRANSFERENCIA",
  );
  const maxInstallments = paywayInstallments?.length
    ? Math.max(...paywayInstallments)
    : 1;
  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canContinue) return;
    onNext({ paymentMethod });
  };

  return (
    <div
      className={cn(
        "max-w-2xl mx-auto bg-card border border-border rounded-3xl p-6 md:p-8 shadow-sm text-foreground",
        className,
      )}
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        <fieldset className="space-y-4">
          <legend className="mb-4 w-full text-lg font-serif font-semibold text-foreground border-b border-border/50 pb-2">
            Método de pago
          </legend>
          <div className="grid gap-4 md:grid-cols-2">
            {paymentChoices
              .filter(
                (choice) =>
                  (choice.value !== "MODO" || modoEnabled) &&
                  (choice.value !== "PAYWAY" || paywayEnabled),
              )
              .map((choice) => {
                const Icon = choice.icon;
                const isSelected = paymentMethod === choice.value;
                const description =
                  choice.value === "PAYWAY" && maxInstallments > 1
                    ? `Pagá online con tarjeta en hasta ${maxInstallments} cuotas sin interés.`
                    : choice.description;

                return (
                  <label key={choice.value} className="relative">
                    <input
                      type="radio"
                      name="paymentMethod"
                      value={choice.value}
                      checked={isSelected}
                      onChange={() => setPaymentMethod(choice.value)}
                      className="sr-only peer"
                    />
                    <div
                      className={cn(
                        "h-full cursor-pointer rounded-2xl border p-4 transition-all peer-focus-visible:ring-2 peer-focus-visible:ring-gold-500",
                        isSelected
                          ? "border-gold-500 bg-gold-500/10 shadow-sm ring-1 ring-gold-500/30"
                          : "border-border bg-background/60",
                      )}
                    >
                      <div className="flex items-start gap-3">
                        <div className="rounded-xl border border-border bg-card p-2 text-gold-600 dark:text-gold-400 shadow-sm">
                          <Icon className="h-5 w-5" />
                        </div>
                        <div className="space-y-1">
                          <div className="font-medium text-foreground">
                            {PAYMENT_METHOD_LABELS[choice.value]}
                          </div>
                          <div className="text-sm leading-5 text-muted-foreground font-sans">
                            {description}
                          </div>
                        </div>
                      </div>
                    </div>
                  </label>
                );
              })}
          </div>
        </fieldset>

        <div className="rounded-2xl border border-border bg-muted/40 p-5">
          <div className="flex items-start gap-3">
            <Shield className="mt-0.5 h-5 w-5 flex-shrink-0 text-gold-600 dark:text-gold-400" />
            <div className="space-y-2">
              <h4 className="font-medium text-foreground">
                {paymentMethod === "PAYWAY"
                  ? "Pago seguro con tarjeta vía Payway"
                  : paymentMethod === "MODO"
                    ? "Pago online con MODO"
                    : "Pago pendiente de coordinación"}
              </h4>
              <p className="text-sm text-muted-foreground font-sans leading-relaxed">
                {paymentMethod === "PAYWAY"
                  ? "Ingresarás los datos de tu tarjeta en el próximo paso. La validación se realiza de forma cifrada directo con Payway sin almacenar datos sensibles en MOKSHA."
                  : paymentMethod === "MODO"
                    ? "MODO te mostrará el código QR o abrirá la app en tu celular. Vas a poder elegir las cuotas disponibles para tu tarjeta."
                    : "Al confirmar, registramos tu pedido con el pago pendiente. Contactanos con el número de pedido para coordinar el pago y la entrega."}
              </p>
            </div>
          </div>
        </div>

        <div className="flex justify-between pt-6 border-t border-border">
          <Button
            type="button"
            variant="outline"
            onClick={onBack}
            className="border-border text-foreground hover:bg-muted cursor-pointer"
          >
            Volver
          </Button>
          <Button
            type="submit"
            disabled={!canContinue}
            className="btn-gold text-white cursor-pointer"
          >
            <Lock className="mr-2 h-4 w-4" />
            Continuar
          </Button>
        </div>
      </form>
    </div>
  );
}
