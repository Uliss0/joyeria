export type ShippingMethod = "standard" | "express";

export interface ShippingQuoteOption {
  method: ShippingMethod;
  label: string;
  cost: number;
  originalCost: number;
  estimatedDelivery: string;
  source: "fixed" | "correo";
  freeShipping: boolean;
}

export interface ShippingQuote {
  workflow?: "micorreo_csv" | "api";
  options: ShippingQuoteOption[];
  subtotal: number;
  freeShippingThreshold: number | null;
  expiresAt: string;
  insurance: ShippingInsuranceQuote;
}

export interface ShippingInsuranceQuote {
  available: boolean;
  required: boolean;
  selected: boolean;
  cost: number;
  quotedCost: number;
  declaredValue: number;
  maxDeclaredValue: number | null;
  label: string;
  terms: string;
  unavailableReason: string | null;
}
