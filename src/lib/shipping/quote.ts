import type {
  ShippingQuote,
  ShippingQuoteOption,
} from "@/lib/checkout-pricing";
import { getCorreoRates } from "./correo-argentino";
import { quoteShippingInsurance } from "./insurance";
import {
  getShippingSettings,
  normalizePostalCode,
  ShippingError,
  type ShippingConfig,
} from "./settings";

export async function resolveShippingQuote(
  input: {
    zipCode: string;
    subtotal: number;
    itemCount: number;
    insuranceSelected?: boolean;
  },
  config?: ShippingConfig,
): Promise<ShippingQuote> {
  const postalCode = normalizePostalCode(input.zipCode);
  if (
    !Number.isFinite(input.subtotal) ||
    input.subtotal < 0 ||
    !Number.isSafeInteger(input.itemCount) ||
    input.itemCount < 1
  )
    throw new ShippingError("No se pudo calcular el envío del carrito.");
  const settings = config ?? (await getShippingSettings());
  const insurance = quoteShippingInsurance(
    input.subtotal,
    input.insuranceSelected === true,
    settings.insurance,
  );
  let options: ShippingQuoteOption[];
  let expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  if (settings.mode === "correo") {
    if (
      !settings.packageWeightGrams ||
      !settings.packageHeightCm ||
      !settings.packageWidthCm ||
      !settings.packageLengthCm ||
      !settings.maxItemsPerPackage ||
      input.itemCount > settings.maxItemsPerPackage
    )
      throw new ShippingError(
        "Este carrito requiere revisar el embalaje. Contactanos para coordinar el envío.",
        409,
      );
    try {
      const result = await getCorreoRates({
        postalCodeDestination: postalCode,
        postalCodeOrigin: settings.originPostalCode,
        package: {
          weight: settings.packageWeightGrams,
          height: settings.packageHeightCm,
          width: settings.packageWidthCm,
          length: settings.packageLengthCm,
        },
      });
      options = result.rates
        .filter((rate) => rate.method === "standard" || settings.expressEnabled)
        .map((rate) => ({
          method: rate.method,
          label: rate.label,
          cost: rate.cost,
          originalCost: rate.cost,
          estimatedDelivery:
            rate.estimatedDelivery ||
            "Según origen y destino, desde el despacho",
          source: "correo",
          freeShipping: false,
        }));
      if (result.validTo) {
        const validTo = new Date(result.validTo).getTime();
        if (Number.isFinite(validTo))
          expiresAt = new Date(
            Math.min(validTo, Date.parse(expiresAt)),
          ).toISOString();
      }
    } catch (error) {
      if (error instanceof ShippingError) throw error;
      throw new ShippingError(
        "No pudimos cotizar con Correo Argentino. Reintentá en unos minutos o contactanos.",
        503,
      );
    }
  } else {
    options = [
      {
        method: "standard",
        label: "Envío estándar",
        cost: settings.standardCost,
        originalCost: settings.standardCost,
        estimatedDelivery: "5-7 días hábiles estimados desde el despacho",
        source: "fixed",
        freeShipping: false,
      },
    ];
    if (settings.expressEnabled && settings.workflow !== "api")
      options.push({
        method: "express",
        label: "Envío express",
        cost: settings.expressCost,
        originalCost: settings.expressCost,
        estimatedDelivery: "2-3 días hábiles estimados desde el despacho",
        source: "fixed",
        freeShipping: false,
      });
  }
  if (!options.length || Date.parse(expiresAt) <= Date.now())
    throw new ShippingError(
      "No hay un envío disponible para ese destino. Reintentá o contactanos.",
      503,
    );
  options = options.map((option) => ({
    ...option,
    cost:
      option.method === "standard" &&
      settings.freeShippingThreshold !== null &&
      input.subtotal >= settings.freeShippingThreshold
        ? 0
        : option.cost,
    freeShipping:
      option.method === "standard" &&
      settings.freeShippingThreshold !== null &&
      input.subtotal >= settings.freeShippingThreshold,
  }));
  return {
    workflow: settings.workflow,
    options,
    subtotal: input.subtotal,
    freeShippingThreshold: settings.freeShippingThreshold,
    expiresAt,
    insurance,
  };
}
