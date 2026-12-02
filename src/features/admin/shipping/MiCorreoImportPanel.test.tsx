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
import {
  MiCorreoImportPanel,
  type MiCorreoImportOrder,
} from "./MiCorreoImportPanel";
const fetchMock = vi.fn();
const updated = vi.fn();
const order: MiCorreoImportOrder = {
  id: "order-1",
  orderNumber: "MOK-001",
  status: "CONFIRMED",
  shippingWorkflow: "api",
  trackingNumber: null,
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockResolvedValue(
    new Response(
      JSON.stringify({
        result: { status: "IMPORTED" },
        message: "Registrado en MiCorreo; pendiente de pago y rótulo.",
      }),
      { status: 200 },
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe("MiCorreo API import operation", () => {
  it("refreshes the durable state after an uncertain response so the review actions become visible", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ message: "Revisá MiCorreo antes de reintentar." }),
        { status: 409 },
      ),
    );
    render(<MiCorreoImportPanel orders={[order]} onUpdated={updated} />);
    fireEvent.click(screen.getByRole("button", { name: "Enviar a MiCorreo" }));
    await waitFor(() => expect(updated).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("alert")).toHaveTextContent("Revisá MiCorreo");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("imports once from the panel without calling CSV or marking the order shipped", async () => {
    render(<MiCorreoImportPanel orders={[order]} onUpdated={updated} />);
    fireEvent.click(screen.getByRole("button", { name: "Enviar a MiCorreo" }));
    await waitFor(() => expect(updated).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "/api/admin/orders/order-1/shipping-import",
    );
    expect(fetchMock.mock.calls[0][1].method).toBe("POST");
    expect(screen.getByRole("status")).toHaveTextContent(
      "pendiente de pago y rótulo",
    );
  });
  it("does not offer import or CSV again when the outcome is unknown, and requires explicit portal review", () => {
    render(
      <MiCorreoImportPanel
        orders={[
          {
            ...order,
            shippingImport: {
              id: "import-1",
              status: "UNKNOWN",
              extOrderId: "order-1",
              attempts: 1,
            },
          },
        ]}
        onUpdated={updated}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Enviar a MiCorreo" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Usar CSV" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Guardar revisión de MiCorreo" }),
    ).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("keeps the CSV alternative for an order that has not been imported", async () => {
    render(<MiCorreoImportPanel orders={[order]} onUpdated={updated} />);
    fireEvent.click(screen.getByRole("button", { name: "Usar CSV" }));
    await waitFor(() => expect(updated).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][0]).toBe(
      "/api/admin/orders/order-1/shipping-workflow",
    );
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      workflow: "micorreo_csv",
    });
  });
  it("keeps payment and label completion separate after a successful import", () => {
    render(
      <MiCorreoImportPanel
        orders={[
          {
            ...order,
            shippingImport: {
              id: "import-1",
              status: "IMPORTED",
              extOrderId: "order-1",
              attempts: 1,
            },
          },
        ]}
        onUpdated={updated}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Enviar a MiCorreo" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Usar CSV" })).toBeDisabled();
    expect(
      screen.getByText(/Pendiente de pagar y obtener el rótulo/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Abrir MiCorreo" }),
    ).toHaveAttribute("href", "https://micorreo.correoargentino.com.ar/");
  });
});
