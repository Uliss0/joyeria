import { beforeEach, describe, expect, it, vi } from "vitest";

const { findSettings } = vi.hoisted(() => ({ findSettings: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: { shippingSettings: { findUnique: findSettings } },
}));
import {
  DEFAULT_SHIPPING_CONFIG,
  getShippingSettings,
  normalizePostalCode,
  validateShippingConfig,
} from "../settings";

beforeEach(() => vi.clearAllMocks());

describe("shipping configuration", () => {
  it("loads the store defaults or validates a saved configuration", async () => {
    findSettings
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        config: {
          ...DEFAULT_SHIPPING_CONFIG,
          expressEnabled: false,
          freeShippingThreshold: null,
        },
      });
    expect(await getShippingSettings()).toEqual(DEFAULT_SHIPPING_CONFIG);
    expect(await getShippingSettings()).toMatchObject({
      expressEnabled: false,
      freeShippingThreshold: null,
    });
  });

  it("requires an origin and a bounded packed parcel in carrier mode", () => {
    const config = {
      ...DEFAULT_SHIPPING_CONFIG,
      mode: "correo",
      originPostalCode: " b1842zab ",
      packageWeightGrams: 500,
      packageHeightCm: 10,
      packageWidthCm: 20,
      packageLengthCm: 30,
      maxItemsPerPackage: 4,
    };
    expect(validateShippingConfig(config)).toMatchObject({
      originPostalCode: "B1842ZAB",
      maxItemsPerPackage: 4,
    });
    for (const invalid of [
      { originPostalCode: "" },
      { packageWeightGrams: 25001 },
      { packageHeightCm: 151 },
      { maxItemsPerPackage: null },
      { packageWeightGrams: 0.5 },
    ]) {
      expect(() => validateShippingConfig({ ...config, ...invalid })).toThrow();
    }
  });

  it("rejects invalid money, unsupported modes and invalid postal formats", () => {
    for (const invalid of [
      { standardCost: -1 },
      { expressCost: 10.001 },
      { freeShippingThreshold: 0 },
      { mode: "unknown" },
      { expressEnabled: "true" },
    ]) {
      expect(() =>
        validateShippingConfig({ ...DEFAULT_SHIPPING_CONFIG, ...invalid }),
      ).toThrow();
    }
    for (const value of [null, "800", "80000", "https://internal/"])
      expect(() => normalizePostalCode(value)).toThrow();
    expect(normalizePostalCode("8000")).toBe("8000");
  });
});
