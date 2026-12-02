// @vitest-environment jsdom
import React from "react";
import { webcrypto } from "node:crypto";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCartStore } from "@/shared/store/cartStore";
import type {
  CheckoutItem,
  CheckoutOrderResponse,
  ShippingInfo,
} from "../types";
import { ReviewStep } from "./ReviewStep";
import type { ShippingQuote } from "@/lib/checkout-pricing";

const items: CheckoutItem[] = [
  {
    id: "cart-ring-16",
    productId: "ring-1",
    name: "Anillo de prueba",
    slug: "anillo-prueba",
    price: 125.5,
    quantity: 2,
    image: "/ring-fixture.jpg",
    variants: { Talle: "16" },
    maxStock: 5,
  },
];
const shipping: ShippingInfo = {
  email: "buyer@example.test",
  firstName: "Comprador",
  lastName: "Prueba",
  address1: "Calle de prueba 123",
  address2: "",
  city: "Bahía Blanca",
  state: "Buenos Aires",
  zipCode: "8000",
  phone: "123456789",
  saveAddress: false,
  shippingMethod: "standard",
};
function order(): CheckoutOrderResponse {
  return {
    id: "order-fixture-1",
    orderNumber: "MOK-FIXTURE-1",
    status: "PENDING",
    total: 5251,
    paymentMethod: "TRANSFERENCIA",
    trackingNumber: null,
    createdAt: "2026-11-03T12:00:00.000Z",
    shippingAddress: shipping,
    items: [
      {
        id: "line-1",
        productId: "ring-1",
        name: items[0].name,
        slug: items[0].slug,
        image: items[0].image,
        quantity: 2,
        price: 125.5,
      },
    ],
  };
}
function response(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}
function shippingQuote(
  expiresAt = new Date(Date.now() + 60000).toISOString(),
): ShippingQuote {
  return {
    subtotal: 251,
    insurance: {
      available: false,
      required: false,
      selected: false,
      cost: 0,
      quotedCost: 0,
      declaredValue: 251,
      maxDeclaredValue: null,
      label: "Valor Declarado",
      terms: "",
      unavailableReason: "No disponible",
    },
    freeShippingThreshold: 50000,
    expiresAt,
    options: [
      {
        method: "standard",
        label: "Envío estándar",
        cost: 5000,
        originalCost: 5000,
        estimatedDelivery: "5-7 días hábiles",
        source: "fixed",
        freeShipping: false,
      },
    ],
  };
}
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  sessionStorage.clear();
  localStorage.clear();
  vi.stubGlobal("crypto", webcrypto);
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  await useCartStore.persist.rehydrate();
  useCartStore.setState({ items: structuredClone(items) });
});
afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  sessionStorage.clear();
  useCartStore.setState({ items: [] });
  vi.unstubAllGlobals();
});

function show(paymentMethod: "TRANSFERENCIA" | "MODO" = "TRANSFERENCIA") {
  const complete = vi.fn();
  return {
    complete,
    ...render(
      <ReviewStep
        shippingData={shipping}
        paymentData={{ paymentMethod }}
        items={items}
        quote={shippingQuote()}
        onComplete={complete}
        onBack={vi.fn()}
      />,
    ),
  };
}
function submittedRequest(index = 0) {
  expect(fetchMock.mock.calls[index][0]).toBe("/api/orders");
  const options = fetchMock.mock.calls[index][1] as RequestInit;
  expect(options.method).toBe("POST");
  return JSON.parse(options.body as string);
}

describe("ReviewStep purchase submission", () => {
  it("submits MODO and passes the hosted checkout from the server to the next step", async () => {
    const modoOrder = { ...order(), paymentMethod: "MODO" };
    const url = "https://site.preprod.modo.com.ar/checkout?id=request-1";
    fetchMock.mockResolvedValue(
      response({ order: modoOrder, checkout: { url } }),
    );
    const { complete } = show("MODO");
    fireEvent.click(screen.getByRole("button", { name: "Pagá con MODO" }));

    await waitFor(() => expect(complete).toHaveBeenCalledWith(modoOrder, url));
    expect(submittedRequest().paymentData).toEqual({ paymentMethod: "MODO" });
  });

  it("includes the quoted Valor Declarado in the exact total and submits the effective selection", async () => {
    const quote = shippingQuote();
    quote.insurance = {
      ...quote.insurance,
      available: true,
      required: true,
      selected: true,
      cost: 123.45,
      quotedCost: 123.45,
      maxDeclaredValue: 100000,
      terms: "Condiciones confirmadas con Correo",
      unavailableReason: null,
    };
    fetchMock.mockResolvedValue(response({ order: order() }));
    const complete = vi.fn();
    render(
      <ReviewStep
        shippingData={{ ...shipping, insuranceSelected: false }}
        paymentData={{ paymentMethod: "TRANSFERENCIA" }}
        items={items}
        quote={quote}
        onComplete={complete}
        onBack={vi.fn()}
      />,
    );
    expect(screen.getByText(/Se contrata al despachar/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Registrar pedido/i }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    expect(submittedRequest().expectedTotal).toBe(5374.45);
    expect(submittedRequest().shippingData.insuranceSelected).toBe(true);
  });

  it("submits an exact amount in cents for decimal product and shipping prices", async () => {
    const quote = shippingQuote();
    quote.subtotal = 1000.01;
    quote.options[0].cost = 5000.02;
    quote.options[0].originalCost = 5000.02;
    fetchMock.mockResolvedValue(response({ order: order() }));
    const complete = vi.fn();
    render(
      <ReviewStep
        shippingData={shipping}
        paymentData={{ paymentMethod: "TRANSFERENCIA" }}
        items={items}
        quote={quote}
        onComplete={complete}
        onBack={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Registrar pedido/i }));
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    expect(submittedRequest().expectedTotal).toBe(6000.03);
  });

  it("blocks confirmation without a current shipping quote", () => {
    render(
      <ReviewStep
        shippingData={shipping}
        paymentData={{ paymentMethod: "TRANSFERENCIA" }}
        items={items}
        quote={null}
        onComplete={vi.fn()}
        onBack={vi.fn()}
      />,
    );
    const button = screen.getByRole("button", { name: /Registrar pedido/i });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getAllByText("A calcular")).toHaveLength(3);
  });

  it("checks expiration again when confirming, even before the parent updates", async () => {
    render(
      <ReviewStep
        shippingData={shipping}
        paymentData={{ paymentMethod: "TRANSFERENCIA" }}
        items={items}
        quote={shippingQuote(new Date(Date.now() - 1000).toISOString())}
        onComplete={vi.fn()}
        onBack={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Registrar pedido/i }));
    await screen.findByText(/Necesitamos una cotización vigente/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("submits the displayed total and quantities once despite a rapid double click", async () => {
    let resolveRequest!: (value: Response) => void;
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveRequest = resolve;
        }),
    );
    const { complete } = show();
    const button = screen.getByRole("button", { name: /Registrar pedido/i });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(button).toBeDisabled();
    const sent = submittedRequest();
    expect(Number(sent.expectedTotal)).toBe(5251);
    expect(sent.items).toEqual([
      {
        productId: "ring-1",
        name: items[0].name,
        quantity: 2,
        variants: { Talle: "16" },
      },
    ]);
    expect(sent.idempotencyKey).toMatch(/^[a-f0-9-]{36}$/i);
    expect(complete).not.toHaveBeenCalled();
    await act(async () => {
      resolveRequest(response({ order: order() }));
    });
    await waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    expect(complete).toHaveBeenCalledWith(order());
  });

  it("reuses a persisted idempotency key after network failure and a remount for a manual payment", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Network fixture failed"));
    const first = show();
    fireEvent.click(screen.getByRole("button", { name: /Registrar pedido/i }));
    await screen.findByText("Network fixture failed");
    const firstRequest = submittedRequest();
    expect(first.complete).not.toHaveBeenCalled();
    const keyName = Object.keys(sessionStorage).find((key) =>
      /^moksha-checkout-idempotency:[a-f0-9]{64}$/.test(key),
    );
    expect(keyName).toBeDefined();
    expect(sessionStorage.getItem(keyName!)).toBe(firstRequest.idempotencyKey);
    first.unmount();

    fetchMock.mockResolvedValueOnce(response({ order: order() }));
    const retry = show();
    fireEvent.click(screen.getByRole("button", { name: /Registrar pedido/i }));
    await waitFor(() => expect(retry.complete).toHaveBeenCalledTimes(1));
    expect(submittedRequest(1).idempotencyKey).toBe(
      firstRequest.idempotencyKey,
    );
    expect(
      sessionStorage.getItem("moksha-checkout-order:order-fixture-1"),
    ).toBe(keyName!.split(":")[1]);
  });

  it("offers sign-in with a checkout return after a 401 without losing the cart", async () => {
    fetchMock.mockResolvedValue(response({ message: "Unauthorized" }, 401));
    const { complete } = show();
    fireEvent.click(screen.getByRole("button", { name: /Registrar pedido/i }));
    const link = await screen.findByRole("link", { name: /Iniciar sesión/i });
    const destination = new URL(
      link.getAttribute("href")!,
      "https://shop.example",
    );
    expect(destination.pathname).toBe("/auth/signin");
    expect(destination.searchParams.get("callbackUrl")).toBe("/checkout");
    expect(complete).not.toHaveBeenCalled();
    expect(useCartStore.getState().items).toEqual(items);
  });
});
