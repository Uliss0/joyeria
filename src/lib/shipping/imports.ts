import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  BULK_ORDER_SELECT,
  getOrderPreparation,
  preparationIssues,
} from "./bulk-export";
import { getShippingSettings, type ShippingConfig } from "./settings";
import {
  CorreoShipmentImportError,
  getCorreoImportContext,
  importCorreoShipment,
  type CorreoShipmentImport,
} from "./correo-argentino";

const LEASE_MS = 90_000;
const MAX_REQUEST_BUDGET_MS = 18_000;
const ELIGIBLE_STATUSES = ["CONFIRMED", "PROCESSING"];
const REVIEW_MESSAGE =
  "No pudimos confirmar si MiCorreo recibió el envío. Revisá su portal y conciliá el resultado antes de volver a importar o usar CSV.";
type ImportOrder = Prisma.OrderGetPayload<{ select: typeof BULK_ORDER_SELECT }>;
type ImportContext = NonNullable<ReturnType<typeof getCorreoImportContext>>;
export type ShippingImportResult = {
  status: string;
  imported: boolean;
  attempted: boolean;
  message?: string;
};

function eligibilityIssue(order: ImportOrder): string | null {
  if (order.shippingWorkflow !== "api")
    return "Este pedido utiliza carga por CSV; no se importa automáticamente.";
  if (!ELIGIBLE_STATUSES.includes(order.status))
    return "El pedido debe tener el pago confirmado y estar pendiente de despacho.";
  if (order.shippingExportedAt || order.shippingBatchId)
    return "El pedido ya se preparó por CSV. Revisá MiCorreo antes de iniciar otra vía de importación.";
  if (order.trackingNumber)
    return "El pedido ya tiene un seguimiento registrado. Revisá el envío existente.";
  return null;
}

/** Queue inside the confirmed-payment transaction. No external call occurs here. */
export async function enqueueShippingImport(
  tx: Prisma.TransactionClient,
  orderId: string,
) {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    select: BULK_ORDER_SELECT,
  });
  if (!order || eligibilityIssue(order)) return { queued: false };
  const row = await tx.shippingImport.upsert({
    where: { orderId },
    create: { orderId, extOrderId: order.id },
    update: {},
  });
  return { queued: row.status === "PENDING", status: row.status, id: row.id };
}

export function buildShippingImportPayload(
  order: ImportOrder,
  settings: ShippingConfig,
  context: ImportContext,
  options: { manual?: boolean } = {},
): CorreoShipmentImport {
  const issue = eligibilityIssue(order);
  if (issue) throw new Error(issue);
  if (order.shippingMethod !== "standard")
    throw new Error(
      "La importación automática sólo ofrece Paq.ar Clásico (CP). Revisá el servicio express con Correo antes de importarlo.",
    );
  const preparation = getOrderPreparation(order, settings);
  const issues = preparationIssues(preparation);
  if (issues.length) throw new Error(issues.join(" "));
  const count = order.items.reduce((sum, item) => sum + item.quantity, 0);
  if (!settings.maxItemsPerPackage || count > settings.maxItemsPerPackage) {
    if (!options.manual)
      throw new Error(
        "Revisá la capacidad del embalaje antes de importar este pedido.",
      );
    const saved = order.shippingPreparation;
    if (
      !saved ||
      typeof saved !== "object" ||
      Array.isArray(saved) ||
      ["weightGrams", "heightCm", "widthCm", "lengthCm"].some(
        (key) => typeof saved[key] !== "number",
      )
    ) {
      throw new Error(
        "Revisá y guardá el peso y las medidas reales de este pedido antes de importar un paquete fuera de la capacidad configurada.",
      );
    }
  }
  if (
    preparation.weightGrams! > 25000 ||
    [preparation.heightCm!, preparation.widthCm!, preparation.lengthCm!].some(
      (value) => value > 150,
    )
  )
    throw new Error(
      "El paquete supera el límite admitido por esta integración (25 kg y 150 cm por lado).",
    );
  if (preparation.streetNumber.length > 30)
    throw new Error(
      "Ingresá hasta 30 caracteres para la altura de la dirección.",
    );
  if (
    [preparation.recipientName, preparation.streetName, preparation.city].some(
      (value) => value.length > 191,
    )
  )
    throw new Error(
      "El nombre, la calle y la localidad admiten hasta 191 caracteres cada uno.",
    );
  if (preparation.floor.length > 3 || preparation.apartment.length > 3)
    throw new Error(
      "La API MiCorreo admite hasta 3 caracteres para piso y departamento. Revisá la dirección antes de importar.",
    );
  return {
    extOrderId: order.id,
    orderNumber: order.orderNumber,
    expectedContext: context,
    recipient: {
      name: preparation.recipientName,
      email: preparation.recipientEmail,
      phone: preparation.recipientPhone,
    },
    address: {
      streetName: preparation.streetName,
      streetNumber: preparation.streetNumber,
      floor: preparation.floor,
      apartment: preparation.apartment,
      city: preparation.city,
      provinceCode: preparation.provinceCode,
      postalCode: preparation.postalCode,
    },
    package: {
      weight: preparation.weightGrams!,
      height: preparation.heightCm!,
      width: preparation.widthCm!,
      length: preparation.lengthCm!,
    },
    declaredValue: preparation.declaredValue,
    productType: "CP",
    // The official import contract permits null sender details, using MiCorreo's
    // merchant profile. Importing is not paying a label or contracting insurance.
    sender: null,
  };
}

async function markBlocked(
  id: string,
  status: string,
  updatedAt: Date,
  message: string,
): Promise<ShippingImportResult> {
  const claimed = await prisma.shippingImport.updateMany({
    where: { id, status, updatedAt },
    data: { status: "BLOCKED", lastError: message, nextAttemptAt: null },
  });
  return {
    status: claimed.count === 1 ? "BLOCKED" : "BUSY",
    imported: false,
    attempted: false,
    message:
      claimed.count === 1
        ? message
        : "El envío cambió mientras se preparaba. Actualizá el pedido.",
  };
}

/** One mutation attempt at most. Unknown remote outcomes never retry blindly. */
export async function processShippingImport(
  orderId: string,
  options: { deadline?: number; manual?: boolean } = {},
): Promise<ShippingImportResult> {
  let mutationAttempted = false;
  try {
    const entry = await prisma.shippingImport.findUnique({
      where: { orderId },
    });
    if (!entry)
      return {
        status: "NOT_QUEUED",
        imported: false,
        attempted: false,
        message: "El envío no está en la cola de importación.",
      };
    if (entry.status === "IMPORTED")
      return { status: "IMPORTED", imported: true, attempted: false };
    if (entry.status === "UNKNOWN")
      return {
        status: "UNKNOWN",
        imported: false,
        attempted: false,
        message: REVIEW_MESSAGE,
      };
    if (entry.status === "PROCESSING") {
      if (Date.now() - entry.updatedAt.getTime() < LEASE_MS)
        return {
          status: "PROCESSING",
          imported: false,
          attempted: false,
          message: "La importación está en curso.",
        };
      await prisma.shippingImport.updateMany({
        where: {
          id: entry.id,
          status: "PROCESSING",
          updatedAt: entry.updatedAt,
        },
        data: {
          status: "UNKNOWN",
          lastError: REVIEW_MESSAGE,
          nextAttemptAt: null,
        },
      });
      return {
        status: "UNKNOWN",
        imported: false,
        attempted: false,
        message: REVIEW_MESSAGE,
      };
    }
    if (
      entry.status !== "PENDING" &&
      !(options.manual && ["BLOCKED", "FAILED"].includes(entry.status))
    )
      return {
        status: entry.status,
        imported: false,
        attempted: false,
        message:
          entry.lastError || "El envío requiere revisión antes de reintentar.",
      };
    if (
      !options.manual &&
      entry.nextAttemptAt &&
      entry.nextAttemptAt.getTime() > Date.now()
    )
      return { status: entry.status, imported: false, attempted: false };
    if (
      options.deadline !== undefined &&
      options.deadline - Date.now() < MAX_REQUEST_BUDGET_MS
    )
      return {
        status: entry.status,
        imported: false,
        attempted: false,
        message: "Se procesará en la próxima ejecución.",
      };

    const [order, settings] = await Promise.all([
      prisma.order.findUnique({
        where: { id: orderId },
        select: BULK_ORDER_SELECT,
      }),
      getShippingSettings(),
    ]);
    if (!order)
      return markBlocked(
        entry.id,
        entry.status,
        entry.updatedAt,
        "Pedido no encontrado.",
      );
    const context = getCorreoImportContext();
    if (!context)
      return markBlocked(
        entry.id,
        entry.status,
        entry.updatedAt,
        "Faltan habilitar las credenciales de importación MiCorreo y su ID de cliente.",
      );
    if (
      entry.providerCustomerId &&
      (entry.providerCustomerId !== context.customerId ||
        entry.providerEnvironment !== context.environment)
    )
      return markBlocked(
        entry.id,
        entry.status,
        entry.updatedAt,
        "La cuenta o el ambiente de MiCorreo cambió. Revisá la importación antes de usar otra cuenta.",
      );
    let payload: CorreoShipmentImport;
    try {
      payload = buildShippingImportPayload(order, settings, context, options);
    } catch (error) {
      return markBlocked(
        entry.id,
        entry.status,
        entry.updatedAt,
        error instanceof Error ? error.message : "Revisá los datos de envío.",
      );
    }
    const frozenPayload = JSON.parse(
      JSON.stringify(payload),
    ) as Prisma.InputJsonObject;
    const requestHash = createHash("sha256")
      .update(JSON.stringify(frozenPayload))
      .digest("hex");
    const attemptedAt = new Date();

    // Claim both the order version and queue row before sending the request.
    const claimed = await prisma.$transaction(async (tx) => {
      const orderClaim = await tx.order.updateMany({
        where: {
          id: order.id,
          updatedAt: order.updatedAt,
          shippingWorkflow: "api",
          status: order.status,
          shippingBatchId: null,
          shippingExportedAt: null,
          trackingNumber: null,
        },
        data: { updatedAt: attemptedAt },
      });
      if (orderClaim.count !== 1) return false;
      const rowClaim = await tx.shippingImport.updateMany({
        where: {
          id: entry.id,
          status: entry.status,
          updatedAt: entry.updatedAt,
          attempts: entry.attempts,
        },
        data: {
          status: "PROCESSING",
          payload: frozenPayload,
          requestHash,
          providerCustomerId: context.customerId,
          providerEnvironment: context.environment,
          attemptedAt,
          attempts: { increment: 1 },
          lastError: null,
          nextAttemptAt: null,
        },
      });
      return rowClaim.count === 1;
    });
    if (!claimed)
      return {
        status: "BUSY",
        imported: false,
        attempted: false,
        message: "El pedido o su importación cambió. Actualizá la vista.",
      };

    mutationAttempted = true;
    try {
      const result = await importCorreoShipment(payload);
      const saved = await prisma.shippingImport.updateMany({
        where: {
          id: entry.id,
          status: "PROCESSING",
          attempts: entry.attempts + 1,
          requestHash,
        },
        data: {
          status: "IMPORTED",
          externalShippingId: result.shippingId,
          trackingNumber: result.trackingNumber,
          importedAt: new Date(),
          lastError: null,
          nextAttemptAt: null,
        },
      });
      if (saved.count !== 1)
        return {
          status: "UNKNOWN",
          imported: false,
          attempted: true,
          message: REVIEW_MESSAGE,
        };
      return {
        status: "IMPORTED",
        imported: true,
        attempted: true,
        message:
          "Pedido importado a MiCorreo. El pago del envío, el rótulo y el despacho se verifican por separado.",
      };
    } catch (error) {
      const ambiguous =
        !(error instanceof CorreoShipmentImportError) || error.ambiguous;
      const message = ambiguous ? REVIEW_MESSAGE : error.message;
      const status = ambiguous ? "UNKNOWN" : "FAILED";
      await prisma.shippingImport.updateMany({
        where: {
          id: entry.id,
          status: "PROCESSING",
          attempts: entry.attempts + 1,
          requestHash,
        },
        data: { status, lastError: message, nextAttemptAt: null },
      });
      return { status, imported: false, attempted: true, message };
    }
  } catch {
    // This is called after successful payments too. Never turn an import/provider
    // outage into a failed checkout or payment notification.
    return {
      status: mutationAttempted ? "UNKNOWN" : "UNAVAILABLE",
      imported: false,
      attempted: mutationAttempted,
      message: mutationAttempted
        ? REVIEW_MESSAGE
        : "No pudimos completar la importación. Revisá su estado antes de reintentar.",
    };
  }
}

/** Bounded queue worker. Failed/blocked and ambiguous mutations need review. */
export async function runPendingShippingImports(
  options: { limit?: number; deadline?: number } = {},
) {
  if (!getCorreoImportContext())
    return {
      processed: 0,
      imported: 0,
      blocked: 0,
      unknown: 0,
      hasMore: false,
      disabled: true,
    };
  const limit = Number.isSafeInteger(options.limit)
    ? Math.max(1, Math.min(10, options.limit!))
    : 3;
  let processed = 0;
  let imported = 0;
  let blocked = 0;
  let unknown = 0;
  const deadline = options.deadline ?? Date.now() + 30_000;
  try {
    const entries = await prisma.shippingImport.findMany({
      where: {
        OR: [
          {
            status: "PENDING",
            OR: [
              { nextAttemptAt: null },
              { nextAttemptAt: { lte: new Date() } },
            ],
          },
          {
            status: "PROCESSING",
            updatedAt: { lte: new Date(Date.now() - LEASE_MS) },
          },
        ],
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: limit + 1,
      select: { orderId: true },
    });
    for (const entry of entries.slice(0, limit)) {
      if (deadline - Date.now() < MAX_REQUEST_BUDGET_MS) break;
      const result = await processShippingImport(entry.orderId, { deadline });
      processed += 1;
      if (result.imported) imported += 1;
      else if (result.status === "UNKNOWN") unknown += 1;
      else if (["BLOCKED", "FAILED", "UNAVAILABLE"].includes(result.status))
        blocked += 1;
    }
    return {
      processed,
      imported,
      blocked,
      unknown,
      hasMore: entries.length > processed,
    };
  } catch {
    return {
      processed,
      imported,
      blocked,
      unknown,
      hasMore: false,
      unavailable: true,
    };
  }
}
