// Format is supplied from the merchant's current MiCorreo template, never guessed.
export const CSV_FIELDS = [
  ["orderNumber", "Número de pedido"],
  ["recipientName", "Nombre completo"],
  ["recipientFirstName", "Nombre"],
  ["recipientLastName", "Apellido"],
  ["recipientEmail", "Email"],
  ["recipientPhone", "Teléfono (sólo dígitos)"],
  ["streetName", "Calle"],
  ["streetNumber", "Altura"],
  ["floor", "Piso"],
  ["apartment", "Departamento"],
  ["address", "Domicilio completo"],
  ["city", "Localidad"],
  ["provinceCode", "Letra provincial del CPA"],
  ["provinceName", "Nombre de provincia"],
  ["province", "Provincia (según formato del perfil)"],
  ["postalCode", "Código postal"],
  ["weight", "Peso (unidad del perfil)"],
  ["height", "Alto en cm"],
  ["width", "Ancho en cm"],
  ["length", "Largo en cm"],
  ["declaredValue", "Valor real del contenido"],
  ["service", "Servicio (código del perfil)"],
  ["country", "País"],
  ["documentNumber", "Documento del destinatario"],
  ["constant", "Valor fijo de la plantilla"],
  ["blank", "Columna vacía"],
].map(([key, label]) => ({ key, label }));

export interface MiCorreoCsvProfile {
  headers: string[];
  delimiter: "," | ";" | "\t";
  includeBom: boolean;
  includeHeader: boolean;
  confirmed: boolean;
  weightUnit: "g" | "kg";
  decimalSeparator: "." | ",";
  provinceFormat: "code" | "name";
  serviceValues: { standard: string; express: string };
  columns: Array<{ header: string; source: string; value?: string }>;
}

export function isUnsafeCsvText(value: string) {
  return (
    /[\u0000-\u001f\u007f]/.test(value) || /^[=+\-@]/.test(value.trimStart())
  );
}

export function parseCsvHeader(text: string): {
  headers: string[];
  delimiter: MiCorreoCsvProfile["delimiter"];
  includeBom: boolean;
} {
  if (typeof text !== "string" || text.length > 262144)
    throw new Error("La plantilla debe ser un CSV de hasta 256 KB.");
  const includeBom = text.startsWith("\uFEFF");
  const input = includeBom ? text.slice(1) : text;
  const parse = (delimiter: string) => {
    const cells: string[] = [];
    let cell = "";
    let quoted = false;
    for (let index = 0; index < input.length; index++) {
      const char = input[index];
      if (char === '"') {
        if (quoted && input[index + 1] === '"') {
          cell += '"';
          index++;
        } else quoted = !quoted;
      } else if (!quoted && char === delimiter) {
        cells.push(cell);
        cell = "";
      } else if (!quoted && (char === "\r" || char === "\n")) break;
      else cell += char;
    }
    if (quoted)
      throw new Error("La cabecera de la plantilla tiene comillas sin cerrar.");
    cells.push(cell);
    return cells;
  };
  const options = ([",", ";", "\t"] as const)
    .map((delimiter) => ({ delimiter, headers: parse(delimiter) }))
    .sort((a, b) => b.headers.length - a.headers.length);
  const result = options[0];
  if (
    result.headers.length < 2 ||
    result.headers.length > 60 ||
    result.headers.some(
      (header) =>
        !header.trim() || header.length > 160 || isUnsafeCsvText(header),
    ) ||
    new Set(result.headers).size !== result.headers.length
  )
    throw new Error(
      "Revisá los encabezados de la plantilla: deben ser únicos, no vacíos y sin fórmulas.",
    );
  return { ...result, includeBom };
}

export function validateCsvProfile(value: unknown): MiCorreoCsvProfile {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Perfil CSV inválido.");
  const data = value as MiCorreoCsvProfile;
  if (
    !Array.isArray(data.headers) ||
    data.headers.length < 2 ||
    data.headers.length > 60 ||
    data.headers.some(
      (header) =>
        typeof header !== "string" ||
        !header.trim() ||
        header.length > 160 ||
        isUnsafeCsvText(header),
    ) ||
    new Set(data.headers).size !== data.headers.length
  )
    throw new Error("Encabezados de plantilla inválidos.");
  if (
    !([",", ";", "\t"] as unknown[]).includes(data.delimiter) ||
    !["g", "kg"].includes(data.weightUnit) ||
    ![".", ","].includes(data.decimalSeparator) ||
    !["code", "name"].includes(data.provinceFormat) ||
    [data.includeBom, data.includeHeader, data.confirmed].some(
      (value) => typeof value !== "boolean",
    )
  )
    throw new Error("Revisá el separador, las unidades y el formato CSV.");
  if (
    !data.serviceValues ||
    [data.serviceValues.standard, data.serviceValues.express].some(
      (value) =>
        typeof value !== "string" ||
        value.length > 80 ||
        isUnsafeCsvText(value),
    )
  )
    throw new Error("Códigos de servicio inválidos.");
  if (
    !Array.isArray(data.columns) ||
    data.columns.length !== data.headers.length
  )
    throw new Error("Asociá todas las columnas de la plantilla.");
  const columns = data.columns.map((column, index) => {
    if (
      !column ||
      column.header !== data.headers[index] ||
      !CSV_FIELDS.some((field) => field.key === column.source)
    )
      throw new Error(
        "La asociación de columnas no coincide con la plantilla.",
      );
    if (
      column.source === "constant" &&
      (typeof column.value !== "string" ||
        column.value.length > 500 ||
        isUnsafeCsvText(column.value))
    )
      throw new Error("Valor fijo inválido en la plantilla.");
    return {
      header: column.header,
      source: column.source,
      ...(column.source === "constant" ? { value: column.value } : {}),
    };
  });
  if (data.confirmed) {
    const sources = new Set(columns.map((column) => column.source));
    const hasName =
      sources.has("recipientName") ||
      (sources.has("recipientFirstName") && sources.has("recipientLastName"));
    const hasAddress =
      sources.has("address") ||
      (sources.has("streetName") && sources.has("streetNumber"));
    if (
      !hasName ||
      !hasAddress ||
      !sources.has("postalCode") ||
      !sources.has("weight")
    )
      throw new Error(
        "Asociá al menos destinatario, domicilio, código postal y peso con datos del pedido antes de confirmar el formato.",
      );
  }
  return {
    headers: [...data.headers],
    delimiter: data.delimiter,
    includeBom: data.includeBom,
    includeHeader: data.includeHeader,
    confirmed: data.confirmed,
    weightUnit: data.weightUnit,
    decimalSeparator: data.decimalSeparator,
    provinceFormat: data.provinceFormat,
    serviceValues: {
      standard: data.serviceValues.standard,
      express: data.serviceValues.express,
    },
    columns,
  };
}

export function serializeCsv(
  profile: MiCorreoCsvProfile,
  rows: string[][],
): string {
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const allRows = profile.includeHeader ? [profile.headers, ...rows] : rows;
  return (
    (profile.includeBom ? "\uFEFF" : "") +
    allRows.map((row) => row.map(escape).join(profile.delimiter)).join("\r\n") +
    "\r\n"
  );
}
