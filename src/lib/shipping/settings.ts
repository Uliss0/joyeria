import { prisma } from "@/lib/prisma";

export interface ShippingInsuranceConfig {
  mode: "disabled" | "optional" | "required";
  feeFixed: number;
  feePercentage: number;
  maxDeclaredValue: number | null;
  terms: string;
  providerConfirmed: boolean;
}

export const DEFAULT_INSURANCE_CONFIG: ShippingInsuranceConfig = {
  mode: "disabled",
  feeFixed: 0,
  feePercentage: 0,
  maxDeclaredValue: null,
  terms: "",
  providerConfirmed: false,
};

export interface ShippingConfig {
  workflow: "micorreo_csv" | "api";
  mode: "fixed" | "correo";
  standardCost: number;
  expressCost: number;
  expressEnabled: boolean;
  freeShippingThreshold: number | null;
  originPostalCode: string;
  packageWeightGrams: number | null;
  packageHeightCm: number | null;
  packageWidthCm: number | null;
  packageLengthCm: number | null;
  maxItemsPerPackage: number | null;
  insurance: ShippingInsuranceConfig;
}

// Preserve existing store tariffs. They are prices charged by the store, not carrier quotes.
export const DEFAULT_SHIPPING_CONFIG: ShippingConfig = {
  workflow: "api",
  mode: "fixed",
  standardCost: 5000,
  expressCost: 12000,
  expressEnabled: false,
  freeShippingThreshold: 50000,
  originPostalCode: "",
  packageWeightGrams: null,
  packageHeightCm: null,
  packageWidthCm: null,
  packageLengthCm: null,
  maxItemsPerPackage: null,
  insurance: { ...DEFAULT_INSURANCE_CONFIG },
};

export class ShippingError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export function normalizePostalCode(value: unknown): string {
  if (typeof value !== "string")
    throw new ShippingError("Ingresá un código postal argentino válido.");
  const normalized = value.trim().toUpperCase();
  if (!/^(?:\d{4}|[A-Z]\d{4}[A-Z]{3})$/.test(normalized))
    throw new ShippingError(
      "Ingresá un código postal argentino de 4 dígitos o un CPA completo.",
    );
  return normalized;
}

export function validateShippingConfig(input: unknown): ShippingConfig {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new ShippingError("Configuración de envíos inválida.");
  const data = input as Record<string, unknown>;
  const workflow = data.workflow ?? "micorreo_csv";
  if (workflow !== "micorreo_csv" && workflow !== "api")
    throw new ShippingError("Modalidad de gestión de envíos inválida.");
  if (data.mode !== "fixed" && data.mode !== "correo")
    throw new ShippingError(
      "Seleccioná tarifa de la tienda o cotización de Correo.",
    );
  const money = (key: string, nullable = false): number | null => {
    const value = data[key];
    if (nullable && value === null) return null;
    if (
      typeof value !== "number" ||
      !Number.isFinite(value) ||
      value < (nullable ? 0.01 : 0) ||
      value > 999999999 ||
      Math.abs(value * 100 - Math.round(value * 100)) > 0.00001
    )
      throw new ShippingError(
        `Importe inválido: ${key}. Usá hasta dos decimales.`,
      );
    return value;
  };
  const dimension = (key: string, max: number): number | null => {
    const value = data[key];
    if (value === null && data.mode === "fixed") return null;
    if (
      typeof value !== "number" ||
      !Number.isSafeInteger(value) ||
      value < 1 ||
      value > max
    )
      throw new ShippingError(
        `Completá ${key} con un entero entre 1 y ${max}.`,
      );
    return value;
  };
  if (
    typeof data.expressEnabled !== "boolean" ||
    typeof data.originPostalCode !== "string"
  )
    throw new ShippingError("Configuración de envíos incompleta.");
  const rawInsurance = data.insurance ?? DEFAULT_INSURANCE_CONFIG;
  if (
    !rawInsurance ||
    typeof rawInsurance !== "object" ||
    Array.isArray(rawInsurance)
  )
    throw new ShippingError("Configuración de Valor Declarado inválida.");
  const insurance = rawInsurance as Record<string, unknown>;
  if (
    !["disabled", "optional", "required"].includes(String(insurance.mode)) ||
    typeof insurance.providerConfirmed !== "boolean" ||
    typeof insurance.terms !== "string" ||
    insurance.terms.length > 2000
  )
    throw new ShippingError(
      "Revisá la modalidad y las condiciones de Valor Declarado.",
    );
  const insuranceAmount = (key: string, max: number) => {
    const value = insurance[key];
    if (
      typeof value !== "number" ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > max ||
      Math.abs(value * 100 - Math.round(value * 100)) > 0.00001
    )
      throw new ShippingError(
        "El cargo de Valor Declarado admite importes positivos con hasta dos decimales.",
      );
    return value;
  };
  const insuranceConfig: ShippingInsuranceConfig = {
    mode: insurance.mode as ShippingInsuranceConfig["mode"],
    feeFixed: insuranceAmount("feeFixed", 999999999),
    feePercentage: insuranceAmount("feePercentage", 100),
    maxDeclaredValue:
      insurance.maxDeclaredValue === null
        ? null
        : insuranceAmount("maxDeclaredValue", 999999999),
    terms: insurance.terms.trim(),
    providerConfirmed: insurance.providerConfirmed,
  };
  if (
    insuranceConfig.mode !== "disabled" &&
    (!insuranceConfig.providerConfirmed ||
      !insuranceConfig.terms ||
      !insuranceConfig.maxDeclaredValue)
  )
    throw new ShippingError(
      "Antes de habilitar Valor Declarado, confirmá con Correo la admisión y cobertura del servicio; completá condiciones y límite contratado.",
    );
  return {
    workflow,
    mode: data.mode,
    standardCost: money("standardCost")!,
    expressCost: money("expressCost")!,
    expressEnabled: workflow === "api" ? false : data.expressEnabled,
    freeShippingThreshold: money("freeShippingThreshold", true),
    originPostalCode: data.originPostalCode.trim()
      ? normalizePostalCode(data.originPostalCode)
      : data.mode === "fixed"
        ? ""
        : normalizePostalCode(""),
    packageWeightGrams: dimension("packageWeightGrams", 25000),
    packageHeightCm: dimension("packageHeightCm", 150),
    packageWidthCm: dimension("packageWidthCm", 150),
    packageLengthCm: dimension("packageLengthCm", 150),
    maxItemsPerPackage: dimension("maxItemsPerPackage", 1000),
    insurance: insuranceConfig,
  };
}

export async function getShippingSettings(): Promise<ShippingConfig> {
  const saved = await prisma.shippingSettings.findUnique({
    where: { id: "default" },
  });
  return saved
    ? validateShippingConfig(saved.config)
    : {
        ...DEFAULT_SHIPPING_CONFIG,
        insurance: { ...DEFAULT_INSURANCE_CONFIG },
      };
}
