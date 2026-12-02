// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckoutOrderResponse } from "@/features/checkout/types";

const navigation = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => navigation.params,
}));

import { CheckoutSuccessClient } from "./CheckoutSuccessClient";

const digest = "a".repeat(64);
const orderKey = "moksha-checkout-order:order-fixture-1";
const idempotencyStorageKey = `moksha-checkout-idempotency:${digest}`;
const order: CheckoutOrderResponse = {
  id: "order-fixture-1",
  orderNumber: "MOK-FIXTURE-1",
  status: "PENDING",
  total: 5251,
  paymentMethod: "TRANSFERENCIA",
  trackingNumber: null,
  createdAt: "2026-11-03T12:00:00.000Z",
  shippingAddress: {
    firstName: "Comprador",
    lastName: "Prueba",
    city: "Bahía Blanca",
    state: "Buenos Aires",
    zipCode: "8000",
  },
  items: [],
};

function response(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  navigation.params = new URLSearchParams("orderId=order-fixture-1");
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  sessionStorage.setItem(orderKey, digest);
  sessionStorage.setItem(
    idempotencyStorageKey,
    "21e3c627-d37f-4e88-a9b2-acb40b4f82ad",
  );
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("CheckoutSuccessClient", () => {
  it("waits for MODO confirmation even when the buyer returns through the success URL", async () => {
    navigation.params.set("modo", "retorno");
    fetchMock.mockResolvedValue(
      response({
        order: {
          ...order,
          paymentMethod: "MODO",
          modoPayment: { status: "PROCESSING", installments: null },
        },
      }),
    );
    render(<CheckoutSuccessClient />);
    expect(
      await screen.findByText(/Estamos esperando la confirmación de MODO/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Pago confirmado" }),
    ).not.toBeInTheDocument();
    expect(sessionStorage.getItem(orderKey)).toBe(digest);
  });

  it("shows the confirmed installment count returned by the server", async () => {
    fetchMock.mockResolvedValue(
      response({
        order: {
          ...order,
          status: "CONFIRMED",
          paymentMethod: "MODO",
          modoPayment: { status: "ACCEPTED", installments: 3 },
        },
      }),
    );
    render(<CheckoutSuccessClient />);
    expect(
      await screen.findByRole("heading", { name: "Pago confirmado" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Cuotas:")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it("uses the server order to show a coordinated payment and clear its saved checkout key", async () => {
    navigation.params.set("status", "APPROVED");
    fetchMock.mockResolvedValue(response({ order }));
    render(<CheckoutSuccessClient />);

    await screen.findByRole("heading", { name: "Pedido registrado" });
    expect(
      screen.getByText(/Recibimos tu pedido con el pago pendiente/),
    ).toBeInTheDocument();
    expect(screen.getByText("Transferencia bancaria")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      "/api/orders/order-fixture-1",
      expect.objectContaining({ cache: "no-store" }),
    );
    await waitFor(() => expect(sessionStorage.getItem(orderKey)).toBeNull());
    expect(sessionStorage.getItem(idempotencyStorageKey)).toBeNull();
  });

  it("preserves the requested order and checkout key when sign-in is required", async () => {
    fetchMock.mockResolvedValue(response({ message: "Unauthorized" }, 401));
    render(<CheckoutSuccessClient />);

    const link = await screen.findByRole("link", { name: /Iniciar sesión/i });
    const destination = new URL(
      link.getAttribute("href")!,
      "https://shop.example",
    );
    expect(destination.pathname).toBe("/auth/signin");
    expect(destination.searchParams.get("callbackUrl")).toBe(
      "/checkout/success?orderId=order-fixture-1",
    );
    expect(sessionStorage.getItem(orderKey)).toBe(digest);
    expect(sessionStorage.getItem(idempotencyStorageKey)).not.toBeNull();
  });
});
