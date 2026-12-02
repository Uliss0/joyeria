import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ShippingConfig } from "../settings";

const mocks = vi.hoisted(() => ({ settings: vi.fn(), rates: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("../settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../settings")>()),
  getShippingSettings: mocks.settings,
}));
vi.mock("../correo-argentino", () => ({ getCorreoRates: mocks.rates }));
import { DEFAULT_SHIPPING_CONFIG } from "../settings";
import { resolveShippingQuote } from "../quote";

const carrier: ShippingConfig = {
  ...DEFAULT_SHIPPING_CONFIG,
  mode: "correo",
  originPostalCode: "1757",
  packageWeightGrams: 500,
  packageHeightCm: 10,
  packageWidthCm: 20,
  packageLengthCm: 30,
  maxItemsPerPackage: 4,
};
const input = { zipCode: "8000", subtotal: 50000, itemCount: 2 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-03T15:00:00Z"));
  mocks.settings.mockResolvedValue({
    ...DEFAULT_SHIPPING_CONFIG,
    workflow: "micorreo_csv",
    expressEnabled: true,
  });
  mocks.rates.mockResolvedValue({
    validTo: "2026-11-03T15:05:00Z",
    rates: [
      {
        method: "standard",
        cost: 9000,
        label: "Paq.ar Clásico",
        estimatedDelivery: null,
        productType: "CP",
      },
    ],
  });
});
afterEach(() => vi.useRealTimers());

describe("shipping quote policy", () => {
  it.each([
    [49999.99, 5000, false],
    [50000, 0, true],
  ] as const)(
    "applies free standard shipping at the exact threshold: %s",
    async (subtotal, cost, freeShipping) => {
      const quote = await resolveShippingQuote({ ...input, subtotal });
      expect(quote.options[0]).toMatchObject({
        cost,
        originalCost: 5000,
        freeShipping,
        source: "fixed",
      });
      expect(quote.options[1]).toMatchObject({
        method: "express",
        cost: 12000,
        freeShipping: false,
      });
      expect(mocks.rates).not.toHaveBeenCalled();
    },
  );

  it("supports disabling the promotion and express delivery", async () => {
    const quote = await resolveShippingQuote(input, {
      ...DEFAULT_SHIPPING_CONFIG,
      freeShippingThreshold: null,
      expressEnabled: false,
    });
    expect(quote.options).toHaveLength(1);
    expect(quote.options[0]).toMatchObject({ cost: 5000, freeShipping: false });
  });

  it("uses the configured packed parcel and honors the shorter carrier expiry", async () => {
    const quote = await resolveShippingQuote(input, carrier);
    expect(mocks.rates).toHaveBeenCalledWith({
      postalCodeDestination: "8000",
      postalCodeOrigin: "1757",
      package: { weight: 500, height: 10, width: 20, length: 30 },
    });
    expect(quote.options[0]).toMatchObject({
      cost: 0,
      originalCost: 9000,
      source: "correo",
      freeShipping: true,
    });
    expect(quote.expiresAt).toBe("2026-11-03T15:05:00.000Z");
  });

  it("blocks parcels beyond the configured capacity before calling the carrier", async () => {
    await expect(
      resolveShippingQuote({ ...input, itemCount: 5 }, carrier),
    ).rejects.toMatchObject({ status: 409 });
    expect(mocks.rates).not.toHaveBeenCalled();
  });

  it("does not replace a failed or expired carrier quote with a fixed tariff", async () => {
    mocks.rates.mockRejectedValueOnce(new Error("private upstream error"));
    await expect(resolveShippingQuote(input, carrier)).rejects.toMatchObject({
      status: 503,
    });
    mocks.rates.mockResolvedValueOnce({
      validTo: "2026-11-03T14:59:00Z",
      rates: [
        {
          method: "standard",
          cost: 9000,
          label: "Paq.ar Clásico",
          estimatedDelivery: null,
          productType: "CP",
        },
      ],
    });
    await expect(resolveShippingQuote(input, carrier)).rejects.toMatchObject({
      status: 503,
    });
  });

  it("rejects malformed destinations and item counts before any rate request", async () => {
    await expect(
      resolveShippingQuote({ ...input, zipCode: "bad" }, carrier),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      resolveShippingQuote({ ...input, itemCount: 0 }, carrier),
    ).rejects.toMatchObject({ status: 400 });
    expect(mocks.rates).not.toHaveBeenCalled();
  });
});
