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
import { BulkShippingPanel, type BulkShippingOrder } from "./BulkShippingPanel";

const fetchMock = vi.fn();
const onUpdated = vi.fn();
const base: BulkShippingOrder = {
  id: "order-1",
  orderNumber: "MOK-001",
  status: "CONFIRMED",
  contactEmail: "recipient@example.test",
  shippingExportedAt: null,
  shippingAddress: {
    firstName: "Ana",
    lastName: "Pérez",
    address1: "Calle Uno 123",
    address2: "",
    city: "Córdoba",
    state: "Córdoba",
    zipCode: "5000",
    phone: "3515551234",
  },
};
let preview: unknown;
let postResult: unknown;
let history: unknown[];
function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  preview = {
    orders: [
      {
        id: base.id,
        orderNumber: base.orderNumber,
        status: "CONFIRMED",
        eligible: true,
        issues: [],
        preparation: {
          streetName: "Calle Uno",
          streetNumber: "123",
          provinceCode: "X",
          weightGrams: 500,
          heightCm: 10,
          widthCm: 20,
          lengthCm: 30,
          declaredValue: 30000,
        },
      },
    ],
    format: { ready: true, message: "Plantilla de MiCorreo configurada." },
  };
  postResult = {
    batch: { id: "batch-1", filename: "envios-001.csv" },
    downloadUrl: "/api/admin/shipping/batches/batch-1/download",
  };
  history = [];
  fetchMock.mockImplementation(async (url: string, request?: RequestInit) => {
    if (url.includes("/preview?")) return json(preview);
    if (request?.method === "PATCH") return json({ preparation: {} });
    if (request?.method === "POST") return json(postResult);
    return json({ batches: history });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function review() {
  fireEvent.click(
    screen.getByRole("checkbox", { name: "Seleccionar MOK-001" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Revisar selección" }));
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Generar archivo para MiCorreo" }),
    ).toBeEnabled(),
  );
}

describe("MiCorreo bulk shipping workflow", () => {
  it("loads the server package defaults and real goods value before editing a newly selected order", async () => {
    render(<BulkShippingPanel orders={[base]} onUpdated={onUpdated} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Preparar datos de MOK-001" }),
    );
    const weight = await screen.findByRole("spinbutton", {
      name: "Peso embalado (gramos)",
    });
    expect(weight).toHaveValue(500);
    const declared = screen.getByRole("spinbutton", {
      name: "Valor real del contenido (ARS)",
    });
    expect(declared).toHaveValue(30000);
    expect(declared).toHaveAttribute("readonly");
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).includes("/preview?ids=order-1"),
      ),
    ).toBe(true);
  });
  it("selects only confirmed or preparing CSV orders without a tracking code", async () => {
    render(
      <BulkShippingPanel
        orders={[
          base,
          {
            ...base,
            id: "order-2",
            orderNumber: "MOK-002",
            shippingWorkflow: "api",
          },
          { ...base, id: "order-3", orderNumber: "MOK-003", status: "SHIPPED" },
        ]}
        onUpdated={onUpdated}
      />,
    );
    expect(
      screen.getByRole("checkbox", { name: "Seleccionar MOK-002" }),
    ).toBeDisabled();
    expect(
      screen.queryByRole("checkbox", { name: "Seleccionar MOK-003" }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Seleccionar disponibles" }),
    );
    expect(
      screen.getByRole("checkbox", { name: "Seleccionar MOK-001" }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Seleccionar MOK-002" }),
    ).not.toBeChecked();
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/shipping/batches",
        expect.anything(),
      ),
    );
  });

  it("prepares a local download without changing fulfilment or sending a shipment notification", async () => {
    render(<BulkShippingPanel orders={[base]} onUpdated={onUpdated} />);
    await review();
    fireEvent.click(
      screen.getByRole("button", { name: "Generar archivo para MiCorreo" }),
    );
    const link = await screen.findByRole("link", {
      name: "Descargar archivo preparado",
    });
    expect(link).toHaveAttribute(
      "href",
      "/api/admin/shipping/batches/batch-1/download",
    );
    const post = fetchMock.mock.calls.find(
      ([, request]) => request?.method === "POST",
    );
    expect(JSON.parse(post![1].body)).toEqual({
      orderIds: ["order-1"],
      confirmReexport: false,
    });
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).includes("/api/admin/orders/"),
      ),
    ).toBe(false);
    expect(onUpdated).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent(
      "todavía no se registró ningún despacho",
    );
  });

  it("blocks export when the template or recipient data needs review", async () => {
    preview = {
      orders: [
        {
          id: base.id,
          orderNumber: base.orderNumber,
          status: "CONFIRMED",
          eligible: false,
          issues: ["Falta la altura del domicilio"],
        },
      ],
      format: {
        ready: false,
        message: "Cargá la plantilla oficial antes de exportar.",
      },
    };
    render(<BulkShippingPanel orders={[base]} onUpdated={onUpdated} />);
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Seleccionar MOK-001" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Revisar selección" }));
    expect(
      await screen.findByText("Falta la altura del domicilio"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Cargá la plantilla oficial antes de exportar."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Generar archivo para MiCorreo" }),
    ).toBeDisabled();
  });

  it("saves preparation separately and requires a fresh review after editing", async () => {
    render(<BulkShippingPanel orders={[base]} onUpdated={onUpdated} />);
    await review();
    fireEvent.click(
      screen.getByRole("button", { name: "Preparar datos de MOK-001" }),
    );
    expect(screen.getByRole("textbox", { name: "Calle" })).toHaveValue(
      "Calle Uno",
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Altura" }), {
      target: { value: "456" },
    });
    fireEvent.change(
      screen.getByRole("spinbutton", { name: "Peso embalado (gramos)" }),
      { target: { value: "750" } },
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Guardar datos de preparación" }),
    );
    await waitFor(() => expect(onUpdated).toHaveBeenCalledTimes(1));
    const patch = fetchMock.mock.calls.find(
      ([, request]) => request?.method === "PATCH",
    );
    expect(patch![0]).toBe("/api/admin/orders/order-1/shipping");
    expect(JSON.parse(patch![1].body)).toMatchObject({
      streetNumber: "456",
      weightGrams: 750,
      provinceCode: "X",
      recipientEmail: "recipient@example.test",
    });
    expect(
      screen.getByRole("button", { name: "Generar archivo para MiCorreo" }),
    ).toBeDisabled();
  });

  it("requires explicit reexport confirmation and offers the original batch without creating another", async () => {
    history = [
      {
        id: "old-batch",
        createdAt: "2026-11-04T12:00:00Z",
        status: "EXPORTED",
        filename: "original.csv",
        orderCount: 1,
        orderNumbers: [base.orderNumber],
      },
    ];
    render(
      <BulkShippingPanel
        orders={[{ ...base, shippingExportedAt: "2026-11-04T12:00:00Z" }]}
        onUpdated={onUpdated}
      />,
    );
    const oldLink = await screen.findByRole("link", {
      name: "Volver a descargar",
    });
    expect(oldLink).toHaveAttribute(
      "href",
      "/api/admin/shipping/batches/old-batch/download",
    );
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Seleccionar MOK-001" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Revisar selección" }));
    await screen.findByText("MOK-001 · Datos completos");
    expect(
      screen.getByRole("button", { name: "Generar archivo para MiCorreo" }),
    ).toBeDisabled();
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /Hay pedidos incluidos en archivos anteriores/,
      }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Generar archivo para MiCorreo" }),
    );
    await screen.findByRole("link", { name: "Descargar archivo preparado" });
    const post = fetchMock.mock.calls.find(
      ([, request]) => request?.method === "POST",
    );
    expect(JSON.parse(post![1].body).confirmReexport).toBe(true);
    expect(
      fetchMock.mock.calls.filter(([, request]) => request?.method === "POST"),
    ).toHaveLength(1);
  });

  it("rejects an unexpected external download URL and retains server validation messages", async () => {
    postResult = {
      batch: { id: "batch-1", filename: "export.csv" },
      downloadUrl: "https://elsewhere.example/data.csv",
    };
    render(<BulkShippingPanel orders={[base]} onUpdated={onUpdated} />);
    await review();
    fireEvent.click(
      screen.getByRole("button", { name: "Generar archivo para MiCorreo" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "La descarga no está disponible",
    );
    expect(
      screen.queryByRole("link", { name: "Descargar archivo preparado" }),
    ).not.toBeInTheDocument();
  });
});
