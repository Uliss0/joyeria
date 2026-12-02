"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, FileSpreadsheet, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Preparation = {
  streetName: string;
  streetNumber: string;
  floor: string;
  apartment: string;
  city: string;
  provinceCode: string;
  postalCode: string;
  recipientName: string;
  recipientFirstName: string;
  recipientLastName: string;
  documentNumber: string;
  recipientEmail: string;
  recipientPhone: string;
  weightGrams: number | null;
  heightCm: number | null;
  widthCm: number | null;
  lengthCm: number | null;
  declaredValue: number | null;
};

export type BulkShippingOrder = {
  id: string;
  orderNumber: string;
  status: string;
  contactEmail: string;
  shippingExportedAt?: string | null;
  shippingWorkflow?: string | null;
  trackingNumber?: string | null;
  shippingPreparation?: unknown;
  shippingAddress: {
    recipientName?: string;
    firstName: string;
    lastName: string;
    address1: string;
    address2: string | null;
    city: string;
    state: string;
    zipCode: string;
    phone: string | null;
  };
};

type PreviewOrder = {
  id: string;
  orderNumber: string;
  status: string;
  eligible: boolean;
  issues: string[];
  exportedAt?: string | null;
  preparation?: Partial<Preparation>;
};
type Batch = {
  id: string;
  createdAt: string;
  status: string;
  orderCount: number;
  orderNumbers: string[];
  filename: string;
};
type Format = { ready: boolean; message: string };
type Draft = Record<keyof Preparation, string>;

const fieldLabels: Record<keyof Preparation, string> = {
  recipientName: "Nombre y apellido del destinatario",
  recipientFirstName: "Nombre separado (si la plantilla lo requiere)",
  recipientLastName: "Apellido separado (si la plantilla lo requiere)",
  documentNumber: "Documento (si la plantilla lo requiere)",
  recipientEmail: "Email de contacto",
  recipientPhone: "Teléfono de contacto",
  streetName: "Calle",
  streetNumber: "Altura",
  floor: "Piso (opcional)",
  apartment: "Departamento (opcional)",
  city: "Localidad",
  provinceCode: "Código de provincia",
  postalCode: "Código postal",
  weightGrams: "Peso embalado (gramos)",
  heightCm: "Alto (cm)",
  widthCm: "Ancho (cm)",
  lengthCm: "Largo (cm)",
  declaredValue: "Valor real del contenido (ARS)",
};
const numericFields = new Set<keyof Preparation>([
  "weightGrams",
  "heightCm",
  "widthCm",
  "lengthCm",
  "declaredValue",
]);
const provinces = [
  ["C", "Ciudad Autónoma de Buenos Aires"],
  ["B", "Buenos Aires"],
  ["K", "Catamarca"],
  ["H", "Chaco"],
  ["U", "Chubut"],
  ["X", "Córdoba"],
  ["W", "Corrientes"],
  ["E", "Entre Ríos"],
  ["P", "Formosa"],
  ["Y", "Jujuy"],
  ["L", "La Pampa"],
  ["F", "La Rioja"],
  ["M", "Mendoza"],
  ["N", "Misiones"],
  ["Q", "Neuquén"],
  ["R", "Río Negro"],
  ["A", "Salta"],
  ["J", "San Juan"],
  ["D", "San Luis"],
  ["Z", "Santa Cruz"],
  ["S", "Santa Fe"],
  ["G", "Santiago del Estero"],
  ["V", "Tierra del Fuego"],
  ["T", "Tucumán"],
];

function isSelectable(order: BulkShippingOrder) {
  return (
    ["CONFIRMED", "PROCESSING"].includes(order.status) &&
    order.shippingWorkflow !== "api" &&
    !order.trackingNumber
  );
}

function makeDraft(
  order: BulkShippingOrder,
  preparation?: Partial<Preparation>,
): Draft {
  const stored =
    order.shippingPreparation &&
    typeof order.shippingPreparation === "object" &&
    !Array.isArray(order.shippingPreparation)
      ? (order.shippingPreparation as Partial<Preparation>)
      : {};
  // Do not guess how a free-form street address splits into street and height.
  const base: Partial<Preparation> = {
    recipientName:
      order.shippingAddress.recipientName ||
      `${order.shippingAddress.firstName} ${order.shippingAddress.lastName}`.trim(),
    recipientFirstName: order.shippingAddress.firstName,
    recipientLastName: order.shippingAddress.lastName,
    documentNumber: "",
    recipientEmail: order.contactEmail,
    recipientPhone: order.shippingAddress.phone || "",
    city: order.shippingAddress.city,
    postalCode: order.shippingAddress.zipCode,
    ...stored,
    ...preparation,
  };
  return Object.fromEntries(
    Object.keys(fieldLabels).map((key) => [
      key,
      String(base[key as keyof Preparation] ?? ""),
    ]),
  ) as Draft;
}

export function BulkShippingPanel({
  orders,
  onUpdated,
}: {
  orders: BulkShippingOrder[];
  onUpdated: () => void | Promise<void>;
}) {
  const candidates = useMemo(
    () =>
      orders.filter((order) =>
        ["CONFIRMED", "PROCESSING"].includes(order.status),
      ),
    [orders],
  );
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<PreviewOrder[]>([]);
  const [format, setFormat] = useState<Format | null>(null);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [busy, setBusy] = useState(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmReexport, setConfirmReexport] = useState(false);
  const [download, setDownload] = useState<{
    url: string;
    filename: string;
  } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const selectionVersion = useRef(0);
  const onUpdatedRef = useRef(onUpdated);
  onUpdatedRef.current = onUpdated;

  const refreshHistory = useCallback(async (signal?: AbortSignal) => {
    setHistoryBusy(true);
    try {
      const response = await fetch("/api/admin/shipping/batches", {
        cache: "no-store",
        signal,
      });
      const payload = await response.json();
      if (!response.ok)
        throw new Error(
          payload.message || "No se pudo cargar el historial de archivos.",
        );
      if (!signal?.aborted)
        setBatches(Array.isArray(payload.batches) ? payload.batches : []);
    } catch (cause) {
      if (!signal?.aborted)
        setError(
          cause instanceof Error
            ? cause.message
            : "No se pudo cargar el historial.",
        );
    } finally {
      if (!signal?.aborted) setHistoryBusy(false);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void refreshHistory(controller.signal);
    return () => controller.abort();
  }, [refreshHistory]);
  useEffect(() => {
    const available = new Set(
      candidates.filter(isSelectable).map((order) => order.id),
    );
    setSelected((previous) => previous.filter((id) => available.has(id)));
  }, [candidates]);

  function changeSelection(next: string[]) {
    if (next.length > 100) {
      setError(
        "Cada archivo admite hasta 100 pedidos. Prepará otro lote para los restantes.",
      );
      return;
    }
    selectionVersion.current += 1;
    setSelected(next);
    setPreview([]);
    setFormat(null);
    setDownload(null);
    setConfirmReexport(false);
    setMessage(null);
    setError(null);
    setEditing(null);
    setDraft(null);
  }

  async function inspect(ids = selected) {
    if (!ids.length || busy) return;
    const version = selectionVersion.current;
    setBusy(true);
    setError(null);
    setMessage(null);
    setDownload(null);
    try {
      const response = await fetch(
        `/api/admin/shipping/batches/preview?ids=${encodeURIComponent(ids.join(","))}`,
        { cache: "no-store" },
      );
      const payload = await response.json();
      if (!response.ok)
        throw new Error(
          payload.message || "No pudimos revisar los pedidos seleccionados.",
        );
      if (version !== selectionVersion.current) return;
      setPreview(Array.isArray(payload.orders) ? payload.orders : []);
      setFormat(
        payload.format || {
          ready: false,
          message: "Falta configurar la plantilla de MiCorreo.",
        },
      );
      setMessage(
        "Datos revisados. Corregí los campos indicados antes de generar el archivo.",
      );
    } catch (cause) {
      if (version === selectionVersion.current)
        setError(
          cause instanceof Error
            ? cause.message
            : "No pudimos revisar los pedidos.",
        );
    } finally {
      setBusy(false);
    }
  }

  async function exportBatch() {
    if (busy || !selected.length) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    setDownload(null);
    try {
      const response = await fetch("/api/admin/shipping/batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderIds: selected, confirmReexport }),
      });
      const payload = await response.json();
      if (!response.ok) {
        if (Array.isArray(payload.issues))
          setPreview((previous) =>
            selected.map((id) => {
              const issue = payload.issues.find(
                (entry: { orderId: string }) => entry.orderId === id,
              );
              return {
                id,
                orderNumber:
                  issue?.orderNumber ||
                  orders.find((order) => order.id === id)?.orderNumber ||
                  id,
                status: orders.find((order) => order.id === id)?.status || "",
                eligible: !issue,
                issues: Array.isArray(issue?.fields) ? issue.fields : [],
                preparation: previous.find((order) => order.id === id)
                  ?.preparation,
              };
            }),
          );
        throw new Error(payload.message || "No se pudo generar el archivo.");
      }
      const expectedUrl = `/api/admin/shipping/batches/${encodeURIComponent(payload.batch?.id || "")}/download`;
      if (!payload.batch?.id || payload.downloadUrl !== expectedUrl)
        throw new Error(
          "La descarga no está disponible. Revisá el historial de archivos.",
        );
      setDownload({
        url: expectedUrl,
        filename: payload.batch.filename || "envios-micorreo.csv",
      });
      setMessage(
        "Archivo preparado. Descargalo y cargalo en MiCorreo. Los pedidos conservan su estado; todavía no se registró ningún despacho ni se envió su aviso.",
      );
      setConfirmReexport(false);
      await refreshHistory();
      await onUpdatedRef.current();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "No se pudo generar el archivo.",
      );
    } finally {
      setBusy(false);
    }
  }

  function editOrder(id: string) {
    const order = orders.find((entry) => entry.id === id);
    if (!order) return;
    const prepared = preview.find((entry) => entry.id === id)?.preparation;
    if (prepared) {
      setEditing(id);
      setDraft(makeDraft(order, prepared));
      return;
    }
    setBusy(true);
    setError(null);
    void (async () => {
      try {
        const response = await fetch(
          `/api/admin/shipping/batches/preview?ids=${encodeURIComponent(id)}`,
          { cache: "no-store" },
        );
        const payload = await response.json();
        if (!response.ok)
          throw new Error(
            payload.message || "No pudimos cargar los datos de preparación.",
          );
        const data = payload.orders?.find(
          (entry: PreviewOrder) => entry.id === id,
        )?.preparation;
        if (!data)
          throw new Error(
            "No pudimos recuperar el destino y paquete del pedido.",
          );
        setEditing(id);
        setDraft(makeDraft(order, data));
      } catch (error) {
        setError(
          error instanceof Error
            ? error.message
            : "No pudimos cargar los datos del envío.",
        );
      } finally {
        setBusy(false);
      }
    })();
  }

  async function savePreparation() {
    if (!editing || !draft || busy) return;
    setBusy(true);
    setError(null);
    try {
      const values = Object.fromEntries(
        Object.entries(draft).map(([key, value]) => [
          key,
          numericFields.has(key as keyof Preparation)
            ? value === ""
              ? null
              : Number(value)
            : value.trim(),
        ]),
      );
      const response = await fetch(
        `/api/admin/orders/${encodeURIComponent(editing)}/shipping`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(values),
        },
      );
      const payload = await response.json();
      if (!response.ok)
        throw new Error(
          payload.message || "No se pudieron guardar los datos de envío.",
        );
      setEditing(null);
      setDraft(null);
      setPreview([]);
      setFormat(null);
      setDownload(null);
      setMessage(
        "Datos de preparación guardados. Revisá nuevamente la selección para generar el archivo.",
      );
      await onUpdatedRef.current();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "No se pudieron guardar los datos.",
      );
    } finally {
      setBusy(false);
    }
  }

  const selectedOrders = candidates.filter((order) =>
    selected.includes(order.id),
  );
  const hasExported =
    selectedOrders.some((order) => Boolean(order.shippingExportedAt)) ||
    preview.some((order) => Boolean(order.exportedAt));
  const canExport =
    selected.length > 0 &&
    preview.length === selected.length &&
    preview.every((order) => order.eligible && !order.issues.length) &&
    format?.ready === true &&
    (!hasExported || confirmReexport);
  return (
    <section className="space-y-5 rounded-[1.75rem] border border-white/10 bg-white/5 p-5 text-stone-100 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h2 className="flex items-center gap-2 text-xl font-semibold text-white">
            <FileSpreadsheet className="h-5 w-5 text-[#d4b27d]" />
            Carga masiva en MiCorreo
          </h2>
          <p className="max-w-3xl text-sm leading-6 text-stone-300">
            Prepará un archivo con los pedidos confirmados. Después importalo en
            MiCorreo, pagá los envíos y obtené los rótulos. Al despachar, cargá
            el seguimiento en cada pedido.
          </p>
          <p className="text-xs text-stone-400">
            Generar o volver a descargar un archivo no crea envíos en Correo, no
            marca pedidos como enviados y no manda avisos de despacho.
          </p>
        </div>
        <a
          href="https://micorreo.correoargentino.com.ar/"
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-[#f0e6d1] underline underline-offset-4"
        >
          Abrir MiCorreo
        </a>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Button
          type="button"
          variant="outline"
          className="border-white/15 bg-white/5 text-white hover:bg-white/10 hover:text-white"
          disabled={busy || !candidates.some(isSelectable)}
          onClick={() =>
            changeSelection(
              candidates
                .filter(isSelectable)
                .slice(0, 100)
                .map((order) => order.id),
            )
          }
        >
          Seleccionar disponibles
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="text-stone-300 hover:bg-white/10 hover:text-white"
          disabled={busy || !selected.length}
          onClick={() => changeSelection([])}
        >
          Limpiar selección
        </Button>
        <span className="text-stone-400">
          {selected.length} seleccionados en el filtro actual · máximo 100
        </span>
      </div>
      {candidates.length ? (
        <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
          {candidates.map((order) => (
            <div
              key={order.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/20 p-3"
            >
              <label className="flex min-w-0 items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-1 accent-gold-600"
                  aria-label={`Seleccionar ${order.orderNumber}`}
                  disabled={
                    busy ||
                    !isSelectable(order) ||
                    (selected.length >= 100 && !selected.includes(order.id))
                  }
                  checked={selected.includes(order.id)}
                  onChange={(event) =>
                    changeSelection(
                      event.target.checked
                        ? [...selected, order.id]
                        : selected.filter((id) => id !== order.id),
                    )
                  }
                />
                <span>
                  <span className="font-medium text-white">
                    {order.orderNumber}
                  </span>
                  <span className="block text-xs text-stone-400">
                    {order.shippingAddress.recipientName ||
                      `${order.shippingAddress.firstName} ${order.shippingAddress.lastName}`}{" "}
                    · {order.shippingAddress.city}
                    {!isSelectable(order)
                      ? " · Revisar pago o gestión del envío"
                      : order.shippingExportedAt
                        ? " · Incluido en un archivo anterior"
                        : ""}
                  </span>
                </span>
              </label>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="text-[#f0e6d1] hover:bg-white/10 hover:text-white"
                disabled={busy || !isSelectable(order)}
                onClick={() => editOrder(order.id)}
              >
                Preparar datos de {order.orderNumber}
              </Button>
            </div>
          ))}
        </div>
      ) : (
        <p className="rounded-xl border border-white/10 bg-black/20 p-4 text-sm text-stone-400">
          No hay pedidos confirmados o en preparación en el filtro actual.
          Confirmá el pago antes de preparar sus envíos.
        </p>
      )}

      {editing && draft && (
        <div className="space-y-4 rounded-2xl border border-[#d4b27d]/25 bg-black/20 p-4">
          <h3 className="font-medium text-white">
            Preparar {orders.find((order) => order.id === editing)?.orderNumber}
          </h3>
          <p className="text-xs leading-5 text-stone-400">
            Separá calle y altura y verificá los datos reales del paquete. Estos
            datos se guardan para preparar el envío; la dirección original de la
            compra se conserva.
          </p>
          <p className="text-xs text-stone-300">
            Domicilio registrado:{" "}
            {
              orders.find((order) => order.id === editing)?.shippingAddress
                .address1
            }
            {orders.find((order) => order.id === editing)?.shippingAddress
              .address2
              ? `, ${orders.find((order) => order.id === editing)?.shippingAddress.address2}`
              : ""}
          </p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(Object.keys(fieldLabels) as Array<keyof Preparation>).map(
              (key) => (
                <label key={key} className="space-y-2 text-xs text-stone-300">
                  <span>{fieldLabels[key]}</span>
                  {key === "provinceCode" ? (
                    <select
                      value={draft[key]}
                      onChange={(event) =>
                        setDraft((current) =>
                          current
                            ? { ...current, [key]: event.target.value }
                            : current,
                        )
                      }
                      className="h-9 w-full rounded-md border border-white/10 bg-[#181513] px-3 text-sm text-white"
                    >
                      <option value="">Seleccionar provincia</option>
                      {provinces.map(([code, name]) => (
                        <option key={code} value={code}>
                          {name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      type={
                        numericFields.has(key)
                          ? "number"
                          : key === "recipientEmail"
                            ? "email"
                            : "text"
                      }
                      min={numericFields.has(key) ? "0.01" : undefined}
                      step={key === "declaredValue" ? "0.01" : "1"}
                      readOnly={key === "declaredValue"}
                      maxLength={
                        numericFields.has(key)
                          ? undefined
                          : key === "recipientEmail"
                            ? 254
                            : 191
                      }
                      value={draft[key]}
                      onChange={(event) =>
                        setDraft((current) =>
                          current
                            ? { ...current, [key]: event.target.value }
                            : current,
                        )
                      }
                      className="border-white/10 bg-black/20 text-white"
                    />
                  )}
                </label>
              ),
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="bg-gold-600 text-white hover:bg-gold-700"
              disabled={busy}
              onClick={() => void savePreparation()}
            >
              {busy ? "Guardando..." : "Guardar datos de preparación"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="text-stone-300 hover:bg-white/10 hover:text-white"
              disabled={busy}
              onClick={() => {
                setEditing(null);
                setDraft(null);
              }}
            >
              Cancelar edición
            </Button>
          </div>
        </div>
      )}

      {preview.length > 0 && (
        <div className="space-y-3 rounded-xl border border-white/10 bg-black/20 p-4">
          <h3 className="text-sm font-medium text-white">
            Revisión de la selección
          </h3>
          {preview.map((order) => (
            <div key={order.id} className="text-sm">
              <p
                className={
                  order.eligible && !order.issues.length
                    ? "text-emerald-200"
                    : "text-amber-200"
                }
              >
                {order.orderNumber} ·{" "}
                {order.eligible && !order.issues.length
                  ? "Datos completos"
                  : "Requiere revisión"}
              </p>
              {order.issues.length > 0 && (
                <ul className="mt-1 list-disc pl-5 text-xs text-stone-300">
                  {order.issues.map((issue, index) => (
                    <li key={`${issue}-${index}`}>{issue}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
          {format && (
            <p
              className={
                format.ready
                  ? "text-xs text-stone-400"
                  : "text-sm text-amber-200"
              }
            >
              {format.message}
            </p>
          )}
        </div>
      )}
      {hasExported && (
        <label className="flex items-start gap-3 rounded-xl border border-amber-400/20 bg-amber-500/10 p-4 text-sm text-amber-100">
          <input
            type="checkbox"
            className="mt-1 accent-gold-600"
            checked={confirmReexport}
            disabled={busy}
            onChange={(event) => setConfirmReexport(event.target.checked)}
          />
          <span>
            Hay pedidos incluidos en archivos anteriores. Confirmo que necesito
            otro archivo y revisaré en MiCorreo que no se creen envíos
            duplicados. Para obtener el mismo archivo, usá el historial.
          </span>
        </label>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-red-400/20 bg-red-500/10 p-3 text-sm text-red-200"
        >
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm text-stone-300">
          {message}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          variant="outline"
          className="border-white/15 bg-white/5 text-white hover:bg-white/10 hover:text-white"
          disabled={busy || !selected.length}
          onClick={() => void inspect()}
        >
          {busy ? "Procesando..." : "Revisar selección"}
        </Button>
        <Button
          type="button"
          className="bg-gold-600 text-white hover:bg-gold-700"
          disabled={busy || !canExport}
          onClick={() => void exportBatch()}
        >
          Generar archivo para MiCorreo
        </Button>
        {download && (
          <Button asChild className="bg-gold-600 text-white hover:bg-gold-700">
            <a href={download.url} download={download.filename}>
              <Download className="h-4 w-4" />
              Descargar archivo preparado
            </a>
          </Button>
        )}
      </div>

      <div className="space-y-3 border-t border-white/10 pt-5">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-medium text-white">Archivos generados</h3>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="text-stone-300 hover:bg-white/10 hover:text-white"
            disabled={historyBusy || busy}
            onClick={() => void refreshHistory()}
          >
            <RefreshCw className="h-4 w-4" />
            Actualizar historial
          </Button>
        </div>
        {batches.length ? (
          <ul className="space-y-2">
            {batches.map((batch) => (
              <li
                key={batch.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/20 p-3 text-sm"
              >
                <div>
                  <p className="font-medium text-stone-200">{batch.filename}</p>
                  <p className="text-xs text-stone-400">
                    {new Date(batch.createdAt).toLocaleString("es-AR")} ·{" "}
                    {batch.orderCount} pedidos
                    {batch.orderNumbers?.length
                      ? ` · ${batch.orderNumbers.join(", ")}`
                      : ""}
                  </p>
                </div>
                <a
                  className="inline-flex items-center gap-2 text-sm text-[#f0e6d1] underline underline-offset-4"
                  href={`/api/admin/shipping/batches/${encodeURIComponent(batch.id)}/download`}
                  download={batch.filename}
                >
                  <Download className="h-4 w-4" />
                  Volver a descargar
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-stone-400">
            {historyBusy
              ? "Cargando historial..."
              : "Todavía no se generaron archivos."}
          </p>
        )}
      </div>
    </section>
  );
}
