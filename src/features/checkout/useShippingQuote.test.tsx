// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ShippingQuote } from "@/lib/checkout-pricing";
import { useShippingQuote } from "./useShippingQuote";
import type { CheckoutItem, ShippingInfo } from "./types";

const item: CheckoutItem = {
  id: "ring",
  productId: "ring",
  name: "Anillo",
  slug: "anillo",
  price: 30000,
  quantity: 1,
  image: "/ring.jpg",
  variants: {},
  maxStock: 5,
};
const shipping: Partial<ShippingInfo> = {
  address1: "Calle 123",
  address2: "",
  city: "Córdoba",
  state: "Córdoba",
  zipCode: "5000",
};
function quote(subtotal = 30000, duration = 60000): ShippingQuote {
  return {
    subtotal,
    insurance: {
      available: false,
      required: false,
      selected: false,
      cost: 0,
      quotedCost: 0,
      declaredValue: subtotal,
      maxDeclaredValue: null,
      label: "Valor Declarado",
      terms: "",
      unavailableReason: "No disponible",
    },
    freeShippingThreshold: 50000,
    expiresAt: new Date(Date.now() + duration).toISOString(),
    options: [
      {
        method: "standard",
        label: "Envío estándar",
        cost: subtotal >= 50000 ? 0 : 5000,
        originalCost: 5000,
        estimatedDelivery: "A confirmar",
        source: "fixed",
        freeShipping: subtotal >= 50000,
      },
    ],
  };
}
function response(value: ShippingQuote) {
  return new Response(JSON.stringify({ quote: value }), {
    headers: { "Content-Type": "application/json" },
  });
}
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.useFakeTimers();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("server shipping quote", () => {
  it("invalidates the previous quote when Valor Declarado is selected and sends the preference", async () => {
    const insured = quote();
    insured.insurance = {
      ...insured.insurance,
      available: true,
      selected: true,
      cost: 350.25,
      quotedCost: 350.25,
      maxDeclaredValue: 100000,
      terms: "Condiciones del servicio confirmado",
      unavailableReason: null,
    };
    fetchMock.mockResolvedValueOnce(response(quote()));
    fetchMock.mockResolvedValueOnce(response(insured));
    const { result, rerender } = renderHook(
      ({ selected }) =>
        useShippingQuote(
          { ...shipping, insuranceSelected: selected },
          [item],
          true,
        ),
      { initialProps: { selected: false } },
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(result.current.quote?.insurance.selected).toBe(false);
    rerender({ selected: true });
    expect(result.current.quote).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).insuranceSelected).toBe(
      true,
    );
    expect(result.current.quote?.insurance.cost).toBe(350.25);
  });

  it("rejects quotes that omit the insurance calculation instead of allowing an incomplete total", async () => {
    const incomplete = quote() as Partial<ShippingQuote>;
    delete incomplete.insurance;
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ quote: incomplete })),
    );
    const { result } = renderHook(() =>
      useShippingQuote(shipping, [item], true),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(result.current.quote).toBeNull();
    expect(result.current.error).toMatch(/cotización vigente/);
  });

  it("waits for a valid postal code and debounces requests without sending local prices", async () => {
    fetchMock.mockResolvedValue(response(quote()));
    const { result, rerender } = renderHook(
      ({ destination }) => useShippingQuote(destination, [item], true),
      {
        initialProps: { destination: { ...shipping, zipCode: "50" } },
      },
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.quote).toBeNull();
    rerender({ destination: { ...shipping, zipCode: "x5000 abc" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(349);
    });
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(result.current.quote?.subtotal).toBe(30000);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      zipCode: "X5000ABC",
      insuranceSelected: false,
      items: [{ productId: "ring", quantity: 1 }],
    });
  });

  it("immediately invalidates an edited destination and discards an older response", async () => {
    let first!: (value: Response) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          first = resolve;
        }),
    );
    fetchMock.mockResolvedValueOnce(response(quote(31000)));
    const { result, rerender } = renderHook(
      ({ destination }) => useShippingQuote(destination, [item], true),
      {
        initialProps: { destination: shipping },
      },
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    const firstSignal = fetchMock.mock.calls[0][1].signal as AbortSignal;
    rerender({
      destination: { ...shipping, zipCode: "8000", address1: "Otra calle 1" },
    });
    expect(firstSignal.aborted).toBe(true);
    expect(result.current.quote).toBeNull();
    expect(result.current.loading).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(result.current.quote?.subtotal).toBe(31000);
    await act(async () => {
      first(response(quote(30000)));
    });
    expect(result.current.quote?.subtotal).toBe(31000);
  });

  it("clears the previous rate immediately when quantities change and obtains the new promotion", async () => {
    fetchMock.mockResolvedValueOnce(response(quote()));
    fetchMock.mockResolvedValueOnce(response(quote(60000)));
    const { result, rerender } = renderHook(
      ({ items }) => useShippingQuote(shipping, items, true),
      {
        initialProps: { items: [item] },
      },
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(result.current.quote?.options[0].cost).toBe(5000);
    rerender({ items: [{ ...item, quantity: 2 }] });
    expect(result.current.quote).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(result.current.quote?.options[0]).toMatchObject({
      cost: 0,
      freeShipping: true,
    });
  });

  it("expires a quote and requires a successful retry before it can be used again", async () => {
    fetchMock.mockResolvedValueOnce(response(quote(30000, 1000)));
    const { result } = renderHook(() =>
      useShippingQuote(shipping, [item], true),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(result.current.quote).not.toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(651);
    });
    expect(result.current.quote).toBeNull();
    expect(result.current.error).toMatch(/venció/);
    fetchMock.mockResolvedValueOnce(response(quote()));
    act(() => result.current.retry());
    expect(result.current.quote).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(result.current.quote?.subtotal).toBe(30000);
    expect(result.current.error).toBeNull();
  });

  it("does not substitute local tariffs when the API fails", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ message: "Cotizador temporalmente no disponible." }),
        { status: 503 },
      ),
    );
    const { result } = renderHook(() =>
      useShippingQuote(shipping, [item], true),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(result.current.quote).toBeNull();
    expect(result.current.error).toBe("Cotizador temporalmente no disponible.");
    fetchMock.mockResolvedValueOnce(response(quote()));
    act(() => result.current.retry());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(result.current.quote?.options[0].cost).toBe(5000);
  });
});
