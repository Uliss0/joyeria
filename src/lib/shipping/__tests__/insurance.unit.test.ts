import { describe, expect, it } from "vitest";
import { quoteShippingInsurance } from "../insurance";
import { DEFAULT_INSURANCE_CONFIG, DEFAULT_SHIPPING_CONFIG, validateShippingConfig } from "../settings";

const optional = { mode: "optional" as const, feeFixed: 25.02, feePercentage: 0.5, maxDeclaredValue: 100000, terms: "Cobertura y admisión confirmadas para el servicio contratado.", providerConfirmed: true };

describe("declared value policy", () => {
  it("keeps coverage unavailable until the store has confirmed an admissible contracted service", () => {
    expect(quoteShippingInsurance(1000, false, DEFAULT_INSURANCE_CONFIG)).toMatchObject({ available: false, selected: false, cost: 0, quotedCost: 0 });
    expect(() => quoteShippingInsurance(1000, true, DEFAULT_INSURANCE_CONFIG)).toThrow();
    expect(() => validateShippingConfig({ ...DEFAULT_SHIPPING_CONFIG, insurance: { ...optional, providerConfirmed: false } })).toThrow(/confirmá/);
    expect(() => validateShippingConfig({ ...DEFAULT_SHIPPING_CONFIG, insurance: { ...optional, terms: "  " } })).toThrow();
    expect(() => validateShippingConfig({ ...DEFAULT_SHIPPING_CONFIG, insurance: { ...optional, maxDeclaredValue: null } })).toThrow();
  });

  it("quotes the charge before selection and charges it only when selected", () => {
    expect(quoteShippingInsurance(1000.01, false, optional)).toMatchObject({ available: true, selected: false, declaredValue: 1000.01, cost: 0, quotedCost: 30.02 });
    expect(quoteShippingInsurance(1000.01, true, optional)).toMatchObject({ selected: true, cost: 30.02, quotedCost: 30.02 });
  });

  it("rounds half cents once and allows the merchant to absorb a zero coverage charge", () => {
    expect(quoteShippingInsurance(1001, true, optional).cost).toBe(30.03);
    expect(quoteShippingInsurance(1000, true, { ...optional, feeFixed: 0, feePercentage: 0 })).toMatchObject({ selected: true, cost: 0 });
  });

  it("enforces required coverage on the server and never silently declares less than the goods value", () => {
    expect(quoteShippingInsurance(100000, false, { ...optional, mode: "required" })).toMatchObject({ required: true, selected: true, declaredValue: 100000 });
    expect(() => quoteShippingInsurance(100000.01, false, { ...optional, mode: "required" })).toThrow(/límite/);
    expect(quoteShippingInsurance(100000.01, false, optional)).toMatchObject({ available: false, cost: 0 });
    expect(() => quoteShippingInsurance(100000.01, true, optional)).toThrow();
  });

  it("keeps legacy settings compatible and rejects invalid percentage and injected properties", () => {
    const { insurance: _, ...legacy } = DEFAULT_SHIPPING_CONFIG;
    expect(validateShippingConfig(legacy).insurance).toEqual(DEFAULT_INSURANCE_CONFIG);
    expect(() => validateShippingConfig({ ...DEFAULT_SHIPPING_CONFIG, insurance: { ...optional, feePercentage: 101 } })).toThrow();
    expect(validateShippingConfig({ ...DEFAULT_SHIPPING_CONFIG, insurance: { ...optional, apiKey: "do-not-save" } }).insurance).not.toHaveProperty("apiKey");
  });
});
