// @vitest-environment jsdom

import { webcrypto } from "node:crypto";
import { TextEncoder } from "node:util";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useCartStore, type CartItem } from "@/shared/store/cartStore";
import { formatCurrency } from "@/lib/orders";
import Checkout from "./Checkout";
import type { ShippingInfo } from "./types";
import type { ShippingQuote } from "@/lib/checkout-pricing";

const mocks = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("next/image", () => ({ default: () => null }));

const item: CartItem = {
  id: "cart-ring-16",
  productId: "ring",
  name: "Anillo",
  slug: "anillo",
  image: "/rings-collection.webp",
  quantity: 2,
  price: 30000.25,
  variants: { Talle: "16", Material: "Plata" },
  maxStock: 5,
};
const shipping: ShippingInfo = {
  email: "comprador@example.test",
  firstName: "Ana",
  lastName: "Pérez",
  address1: "Av. Santa Fe 1000",
  address2: "Piso 2",
  city: "Buenos Aires",
  state: "Ciudad Autónoma de Buenos Aires",
  zipCode: "C1059ABC",
  phone: "+54 11 5555-1234",
  saveAddress: false,
  shippingMethod: "express",
};
const draftKey = "moksha-checkout-draft";
const amount = (value: number) => formatCurrency(value).replace(/\s+/g, " ");
const jsonResponse = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
function quoteResponse(init?: RequestInit) {
  const body = JSON.parse(String(init?.body)) as {
    items: Array<{ quantity: number }>;
  };
  const subtotal = body.items.reduce(
    (sum, entry) => sum + entry.quantity * item.price,
    0,
  );
  const freeShipping = subtotal >= 50000;
  const quote: ShippingQuote = {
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
    expiresAt: new Date(Date.now() + 60000).toISOString(),
    options: [
      {
        method: "standard",
        label: "Envío estándar",
        cost: freeShipping ? 0 : 5000,
        originalCost: 5000,
        estimatedDelivery: "5-7 días hábiles",
        source: "fixed",
        freeShipping,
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
  return jsonResponse({ quote });
}

const domMethods = [
  "scrollIntoView",
  "hasPointerCapture",
  "releasePointerCapture",
] as const;
const originalMethods = new Map(
  domMethods.map((name) => [
    name,
    Object.getOwnPropertyDescriptor(Element.prototype, name),
  ]),
);

beforeAll(() => {
  // jsdom has no layout or pointer capture; Select still uses its real keyboard/option handlers.
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    value: () => undefined,
  });
  Object.defineProperty(Element.prototype, "hasPointerCapture", {
    configurable: true,
    value: () => false,
  });
  Object.defineProperty(Element.prototype, "releasePointerCapture", {
    configurable: true,
    value: () => undefined,
  });
});
afterAll(() => {
  for (const name of domMethods) {
    const descriptor = originalMethods.get(name);
    if (descriptor) Object.defineProperty(Element.prototype, name, descriptor);
    else delete (Element.prototype as unknown as Record<string, unknown>)[name];
  }
});

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  useCartStore.setState({ items: [{ ...item }], isOpen: false });
  mocks.push.mockReset();
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("TextEncoder", TextEncoder);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "/api/shipping/quote") return quoteResponse(init);
      throw new Error(`Unexpected request: ${String(input)}`);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function saveDraft(
  customerId: string,
  draftShipping: unknown = shipping,
  paymentMethod = "TRANSFERENCIA",
) {
  sessionStorage.setItem(
    draftKey,
    JSON.stringify({
      customerId,
      shipping: draftShipping,
      payment: { paymentMethod },
      currentStep: "review",
    }),
  );
}

async function completeShipping() {
  await screen.findByLabelText(/^Email/);
  fireEvent.change(screen.getByLabelText(/^Email/), {
    target: { value: ` ${shipping.email} ` },
  });
  fireEvent.change(screen.getByLabelText(/^Nombre/), {
    target: { value: ` ${shipping.firstName} ` },
  });
  fireEvent.change(screen.getByLabelText(/^Apellido/), {
    target: { value: shipping.lastName },
  });
  fireEvent.change(screen.getByLabelText(/^Dirección \*/i), {
    target: { value: shipping.address1 },
  });
  fireEvent.change(screen.getByLabelText(/^Apartamento/), {
    target: { value: shipping.address2 },
  });
  fireEvent.change(screen.getByLabelText(/^Ciudad/), {
    target: { value: shipping.city },
  });
  fireEvent.keyDown(screen.getByRole("combobox", { name: /^Provincia/ }), {
    key: "ArrowDown",
  });
  fireEvent.click(await screen.findByRole("option", { name: shipping.state }));
  fireEvent.change(screen.getByLabelText(/^Código postal/), {
    target: { value: "c1059 abc" },
  });
  fireEvent.change(screen.getByLabelText(/^Teléfono/), {
    target: { value: shipping.phone },
  });
  fireEvent.click(await screen.findByRole("radio", { name: /Envío express/ }));
}

async function advanceFromShippingToReview() {
  fireEvent.click(screen.getByRole("button", { name: "Continuar al pago" }));
  const transfer = await screen.findByRole("radio", {
    name: /Transferencia bancaria/,
  });
  expect((transfer as HTMLInputElement).checked).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  await screen.findByRole("heading", { name: "Revisar y confirmar" });
}

describe("checkout purchase flow", () => {
  it("keeps shipping while navigating back, retries the same order, and clears the cart only after success", async () => {
    const orderBodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === "/api/shipping/quote") return quoteResponse(init);
        if (String(input) === "/api/orders" && init?.method === "POST") {
          orderBodies.push(JSON.parse(String(init.body)));
          if (orderBodies.length === 1)
            return jsonResponse(
              { message: "Servicio temporalmente no disponible." },
              503,
            );
          return jsonResponse(
            {
              order: {
                id: "order-1",
                paymentMethod: "TRANSFERENCIA",
                status: "PENDING",
              },
            },
            201,
          );
        }
        throw new Error(`Unexpected request: ${String(input)}`);
      }),
    );
    render(<Checkout customerId="customer-1" />);
    await completeShipping();
    expect(await screen.findByText(amount(72000.5))).toBeTruthy();
    await advanceFromShippingToReview();
    expect(screen.getByText(amount(72000.5))).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Volver" }));
    await screen.findByRole("radio", { name: /Transferencia bancaria/ });
    fireEvent.click(screen.getByRole("button", { name: "Volver" }));
    expect(
      ((await screen.findByLabelText(/^Email/)) as HTMLInputElement).value,
    ).toBe(shipping.email);
    expect((screen.getByLabelText(/^Nombre/) as HTMLInputElement).value).toBe(
      "Ana",
    );
    expect(
      (screen.getByLabelText(/^Código postal/) as HTMLInputElement).value,
    ).toBe("C1059ABC");
    expect(
      (screen.getByRole("radio", { name: /Envío express/ }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    await advanceFromShippingToReview();
    expect(orderBodies).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Registrar pedido" }));
    await screen.findByText("Servicio temporalmente no disponible.");
    expect(useCartStore.getState().items).toHaveLength(1);
    expect(mocks.push).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Registrar pedido" }));
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith(
        "/checkout/success?orderId=order-1",
      ),
    );
    expect(useCartStore.getState().items).toHaveLength(0);
    expect(sessionStorage.getItem(draftKey)).toBeNull();
    expect(orderBodies).toHaveLength(2);
    expect(orderBodies[1].idempotencyKey).toBe(orderBodies[0].idempotencyKey);
    expect(orderBodies[1]).toMatchObject({
      expectedTotal: 72000.5,
      shippingData: shipping,
      paymentData: { paymentMethod: "TRANSFERENCIA" },
      items: [
        {
          productId: "ring",
          quantity: 2,
          variants: { Talle: "16", Material: "Plata" },
        },
      ],
    });
    expect(orderBodies[1].items).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ price: expect.anything() }),
      ]),
    );
  }, 15000);

  it("restores a same-customer draft to review with its selected shipping amount", async () => {
    saveDraft("customer-1");
    render(<Checkout customerId="customer-1" />);
    await screen.findByRole("heading", { name: "Revisar y confirmar" });
    expect(screen.getByText(shipping.email)).toBeTruthy();
    expect(await screen.findByText(amount(72000.5))).toBeTruthy();
    expect(useCartStore.getState().items).toHaveLength(1);
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("asks for a current payment method when an old checkout draft used Clover", async () => {
    saveDraft("customer-1", shipping, "CLOVER");
    render(<Checkout customerId="customer-1" />);

    const transfer = await screen.findByRole<HTMLInputElement>("radio", {
      name: /Transferencia bancaria/,
    });
    expect(transfer.checked).toBe(true);
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    expect(
      screen.queryByRole("heading", { name: "Revisar y confirmar" }),
    ).toBeNull();
    const continueButton = screen.getByRole<HTMLButtonElement>("button", {
      name: "Continuar",
    });
    await waitFor(() => expect(continueButton.disabled).toBe(false));
    fireEvent.click(continueButton);
    await screen.findByRole("heading", { name: "Revisar y confirmar" });
    expect(screen.getByText(shipping.email)).toBeTruthy();
  });

  it("blocks confirmation while obtaining a quote for a changed cart", async () => {
    saveDraft("customer-1");
    let finishQuote!: (response: Response) => void;
    let pendingRequest: RequestInit | undefined;
    let quoteCount = 0;
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === "/api/shipping/quote") {
          quoteCount += 1;
          if (quoteCount === 1) return quoteResponse(init);
          pendingRequest = init;
          return new Promise<Response>((resolve) => {
            finishQuote = resolve;
          });
        }
        throw new Error(`Unexpected request: ${String(input)}`);
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<Checkout customerId="customer-1" />);
    const button = await screen.findByRole("button", {
      name: "Registrar pedido",
    });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    await screen.findByText(amount(72000.5));
    expect((button as HTMLButtonElement).disabled).toBe(false);
    act(() => useCartStore.setState({ items: [{ ...item, quantity: 1 }] }));
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(
      fetchMock.mock.calls.every(([input]) => input === "/api/shipping/quote"),
    ).toBe(true);
    await waitFor(() => expect(quoteCount).toBe(2));
    expect(JSON.parse(String(pendingRequest?.body)).items).toEqual([
      { productId: "ring", quantity: 1 },
    ]);
    await act(async () => {
      finishQuote(quoteResponse(pendingRequest));
    });
    await screen.findByText(amount(42000.25));
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it("starts fresh when a draft belongs to another customer", async () => {
    saveDraft("previous-customer");
    render(<Checkout customerId="customer-1" />);
    expect(
      ((await screen.findByLabelText(/^Email/)) as HTMLInputElement).value,
    ).toBe("");
    expect(
      screen.queryByRole("heading", { name: "Revisar y confirmar" }),
    ).toBeNull();
    expect(JSON.parse(sessionStorage.getItem(draftKey)!)).toMatchObject({
      customerId: "customer-1",
      shipping: null,
    });
    expect(useCartStore.getState().items).toHaveLength(1);
  });

  it.each([
    "{broken-json",
    JSON.stringify({
      customerId: "customer-1",
      shipping: { firstName: 123 },
      currentStep: "review",
    }),
  ])(
    "recovers from an invalid draft without losing the cart",
    async (draft) => {
      sessionStorage.setItem(draftKey, draft);
      render(<Checkout customerId="customer-1" />);
      expect(
        ((await screen.findByLabelText(/^Email/)) as HTMLInputElement).value,
      ).toBe("");
      expect(useCartStore.getState().items).toHaveLength(1);
      expect(mocks.push).not.toHaveBeenCalled();
    },
  );

  it("opens the real cart state when editing and prevents empty-cart checkout", async () => {
    render(<Checkout customerId="customer-1" />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Editar carrito" }),
    );
    expect(useCartStore.getState().isOpen).toBe(true);
    expect(mocks.push).not.toHaveBeenCalled();
    act(() => useCartStore.getState().clearCart());
    await screen.findByRole("heading", { name: "Tu carrito está vacío" });
    expect(
      screen.queryByRole("button", { name: "Continuar al pago" }),
    ).toBeNull();
  });
});
