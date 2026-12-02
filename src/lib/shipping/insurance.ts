import { Prisma } from "@prisma/client";
import type { ShippingInsuranceQuote } from "@/lib/checkout-pricing";
import {
  DEFAULT_INSURANCE_CONFIG,
  ShippingError,
  type ShippingInsuranceConfig,
} from "./settings";

export function quoteShippingInsurance(
  subtotal: number,
  selected: boolean,
  config: ShippingInsuranceConfig = DEFAULT_INSURANCE_CONFIG,
): ShippingInsuranceQuote {
  const required = config.mode === "required";
  const eligible =
    config.mode !== "disabled" &&
    config.providerConfirmed &&
    Boolean(config.terms.trim()) &&
    config.maxDeclaredValue !== null &&
    subtotal > 0 &&
    subtotal <= config.maxDeclaredValue;
  const unavailableReason = eligible
    ? null
    : config.mode === "disabled"
      ? "Valor Declarado pendiente de habilitación por la tienda."
      : config.maxDeclaredValue !== null && subtotal > config.maxDeclaredValue
        ? "El valor de esta compra supera el límite de cobertura. Contactanos para coordinar un envío adecuado."
        : "La tienda debe confirmar la admisión y cobertura del servicio antes de ofrecer Valor Declarado.";
  if ((selected || required) && !eligible)
    throw new ShippingError(unavailableReason!, 409);
  const quotedCost = eligible
    ? new Prisma.Decimal(subtotal)
        .mul(config.feePercentage)
        .div(100)
        .plus(config.feeFixed)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
        .toNumber()
    : 0;
  const chosen = eligible && (selected || required);
  return {
    available: eligible,
    required,
    selected: chosen,
    cost: chosen ? quotedCost : 0,
    quotedCost,
    declaredValue: subtotal,
    maxDeclaredValue: config.maxDeclaredValue,
    label: "Valor Declarado",
    terms: config.terms,
    unavailableReason,
  };
}

export { readOrderInsurance } from "./insurance-view";
