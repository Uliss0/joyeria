// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { formatCurrency } from "@/lib/orders";
import { OrderSummary } from "./OrderSummary";
import type { ShippingQuote } from "@/lib/checkout-pricing";

vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/shared/store/cartStore", () => ({
  useCartItems: () => [
    {
      id: "cart-ring-16",
      productId: "ring",
      name: "Anillo",
      image: "/rings-collection.webp",
      quantity: 2,
      price: 30000,
      variants: { Talle: "16", Material: "Plata" },
    },
  ],
  useCartSubtotal: () => 60000,
}));

afterEach(cleanup);
const amount = (value: number) => formatCurrency(value).replace(/\s+/g, " ");
const quote: ShippingQuote = {
  subtotal: 60000,
  insurance: {
    available: false,
    required: false,
    selected: false,
    cost: 0,
    quotedCost: 0,
    declaredValue: 60000,
    maxDeclaredValue: null,
    label: "Valor Declarado",
    terms: "",
    unavailableReason: "No disponible",
  },
  freeShippingThreshold: 50000,
  expiresAt: new Date(Date.now() + 60000).toISOString(),
  options: [
    {
      method: "standard",
      label: "Envío estándar",
      cost: 0,
      originalCost: 5000,
      estimatedDelivery: "5-7 días hábiles",
      source: "fixed",
      freeShipping: true,
    },
    {
      method: "express",
      label: "Envío express",
      cost: 12000,
      originalCost: 12000,
      estimatedDelivery: "2-3 días hábiles",
      source: "fixed",
      freeShipping: false,
    },
  ],
};

describe("checkout order summary", () => {
  it("keeps the Valor Declarado charge separate when the standard freight is free", () => {
    render(
      <OrderSummary
        shippingMethod="standard"
        quote={{
          ...quote,
          insurance: {
            ...quote.insurance,
            available: true,
            selected: true,
            cost: 750.25,
            quotedCost: 750.25,
            maxDeclaredValue: 100000,
            terms: "Condiciones del servicio",
            unavailableReason: null,
          },
        }}
      />,
    );
    expect(screen.getByText("Gratis")).toBeTruthy();
    expect(screen.getByText("Valor Declarado")).toBeTruthy();
    expect(screen.getByText(amount(750.25))).toBeTruthy();
    expect(screen.getByText(amount(60750.25))).toBeTruthy();
  });

  it("applies the quoted promotion only to standard shipping", () => {
    const { rerender } = render(
      <OrderSummary shippingMethod="standard" quote={quote} />,
    );
    expect(screen.getByText("Envío estándar")).toBeTruthy();
    expect(screen.getByText("Gratis")).toBeTruthy();
    expect(screen.getAllByText(amount(60000))).toHaveLength(3);

    rerender(<OrderSummary shippingMethod="express" quote={quote} />);
    expect(screen.getByText("Envío express")).toBeTruthy();
    expect(screen.getByText(amount(12000))).toBeTruthy();
    expect(screen.getByText(amount(72000))).toBeTruthy();
    expect(screen.queryByText("Gratis")).toBeNull();
  });

  it("shows the selected variants as text and preserves quantities", () => {
    render(<OrderSummary shippingMethod="standard" quote={quote} />);
    expect(screen.getByText("Talle: 16 • Material: Plata")).toBeTruthy();
    expect(screen.getByText("Cant: 2")).toBeTruthy();
    expect(screen.queryByText(/\[object Object\]/)).toBeNull();
  });

  it("leaves shipping and total pending when there is no current quote", () => {
    render(<OrderSummary shippingMethod="standard" quote={null} />);
    expect(screen.getAllByText("A calcular")).toHaveLength(2);
    expect(screen.queryByText(amount(5000))).toBeNull();
    expect(screen.queryByText(amount(65000))).toBeNull();
  });

  it("uses the server subtotal and rate instead of local cart prices", () => {
    render(
      <OrderSummary
        shippingMethod="express"
        quote={{ ...quote, subtotal: 61000 }}
      />,
    );
    expect(screen.getByText(amount(61000))).toBeTruthy();
    expect(screen.getByText(amount(73000))).toBeTruthy();
    expect(screen.queryByText(amount(72000))).toBeNull();
  });
});
