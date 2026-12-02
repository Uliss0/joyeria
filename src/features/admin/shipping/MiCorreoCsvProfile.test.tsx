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
import type { MiCorreoCsvProfile as CsvProfile } from "@/lib/shipping/csv-format";
import { MiCorreoCsvProfile } from "./MiCorreoCsvProfile";

const fields = [
  { key: "recipientName", label: "Nombre completo" },
  { key: "orderNumber", label: "Número de pedido" },
  { key: "constant", label: "Valor fijo" },
  { key: "blank", label: "Columna vacía" },
];
const template =
  '\uFEFF"Nombre; razón";"Referencia ""externa"""\r\n"CLIENTE PRIVADO";"fila que no debe enviarse"\r\n';
const saved: CsvProfile = {
  headers: ["Nombre", "Pedido"],
  delimiter: ";",
  includeBom: false,
  includeHeader: true,
  confirmed: true,
  weightUnit: "kg",
  decimalSeparator: ",",
  provinceFormat: "name",
  serviceValues: { standard: "", express: "" },
  columns: [
    { header: "Nombre", source: "recipientName" },
    { header: "Pedido", source: "orderNumber" },
  ],
};
let fetchMock: ReturnType<typeof vi.fn>;
function response(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status });
}
function file(content = template, name = "plantilla.csv") {
  const input = new File([content], name, { type: "text/csv" });
  Object.defineProperty(input, "arrayBuffer", {
    value: async () => new TextEncoder().encode(content).buffer,
  });
  return input;
}
beforeEach(() => {
  fetchMock = vi.fn(async (_url: string, options?: RequestInit) =>
    options?.method === "PUT"
      ? response({ profile: JSON.parse(options.body as string) })
      : response({ profile: null, fields }),
  );
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("MiCorreo CSV profile settings", () => {
  it("preserves quoted headers, separator and BOM while keeping sample rows local and requiring explicit confirmation", async () => {
    render(<MiCorreoCsvProfile />);
    const upload = await screen.findByLabelText(/Plantilla oficial CSV/);
    fireEvent.change(upload, { target: { files: [file()] } });
    const first = await screen.findByRole("combobox", {
      name: "Dato para columna 1: Nombre; razón",
    });
    const second = screen.getByRole("combobox", {
      name: 'Dato para columna 2: Referencia "externa"',
    });
    expect(screen.getByLabelText("Separador de columnas")).toHaveValue(";");
    expect(
      screen.getByRole("checkbox", { name: "UTF-8 con BOM" }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: /Verifiqué/ }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("button", { name: "Guardar formato CSV" }),
    ).toBeDisabled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.change(first, { target: { value: "recipientName" } });
    fireEvent.change(second, { target: { value: "orderNumber" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Verifiqué/ }));
    fireEvent.click(
      screen.getByRole("button", { name: "Guardar formato CSV" }),
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(body).toMatchObject({
      headers: ["Nombre; razón", 'Referencia "externa"'],
      delimiter: ";",
      includeBom: true,
      confirmed: true,
      columns: [
        { header: "Nombre; razón", source: "recipientName" },
        { header: 'Referencia "externa"', source: "orderNumber" },
      ],
    });
    expect(JSON.stringify(body)).not.toContain("CLIENTE PRIVADO");
    expect(JSON.stringify(body)).not.toContain("fila que no debe enviarse");
    expect(JSON.stringify(body)).not.toContain("plantilla.csv");
  });

  it("loads a saved format and requires confirmation again after changing a mapping or unit", async () => {
    fetchMock.mockResolvedValueOnce(response({ profile: saved, fields }));
    render(<MiCorreoCsvProfile />);
    await screen.findByRole("combobox", {
      name: "Dato para columna 1: Nombre",
    });
    expect(
      screen.getByRole("button", { name: "Guardar formato CSV" }),
    ).toBeEnabled();
    fireEvent.change(screen.getByLabelText(/Unidad de peso/), {
      target: { value: "g" },
    });
    expect(
      screen.getByRole("checkbox", { name: /Verifiqué/ }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("button", { name: "Guardar formato CSV" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /Verifiqué/ }));
    fireEvent.change(
      screen.getByRole("combobox", { name: "Dato para columna 2: Pedido" }),
      { target: { value: "constant" } },
    );
    expect(
      screen.getByRole("checkbox", { name: /Verifiqué/ }),
    ).not.toBeChecked();
    fireEvent.change(screen.getByLabelText("Valor fijo de la columna 2"), {
      target: { value: "D" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /Verifiqué/ }));
    fireEvent.click(
      screen.getByRole("button", { name: "Guardar formato CSV" }),
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).columns[1]).toEqual({
      header: "Pedido",
      source: "constant",
      value: "D",
    });
  });

  it("rejects a large or non-CSV file without sending it or replacing the current profile", async () => {
    fetchMock.mockResolvedValueOnce(response({ profile: saved, fields }));
    render(<MiCorreoCsvProfile />);
    const upload = await screen.findByLabelText(/Plantilla oficial CSV/);
    fireEvent.change(upload, {
      target: { files: [file("content", "plantilla.xlsx")] },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "plantilla .csv",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("combobox", { name: "Dato para columna 1: Nombre" }),
    ).toHaveValue("recipientName");
    const large = file();
    Object.defineProperty(large, "size", { value: 262145 });
    fireEvent.change(upload, { target: { files: [large] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("256 KB");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("shows a failed save and preserves the reviewed configuration for retry", async () => {
    fetchMock
      .mockResolvedValueOnce(response({ profile: saved, fields }))
      .mockResolvedValueOnce(
        response({ message: "La plantilla cambió; revisá el formato." }, 409),
      );
    render(<MiCorreoCsvProfile />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Guardar formato CSV" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "La plantilla cambió",
    );
    expect(screen.getByRole("checkbox", { name: /Verifiqué/ })).toBeChecked();
    expect(
      screen.getByRole("button", { name: "Guardar formato CSV" }),
    ).toBeEnabled();
  });
});
