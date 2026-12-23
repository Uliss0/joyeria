"use client";

import { CreditCard, Lock, ShieldCheck } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatCurrency } from "@/lib/orders";
import {
  detectPaywayMethodId,
  normalizeCardDigits,
  PAYWAY_CARD_METHODS,
  type PaywayPublicCheckoutConfig,
} from "@/lib/payments/payway-cards";
import { cn } from "@/lib/utils";

export interface PaywayCardFormState {
  cardType: "credit" | "debit";
  paymentMethodId: number;
  cardNumber: string;
  expiration: string;
  securityCode: string;
  cardHolderName: string;
  identificationType: "dni" | "cuit" | "cuil";
  identificationNumber: string;
  installments: number;
}

export function createInitialPaywayCardState(): PaywayCardFormState {
  return {
    cardType: "credit",
    paymentMethodId: 1,
    cardNumber: "",
    expiration: "",
    securityCode: "",
    cardHolderName: "",
    identificationType: "dni",
    identificationNumber: "",
    installments: 1,
  };
}

function formatCardNumberDisplay(raw: string): string {
  const digits = normalizeCardDigits(raw).slice(0, 19);
  return digits.replace(/(\d{4})(?=\d)/g, "$1 ");
}

function formatExpiryDisplay(raw: string): string {
  const digits = normalizeCardDigits(raw).slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

interface PaywayCardFormProps {
  config: PaywayPublicCheckoutConfig;
  value: PaywayCardFormState;
  onChange: (next: PaywayCardFormState) => void;
  total: number | null;
  disabled?: boolean;
}

export function PaywayCardForm({
  config,
  value,
  onChange,
  total,
  disabled = false,
}: PaywayCardFormProps) {
  const methodsForType = PAYWAY_CARD_METHODS.filter(
    (method) => method.type === value.cardType,
  );
  const selectedMethod =
    methodsForType.find((method) => method.id === value.paymentMethodId) ??
    methodsForType[0];

  const handleCardTypeChange = (nextType: "credit" | "debit") => {
    const detected = detectPaywayMethodId(value.cardNumber, nextType);
    const matchingForType = PAYWAY_CARD_METHODS.filter(
      (method) => method.type === nextType,
    );
    const nextMethodId =
      (detected && matchingForType.some((m) => m.id === detected)
        ? detected
        : matchingForType[0]?.id) ?? 1;
    onChange({
      ...value,
      cardType: nextType,
      paymentMethodId: nextMethodId,
      installments: nextType === "debit" ? 1 : value.installments,
    });
  };

  const handleCardNumberChange = (raw: string) => {
    const formatted = formatCardNumberDisplay(raw);
    const detected = detectPaywayMethodId(formatted, value.cardType);
    let nextCardType = value.cardType;
    let nextMethodId = value.paymentMethodId;

    if (detected) {
      const methodObj = PAYWAY_CARD_METHODS.find((m) => m.id === detected);
      if (methodObj) {
        nextCardType = methodObj.type;
        nextMethodId = methodObj.id;
      }
    }

    onChange({
      ...value,
      cardType: nextCardType,
      paymentMethodId: nextMethodId,
      cardNumber: formatted,
      installments: nextCardType === "debit" ? 1 : value.installments,
    });
  };

  const availableInstallments =
    value.cardType === "debit" ? [1] : config.installments;

  return (
    <div className="rounded-2xl bg-card border border-border p-5 shadow-sm space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-3">
        <div className="flex items-center gap-2">
          <CreditCard className="h-5 w-5 text-gold-600 dark:text-gold-400" />
          <h4 className="font-medium text-foreground">
            Datos de la tarjeta (Payway)
          </h4>
        </div>
        <div className="flex items-center gap-2">
          {config.environment === "sandbox" && (
            <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-300">
              Modo pruebas (Sandbox)
            </span>
          )}
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <Lock className="h-3.5 w-3.5 text-gold-500" />
            Conexión cifrada
          </span>
        </div>
      </div>

      {/* Crédito / Débito toggle */}
      <div className="grid grid-cols-2 gap-2.5">
        {(
          [
            { id: "credit", label: "Tarjeta de Crédito" },
            { id: "debit", label: "Tarjeta de Débito" },
          ] as const
        ).map((option) => (
          <button
            key={option.id}
            type="button"
            disabled={disabled}
            onClick={() => handleCardTypeChange(option.id)}
            className={cn(
              "rounded-xl border px-3 py-2.5 text-xs sm:text-sm font-medium transition-all cursor-pointer",
              value.cardType === option.id
                ? "border-gold-500 bg-gold-500/12 text-foreground ring-1 ring-gold-500/30"
                : "border-border bg-background/60 text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2 space-y-1.5">
          <Label htmlFor="payway-card-number">Número de tarjeta</Label>
          <Input
            id="payway-card-number"
            type="text"
            inputMode="numeric"
            autoComplete="cc-number"
            placeholder="0000 0000 0000 0000"
            value={value.cardNumber}
            disabled={disabled}
            onChange={(e) => handleCardNumberChange(e.target.value)}
            maxLength={23}
            required
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="payway-card-brand">Marca</Label>
          <select
            id="payway-card-brand"
            value={selectedMethod?.id ?? value.paymentMethodId}
            disabled={disabled}
            onChange={(e) =>
              onChange({ ...value, paymentMethodId: Number(e.target.value) })
            }
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {methodsForType.map((method) => (
              <option key={method.id} value={method.id}>
                {method.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="payway-installments">Cuotas</Label>
          <select
            id="payway-installments"
            value={
              availableInstallments.includes(value.installments)
                ? value.installments
                : 1
            }
            disabled={disabled || value.cardType === "debit"}
            onChange={(e) =>
              onChange({ ...value, installments: Number(e.target.value) })
            }
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          >
            {availableInstallments.map((count) => {
              const perInstallment =
                total !== null ? formatCurrency(total / count) : null;
              return (
                <option key={count} value={count}>
                  {count === 1
                    ? perInstallment
                      ? `1 pago de ${perInstallment}`
                      : "1 pago"
                    : perInstallment
                      ? `${count} cuotas sin interés de ${perInstallment}`
                      : `${count} cuotas sin interés`}
                </option>
              );
            })}
          </select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="payway-card-exp">Vencimiento (MM/AA)</Label>
          <Input
            id="payway-card-exp"
            type="text"
            inputMode="numeric"
            autoComplete="cc-exp"
            placeholder="MM/AA"
            value={value.expiration}
            disabled={disabled}
            onChange={(e) =>
              onChange({
                ...value,
                expiration: formatExpiryDisplay(e.target.value),
              })
            }
            maxLength={5}
            required
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="payway-card-cvv">
            Código de seguridad ({selectedMethod?.cvvLength ?? 3} dígitos)
          </Label>
          <Input
            id="payway-card-cvv"
            type="password"
            inputMode="numeric"
            autoComplete="cc-csc"
            placeholder={selectedMethod?.cvvLength === 4 ? "0000" : "000"}
            value={value.securityCode}
            disabled={disabled}
            onChange={(e) =>
              onChange({
                ...value,
                securityCode: normalizeCardDigits(e.target.value).slice(0, 4),
              })
            }
            maxLength={4}
            required
          />
        </div>

        <div className="sm:col-span-2 space-y-1.5">
          <Label htmlFor="payway-card-holder">
            Nombre y apellido (como figura en la tarjeta)
          </Label>
          <Input
            id="payway-card-holder"
            type="text"
            autoComplete="cc-name"
            placeholder="JUAN PEREZ"
            value={value.cardHolderName}
            disabled={disabled}
            onChange={(e) =>
              onChange({ ...value, cardHolderName: e.target.value.slice(0, 60) })
            }
            maxLength={60}
            required
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="payway-doc-type">Tipo de documento</Label>
          <select
            id="payway-doc-type"
            value={value.identificationType}
            disabled={disabled}
            onChange={(e) =>
              onChange({
                ...value,
                identificationType: e.target.value as "dni" | "cuit" | "cuil",
              })
            }
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="dni">DNI</option>
            <option value="cuit">CUIT</option>
            <option value="cuil">CUIL</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="payway-doc-number">Número de documento</Label>
          <Input
            id="payway-doc-number"
            type="text"
            inputMode="numeric"
            placeholder="Sin puntos ni espacios"
            value={value.identificationNumber}
            disabled={disabled}
            onChange={(e) =>
              onChange({
                ...value,
                identificationNumber: normalizeCardDigits(e.target.value).slice(
                  0,
                  12,
                ),
              })
            }
            maxLength={12}
            required
          />
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-border/60 bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
        <ShieldCheck className="h-4 w-4 text-gold-500 mt-0.5 shrink-0" />
        <p>
          Los datos de tu tarjeta viajan cifrados directamente hacia Payway y
          nunca se almacenan en los servidores de MOKSHA.
        </p>
      </div>
    </div>
  );
}
