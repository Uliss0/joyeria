// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ShippingQuote } from "@/lib/checkout-pricing";
import type { ShippingInfo } from "../types";
import { ShippingStep } from "./ShippingStep";

const shipping: ShippingInfo = {
  email: "ana@example.test",
  firstName: "Ana",
  lastName: "Pérez",
  address1: "Calle 100",
  address2: "",
  city: "Córdoba",
  state: "Córdoba",
  zipCode: "5000",
  phone: "3515551234",
  saveAddress: false,
  shippingMethod: "standard",
  insuranceSelected: false,
};
function quote(required = false, available = true): ShippingQuote {
  return {
    subtotal: 30000,
    freeShippingThreshold: 50000,
    expiresAt: new Date(Date.now() + 60000).toISOString(),
    options: [
      {
        method: "standard",
        label: "Envío estándar",
        cost: 5000,
        originalCost: 5000,
        estimatedDelivery: "A confirmar",
        source: "fixed",
        freeShipping: false,
      },
    ],
    insurance: {
      available,
      required,
      selected: required,
      cost: required ? 350 : 0,
      quotedCost: available ? 350 : 0,
      declaredValue: 30000,
      maxDeclaredValue: available ? 100000 : null,
      label: "Valor Declarado",
      terms: "Condiciones del servicio contratado",
      unavailableReason: available
        ? null
        : "Pendiente de confirmación del servicio",
    },
  };
}
beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Valor Declarado selection", () => {
  it("lets the customer remove an optional selection after the cart exceeds the coverage limit", () => {
    const change = vi.fn();
    const next = vi.fn();
    render(
      <ShippingStep
        initialData={{ ...shipping, insuranceSelected: true }}
        quote={null}
        quoteError="La compra supera el límite de cobertura."
        onNext={next}
        onDraftChange={change}
      />,
    );
    expect(
      screen.getByRole("button", { name: /Continuar al pago/ }),
    ).toBeDisabled();
    fireEvent.click(
      screen.getByRole("button", {
        name: /Quitar solicitud de Valor Declarado/,
      }),
    );
    expect(change).toHaveBeenLastCalledWith(
      expect.objectContaining({ insuranceSelected: false }),
    );
    expect(next).not.toHaveBeenCalled();
  });
  it("shows its potential cost and requests a new quote when the customer adds it", () => {
    const change = vi.fn();
    render(
      <ShippingStep
        initialData={shipping}
        quote={quote()}
        onNext={vi.fn()}
        onDraftChange={change}
      />,
    );
    const checkbox = screen.getByRole("checkbox", { name: /Valor Declarado/ });
    expect(checkbox).not.toBeChecked();
    expect(
      screen.getByText(/La cobertura se contrata al despachar/),
    ).toBeTruthy();
    fireEvent.click(checkbox);
    expect(change).toHaveBeenLastCalledWith(
      expect.objectContaining({ insuranceSelected: true }),
    );
  });

  it("keeps required coverage selected and includes it in the submitted shipping data", async () => {
    const next = vi.fn();
    const change = vi.fn();
    render(
      <ShippingStep
        initialData={shipping}
        quote={quote(true)}
        onNext={next}
        onDraftChange={change}
      />,
    );
    const checkbox = screen.getByRole("checkbox", { name: /Valor Declarado/ });
    expect(checkbox).toBeChecked();
    expect(checkbox).toBeDisabled();
    await waitFor(() =>
      expect(change).toHaveBeenCalledWith(
        expect.objectContaining({ insuranceSelected: true }),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: /Continuar al pago/ }));
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ insuranceSelected: true }),
    );
  });

  it("explains unavailable coverage and prevents selecting it", () => {
    render(
      <ShippingStep
        initialData={shipping}
        quote={quote(false, false)}
        onNext={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("checkbox", { name: /Valor Declarado/ }),
    ).toBeDisabled();
    expect(
      screen.getByText("Pendiente de confirmación del servicio"),
    ).toBeTruthy();
  });
});

describe("MiCorreo structured address", () => {
  it("shows the API address fields before the postal code produces its first quote", () => {
    render(<ShippingStep workflow="api" quote={null} onNext={vi.fn()} />);
    expect(screen.getByLabelText("Calle *")).toBeInTheDocument();
    expect(screen.getByLabelText("Altura *")).toBeInTheDocument();
    expect(screen.queryByLabelText("Dirección *")).not.toBeInTheDocument();
  });
  it("requires separate street and number before continuing with an API shipment", () => {
    const next = vi.fn();
    render(
      <ShippingStep
        initialData={shipping}
        quote={{ ...quote(), workflow: "api" }}
        onNext={next}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Continuar al pago/ }));
    expect(screen.getByText("Calle es requerida")).toBeInTheDocument();
    expect(screen.getByText("Altura es requerida")).toBeInTheDocument();
    expect(next).not.toHaveBeenCalled();
  });

  it("preserves the full structured destination and derives its display address", () => {
    const next = vi.fn();
    render(
      <ShippingStep
        initialData={{
          ...shipping,
          streetName: "San Martín",
          streetNumber: "123",
          floor: "2",
          apartment: "B",
        }}
        quote={{ ...quote(), workflow: "api" }}
        onNext={next}
      />,
    );
    expect(screen.getByLabelText("Altura *")).toHaveAttribute(
      "maxLength",
      "30",
    );
    expect(screen.getByLabelText("Piso (opcional)")).toHaveAttribute(
      "maxLength",
      "3",
    );
    fireEvent.click(screen.getByRole("button", { name: /Continuar al pago/ }));
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({
        streetName: "San Martín",
        streetNumber: "123",
        floor: "2",
        apartment: "B",
        address1: "San Martín 123",
        address2: "Piso 2, Dpto B",
      }),
    );
  });
});
