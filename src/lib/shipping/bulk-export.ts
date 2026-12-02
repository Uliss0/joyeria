import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  getShippingSettings,
  normalizePostalCode,
  ShippingError,
  type ShippingConfig,
} from "./settings";
import {
  isUnsafeCsvText,
  serializeCsv,
  validateCsvProfile,
  type MiCorreoCsvProfile,
} from "./csv-format";

export const BULK_ORDER_SELECT = {
  id: true,
  orderNumber: true,
  status: true,
  subtotal: true,
  contactEmail: true,
  shippingMethod: true,
  shippingWorkflow: true,
  shippingPreparation: true,
  shippingExportedAt: true,
  shippingBatchId: true,
  updatedAt: true,
  trackingNumber: true,
  user: { select: { email: true } },
  shippingAddress: true,
  items: { select: { quantity: true } },
} satisfies Prisma.OrderSelect;
type BulkOrder = Prisma.OrderGetPayload<{ select: typeof BULK_ORDER_SELECT }>;

export const PROVINCES: Record<string, string> = {
  A: "Salta",
  B: "Buenos Aires",
  C: "Ciudad Autónoma de Buenos Aires",
  D: "San Luis",
  E: "Entre Ríos",
  F: "La Rioja",
  G: "Santiago del Estero",
  H: "Chaco",
  J: "San Juan",
  K: "Catamarca",
  L: "La Pampa",
  M: "Mendoza",
  N: "Misiones",
  P: "Formosa",
  Q: "Neuquén",
  R: "Río Negro",
  S: "Santa Fe",
  T: "Tucumán",
  U: "Chubut",
  V: "Tierra del Fuego",
  W: "Corrientes",
  X: "Córdoba",
  Y: "Jujuy",
  Z: "Santa Cruz",
};
const canonical = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
export function provinceCode(state: string) {
  if (
    ["caba", "capital federal", "ciudad autonoma de buenos aires"].includes(
      canonical(state),
    )
  )
    return "C";
  return (
    Object.entries(PROVINCES).find(
      ([, name]) => canonical(name) === canonical(state),
    )?.[0] || ""
  );
}

export interface ShippingPreparation {
  recipientName: string;
  recipientFirstName: string;
  recipientLastName: string;
  recipientEmail: string;
  recipientPhone: string;
  documentNumber: string;
  streetName: string;
  streetNumber: string;
  floor: string;
  apartment: string;
  city: string;
  provinceCode: string;
  postalCode: string;
  weightGrams: number | null;
  heightCm: number | null;
  widthCm: number | null;
  lengthCm: number | null;
  declaredValue: number;
}

export function getOrderPreparation(
  order: BulkOrder,
  settings: ShippingConfig,
): ShippingPreparation {
  const address = order.shippingAddress;
  const base: ShippingPreparation = {
    recipientName: `${address.firstName} ${address.lastName}`.trim(),
    recipientFirstName: address.firstName,
    recipientLastName: address.lastName,
    recipientEmail: order.contactEmail || order.user.email,
    recipientPhone: (address.phone || "").replace(/[^\d]/g, ""),
    documentNumber: "",
    // Do not guess how to split a free-form checkout address into street/number.
    streetName: "",
    streetNumber: "",
    floor: "",
    apartment: "",
    city: address.city,
    provinceCode: provinceCode(address.state),
    postalCode: address.zipCode,
    weightGrams: settings.packageWeightGrams,
    heightCm: settings.packageHeightCm,
    widthCm: settings.packageWidthCm,
    lengthCm: settings.packageLengthCm,
    declaredValue: Number(order.subtotal),
  };
  const saved = order.shippingPreparation;
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return base;
  const result = { ...base } as unknown as Record<string, unknown>;
  for (const key of Object.keys(base))
    if (Object.prototype.hasOwnProperty.call(saved, key))
      result[key] = saved[key];
  // The value must match the goods, never a client-provided understated amount.
  result.declaredValue = Number(order.subtotal);
  return result as unknown as ShippingPreparation;
}

export function preparationIssues(preparation: ShippingPreparation): string[] {
  const issues: string[] = [];
  const labels: Record<string, string> = {
    recipientName: "Nombre del destinatario",
    recipientEmail: "Email del destinatario",
    recipientPhone: "Teléfono del destinatario",
    streetName: "Calle",
    streetNumber: "Altura",
    city: "Localidad",
    provinceCode: "Provincia",
    postalCode: "Código postal",
  };
  for (const [field, label] of Object.entries(labels))
    if (
      typeof preparation[field as keyof ShippingPreparation] !== "string" ||
      !String(preparation[field as keyof ShippingPreparation]).trim()
    )
      issues.push(`${label}: completar.`);
  for (const [key, value] of Object.entries(preparation))
    if (
      typeof value === "string" &&
      (value.length > 254 || isUnsafeCsvText(value))
    )
      issues.push(`${key}: texto inválido o fórmula no admitida.`);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(preparation.recipientEmail))
    issues.push("Email del destinatario: revisar formato.");
  if (!/^\d{8,15}$/.test(preparation.recipientPhone))
    issues.push("Teléfono: ingresar entre 8 y 15 dígitos, sin signos.");
  if (!PROVINCES[preparation.provinceCode])
    issues.push("Provincia: elegir la provincia del domicilio.");
  try {
    normalizePostalCode(preparation.postalCode);
  } catch {
    issues.push("Código postal: usar 4 dígitos o CPA completo.");
  }
  if (
    preparation.documentNumber &&
    !/^\d{7,11}$/.test(preparation.documentNumber)
  )
    issues.push(
      "Documento: revisar los dígitos; no completar con valores inventados.",
    );
  for (const key of [
    "weightGrams",
    "heightCm",
    "widthCm",
    "lengthCm",
  ] as const) {
    const value = preparation[key];
    const max = key === "weightGrams" ? 50000 : 200;
    if (
      typeof value !== "number" ||
      !Number.isSafeInteger(value) ||
      value < 1 ||
      value > max
    )
      issues.push(
        `${key === "weightGrams" ? "Peso embalado (g)" : key === "heightCm" ? "Alto (cm)" : key === "widthCm" ? "Ancho (cm)" : "Largo (cm)"}: completar entre 1 y ${max}.`,
      );
  }
  if (
    (preparation.heightCm || 0) +
      (preparation.widthCm || 0) +
      (preparation.lengthCm || 0) >
    300
  )
    issues.push("El paquete supera los 300 cm sumando sus lados.");
  return [...new Set(issues)];
}

export function parsePreparation(
  input: unknown,
  order: BulkOrder,
): ShippingPreparation {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new ShippingError("Datos de preparación inválidos.");
  const data = input as Record<string, unknown>;
  const strings = [
    "recipientName",
    "recipientEmail",
    "recipientPhone",
    "streetName",
    "streetNumber",
    "floor",
    "apartment",
    "city",
    "provinceCode",
    "postalCode",
  ];
  const result: Record<string, unknown> = {};
  for (const key of strings) {
    if (typeof data[key] !== "string")
      throw new ShippingError(`Completá ${key}.`);
    result[key] = data[key].trim();
  }
  for (const key of [
    "recipientFirstName",
    "recipientLastName",
    "documentNumber",
  ])
    result[key] =
      typeof data[key] === "string"
        ? data[key].trim()
        : key === "documentNumber"
          ? ""
          : key === "recipientFirstName"
            ? order.shippingAddress.firstName
            : order.shippingAddress.lastName;
  for (const key of ["weightGrams", "heightCm", "widthCm", "lengthCm"])
    result[key] = data[key];
  result.provinceCode = String(result.provinceCode).toUpperCase();
  result.postalCode = normalizePostalCode(result.postalCode);
  const amount = Number(order.subtotal);
  if (
    data.declaredValue !== undefined &&
    (typeof data.declaredValue !== "number" ||
      !new Prisma.Decimal(data.declaredValue).equals(order.subtotal))
  )
    throw new ShippingError(
      "El valor a declarar debe coincidir con el valor real de los productos.",
    );
  result.declaredValue = amount;
  const prepared = result as unknown as ShippingPreparation;
  const issues = preparationIssues(prepared);
  if (issues.length) throw new ShippingError(issues.join(" "), 422);
  return prepared;
}

export function orderExportIssues(
  order: BulkOrder,
  settings: ShippingConfig,
  preparation: ShippingPreparation,
): string[] {
  const issues = preparationIssues(preparation);
  if (!["CONFIRMED", "PROCESSING"].includes(order.status))
    issues.unshift("Sólo se exportan pedidos confirmados o en preparación.");
  if (order.shippingWorkflow === "api")
    issues.unshift(
      "Este pedido se creó para gestión por API; no se mezcla con lotes CSV.",
    );
  if (order.trackingNumber)
    issues.unshift(
      "El pedido ya tiene seguimiento. Revisá el envío existente antes de crear otro.",
    );
  const count = order.items.reduce((sum, item) => sum + item.quantity, 0);
  if (
    !order.shippingPreparation &&
    settings.maxItemsPerPackage &&
    count > settings.maxItemsPerPackage
  )
    issues.push(
      "El carrito supera la capacidad del paquete predeterminado: confirmar otro embalaje.",
    );
  return [...new Set(issues)];
}

export async function getCsvProfile(): Promise<MiCorreoCsvProfile | null> {
  const saved = await prisma.shippingCsvProfile.findUnique({
    where: { id: "micorreo" },
  });
  return saved ? validateCsvProfile(saved.config) : null;
}

export function orderCsvRow(
  order: BulkOrder,
  preparation: ShippingPreparation,
  profile: MiCorreoCsvProfile,
): string[] {
  const decimal = (value: number, places?: number) =>
    (places === undefined
      ? String(value)
      : new Prisma.Decimal(value).toFixed(places)
    ).replace(".", profile.decimalSeparator);
  const values: Record<string, string> = {
    orderNumber: order.orderNumber,
    recipientName: preparation.recipientName,
    recipientFirstName: preparation.recipientFirstName,
    recipientLastName: preparation.recipientLastName,
    recipientEmail: preparation.recipientEmail,
    recipientPhone: preparation.recipientPhone,
    documentNumber: preparation.documentNumber,
    streetName: preparation.streetName,
    streetNumber: preparation.streetNumber,
    floor: preparation.floor,
    apartment: preparation.apartment,
    address: [
      preparation.streetName,
      preparation.streetNumber,
      preparation.floor && `Piso ${preparation.floor}`,
      preparation.apartment && `Dpto ${preparation.apartment}`,
    ]
      .filter(Boolean)
      .join(" "),
    city: preparation.city,
    provinceCode: preparation.provinceCode,
    provinceName: PROVINCES[preparation.provinceCode],
    province:
      profile.provinceFormat === "code"
        ? preparation.provinceCode
        : PROVINCES[preparation.provinceCode],
    postalCode: preparation.postalCode,
    country: "Argentina",
    weight: decimal(
      profile.weightUnit === "kg"
        ? preparation.weightGrams! / 1000
        : preparation.weightGrams!,
    ),
    height: String(preparation.heightCm),
    width: String(preparation.widthCm),
    length: String(preparation.lengthCm),
    declaredValue: decimal(preparation.declaredValue, 2),
    service:
      order.shippingMethod === "express"
        ? profile.serviceValues.express
        : profile.serviceValues.standard,
  };
  return profile.columns.map((column) => {
    const value =
      column.source === "blank"
        ? ""
        : column.source === "constant"
          ? column.value || ""
          : values[column.source];
    if (
      value === undefined ||
      (value === "" &&
        !["blank", "constant", "floor", "apartment"].includes(column.source))
    )
      throw new ShippingError(
        `${order.orderNumber}: falta el dato de la columna ${column.header}.`,
        422,
      );
    if (isUnsafeCsvText(value))
      throw new ShippingError(
        `${order.orderNumber}: la columna ${column.header} contiene texto no admitido.`,
        422,
      );
    return value;
  });
}

export function parseOrderIds(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > 100 ||
    value.some((id) => typeof id !== "string" || !id || id.length > 191) ||
    new Set(value).size !== value.length
  )
    throw new ShippingError("Seleccioná entre 1 y 100 pedidos distintos.");
  return value as string[];
}

export async function previewBatch(ids: string[]) {
  const [settings, profile, orders] = await Promise.all([
    getShippingSettings(),
    getCsvProfile(),
    prisma.order.findMany({
      where: { id: { in: ids } },
      select: BULK_ORDER_SELECT,
      orderBy: { createdAt: "asc" },
    }),
  ]);
  if (orders.length !== ids.length)
    throw new ShippingError("Uno de los pedidos ya no está disponible.", 404);
  return {
    settings,
    profile,
    orders,
    preview: orders.map((order) => {
      const preparation = getOrderPreparation(order, settings);
      const issues = orderExportIssues(order, settings, preparation);
      if (profile?.confirmed && !issues.length) {
        try {
          orderCsvRow(order, preparation, profile);
        } catch (error) {
          issues.push(
            error instanceof Error
              ? error.message
              : "Revisá los datos requeridos por la plantilla.",
          );
        }
      }
      return {
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        eligible: !issues.length,
        issues,
        preparation,
        exportedAt: order.shippingExportedAt?.toISOString() ?? null,
        originalAddress:
          order.shippingAddress.address1 +
          (order.shippingAddress.address2
            ? `, ${order.shippingAddress.address2}`
            : ""),
      };
    }),
  };
}

export async function createShippingBatch(
  ids: string[],
  userId: string,
  confirmReexport: boolean,
) {
  const { profile, orders, preview } = await previewBatch(ids);
  if (!profile?.confirmed)
    throw new ShippingError(
      "Cargá y verificá primero la plantilla vigente de tu cuenta MiCorreo en Configuración de envíos.",
      422,
    );
  const issues = preview
    .filter((order) => !order.eligible)
    .map((order) => ({
      orderId: order.id,
      orderNumber: order.orderNumber,
      fields: order.issues,
    }));
  if (issues.length) return { issues };
  if (orders.some((order) => order.shippingExportedAt) && !confirmReexport)
    throw new ShippingError(
      "Hay pedidos ya exportados. Confirmá que revisaste MiCorreo para evitar duplicar sus envíos.",
      409,
    );
  const rows = orders.map((order) =>
    orderCsvRow(
      order,
      preview.find((item) => item.id === order.id)!.preparation,
      profile,
    ),
  );
  const csvContent = serializeCsv(profile, rows);
  const filename = `micorreo-${new Date().toISOString().replace(/[:.]/g, "-")}.csv`;
  const created = await prisma.$transaction(async (tx) => {
    // Check versions, then claim rows in a stable order; no HTTP calls here.
    const locked = await tx.order.findMany({
      where: { id: { in: [...ids].sort() } },
      select: BULK_ORDER_SELECT,
      orderBy: { id: "asc" },
    });
    for (const before of orders) {
      const now = locked.find((order) => order.id === before.id);
      if (
        !now ||
        now.updatedAt.getTime() !== before.updatedAt.getTime() ||
        now.shippingWorkflow !== before.shippingWorkflow
      )
        throw new ShippingError(
          "Un pedido cambió durante la preparación. Actualizá la vista y volvé a revisar.",
          409,
        );
    }
    const batch = await tx.shippingBatch.create({
      data: {
        filename,
        profile: {
          ...profile,
          columns: profile.columns.map((column) => ({ ...column })),
        },
        csvContent,
        orderIds: ids,
        orderNumbers: orders.map((order) => order.orderNumber),
        createdBy: userId,
      },
    });
    for (const order of orders.sort((a, b) => a.id.localeCompare(b.id))) {
      const claim = await tx.order.updateMany({
        where: {
          id: order.id,
          updatedAt: order.updatedAt,
          status: order.status,
          shippingWorkflow: order.shippingWorkflow,
          shippingBatchId: order.shippingBatchId,
          trackingNumber: null,
          OR: [
            { shippingImport: { is: null } },
            {
              shippingImport: {
                is: {
                  status: { in: ["PENDING", "BLOCKED", "FAILED", "CANCELLED"] },
                },
              },
            },
          ],
        },
        data: {
          shippingWorkflow: "micorreo_csv",
          shippingBatchId: batch.id,
          shippingExportedAt: batch.createdAt,
        },
      });
      if (claim.count !== 1)
        throw new ShippingError(
          "Otro operador cambió o exportó un pedido. Revisá el lote antes de reintentar.",
          409,
        );
    }
    // Export is not import, payment, shipment or email notification.
    return batch;
  });
  return { batch: { id: created.id, filename: created.filename } };
}
