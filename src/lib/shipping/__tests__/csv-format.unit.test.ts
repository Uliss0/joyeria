import { describe, expect, it } from "vitest";
import {
  isUnsafeCsvText,
  parseCsvHeader,
  serializeCsv,
  validateCsvProfile,
  type MiCorreoCsvProfile,
} from "../csv-format";

function profile(): MiCorreoCsvProfile {
  return {
    headers: ["Pedido", "Destinatario", "Domicilio", "CP", "Peso"],
    delimiter: ";",
    includeBom: true,
    includeHeader: true,
    confirmed: true,
    weightUnit: "g",
    decimalSeparator: ".",
    provinceFormat: "code",
    serviceValues: { standard: "CP", express: "EX" },
    columns: [
      { header: "Pedido", source: "orderNumber" },
      { header: "Destinatario", source: "recipientName" },
      { header: "Domicilio", source: "address" },
      { header: "CP", source: "postalCode" },
      { header: "Peso", source: "weight" },
    ],
  };
}

describe("MiCorreo template and CSV contract", () => {
  it("detects BOM, delimiter and quoted headers while ignoring data rows", () => {
    expect(
      parseCsvHeader(
        '\uFEFF"Pedido";"Nombre; apellido";"Dice ""hola"""\r\n123;Ana;Hola',
      ),
    ).toEqual({
      includeBom: true,
      delimiter: ";",
      headers: ["Pedido", "Nombre; apellido", 'Dice "hola"'],
    });
    expect(parseCsvHeader("Pedido\tNombre\r\n1\tAna").delimiter).toBe("\t");
  });

  it("rejects ambiguous, duplicated, empty or malformed headers", () => {
    for (const text of [
      "Pedido;Pedido",
      "Pedido;;Nombre",
      '"Pedido;Nombre',
      "Una sola columna",
      "=SUM(1);Nombre",
    ])
      expect(() => parseCsvHeader(text), text).toThrow();
  });

  it("blocks formula prefixes and control characters even after leading whitespace", () => {
    for (const text of [
      '=HYPERLINK("https://example.test")',
      "  +123",
      "\t-10",
      " @SUM(1)",
      "Dos\nfilas",
      "NUL\u0000",
    ])
      expect(isUnsafeCsvText(text), text).toBe(true);
    expect(isUnsafeCsvText('Ana "Pérez", Córdoba')).toBe(false);
  });

  it("requires positional column mapping and strips unknown metadata before persistence", () => {
    expect(() =>
      validateCsvProfile({
        ...profile(),
        columns: [...profile().columns].reverse(),
      }),
    ).toThrow();
    expect(() =>
      validateCsvProfile({
        ...profile(),
        columns: [{ header: "Pedido", source: "secret" }, profile().columns[1]],
      }),
    ).toThrow();
    expect(() =>
      validateCsvProfile({
        ...profile(),
        columns: [
          { header: "Pedido", source: "constant", value: "=1+1" },
          profile().columns[1],
        ],
      }),
    ).toThrow();
    expect(
      validateCsvProfile({ ...profile(), privateKey: "do-not-save" }),
    ).not.toHaveProperty("privateKey");
    expect(
      validateCsvProfile({
        ...profile(),
        serviceValues: { ...profile().serviceValues, apiKey: "do-not-save" },
      }).serviceValues,
    ).toEqual({ standard: "CP", express: "EX" });
  });

  it("rejects a confirmed all-blank mapping and requires actual recipient, address, postal code and weight sources", () => {
    expect(() =>
      validateCsvProfile({
        ...profile(),
        columns: profile().columns.map((column) => ({
          header: column.header,
          source: "blank",
        })),
      }),
    ).toThrow(/destinatario/);
    expect(
      validateCsvProfile({
        ...profile(),
        confirmed: false,
        columns: profile().columns.map((column) => ({
          header: column.header,
          source: "blank",
        })),
      }).confirmed,
    ).toBe(false);
  });

  it("serializes accents and escaped quotes using the configured separator, BOM and CRLF", () => {
    expect(
      serializeCsv({ ...profile(), headers: ["Pedido", "Destinatario"] }, [
        ["MOK-1", 'Ana "Pérez"; Córdoba'],
      ]),
    ).toBe(
      '\uFEFF"Pedido";"Destinatario"\r\n"MOK-1";"Ana ""Pérez""; Córdoba"\r\n',
    );
    expect(
      serializeCsv(
        {
          ...profile(),
          includeBom: false,
          includeHeader: false,
          delimiter: ",",
        },
        [["MOK-1", "Ana"]],
      ),
    ).toBe('"MOK-1","Ana"\r\n');
  });
});
