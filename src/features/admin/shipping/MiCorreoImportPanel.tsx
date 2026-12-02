"use client";

import { useRef, useState } from "react";
import { Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MiCorreoImportReview } from "./MiCorreoImportReview";

type ImportState = {
  id: string;
  status: string;
  extOrderId: string;
  externalShippingId?: string | null;
  trackingNumber?: string | null;
  lastError?: string | null;
  attempts: number;
  importedAt?: string | null;
};
export type MiCorreoImportOrder = {
  id: string;
  orderNumber: string;
  status: string;
  shippingWorkflow?: string | null;
  trackingNumber: string | null;
  shippingExportedAt?: string | null;
  shippingImport?: ImportState | null;
};
type Preparation = Record<string, string | number | null>;
const fields = [
  ["recipientName", "Nombre y apellido"],
  ["recipientFirstName", "Nombre"],
  ["recipientLastName", "Apellido"],
  ["recipientEmail", "Email del destinatario"],
  ["recipientPhone", "Teléfono (sólo dígitos)"],
  ["streetName", "Calle"],
  ["streetNumber", "Altura"],
  ["floor", "Piso (opcional)"],
  ["apartment", "Departamento (opcional)"],
  ["city", "Localidad"],
  ["provinceCode", "Letra de provincia del CPA"],
  ["postalCode", "Código postal"],
  ["weightGrams", "Peso embalado (g)"],
  ["heightCm", "Alto (cm)"],
  ["widthCm", "Ancho (cm)"],
  ["lengthCm", "Largo (cm)"],
  ["declaredValue", "Valor real del contenido (ARS)"],
] as const;
const numbers = new Set([
  "weightGrams",
  "heightCm",
  "widthCm",
  "lengthCm",
  "declaredValue",
]);
const labels: Record<string, string> = {
  PENDING: "Pendiente de importación",
  BLOCKED: "Requiere completar datos",
  FAILED: "Importación rechazada",
  PROCESSING: "Importación en curso",
  SENDING: "Importación en curso",
  UNKNOWN: "Resultado incierto: revisar MiCorreo",
  IMPORTED: "Registrado en MiCorreo",
};

export function MiCorreoImportPanel({
  orders,
  onUpdated,
}: {
  orders: MiCorreoImportOrder[];
  onUpdated: () => void | Promise<void>;
}) {
  const candidates = orders.filter(
    (order) =>
      order.shippingWorkflow === "api" &&
      ["CONFIRMED", "PROCESSING"].includes(order.status),
  );
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Preparation | null>(null);
  const [issues, setIssues] = useState<string[]>([]);
  const run = async (
    orderId: string,
    action: "import" | "csv" | "prepare" | "save",
  ) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(orderId);
    setError(null);
    setMessage(null);
    try {
      const url =
        action === "import"
          ? `/api/admin/orders/${orderId}/shipping-import`
          : action === "csv"
            ? `/api/admin/orders/${orderId}/shipping-workflow`
            : `/api/admin/orders/${orderId}/shipping`;
      const response = await fetch(url, {
        method:
          action === "prepare" ? "GET" : action === "save" ? "PATCH" : "POST",
        cache: "no-store",
        ...(action === "csv" || action === "save"
          ? {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(
                action === "csv" ? { workflow: "micorreo_csv" } : draft,
              ),
            }
          : {}),
      });
      const payload = await response.json();
      if (!response.ok)
        throw new Error(payload.message || "No pudimos actualizar el envío.");
      if (action === "prepare") {
        if (!payload.preparation)
          throw new Error("No pudimos recuperar los datos del envío.");
        setDraft(payload.preparation);
        setIssues(Array.isArray(payload.issues) ? payload.issues : []);
        setEditing(orderId);
      } else {
        if (action === "save") {
          setEditing(null);
          setDraft(null);
          setIssues([]);
        }
        setMessage(
          payload.message ||
            (action === "csv"
              ? "Pedido preparado para usar la alternativa CSV."
              : action === "save"
                ? "Datos guardados. La importación se procesará cuando corresponda."
                : "Solicitud procesada. Revisá el estado de la importación antes de volver a intentar."),
        );
        await onUpdated();
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "No pudimos procesar el envío.",
      );
      if (action === "import") {
        // A failed HTTP response can still have changed the durable import state.
        try {
          await onUpdated();
        } catch {
          /* The existing error remains visible. */
        }
      }
    } finally {
      setBusy(null);
      busyRef.current = false;
    }
  };
  return (
    <section className="space-y-4 rounded-[1.75rem] border border-white/10 bg-white/5 p-4 text-stone-100">
      <div className="flex items-center gap-2">
        <Truck className="h-5 w-5 text-[#d4b27d]" />
        <h2 className="text-lg font-semibold">Envíos por API MiCorreo</h2>
      </div>
      <p className="text-sm text-stone-300">
        Los pedidos confirmados se envían automáticamente a MiCorreo cuando la
        integración está habilitada y los datos están completos. Importar
        registra el envío; el pago y los rótulos se gestionan en MiCorreo. El
        despacho se confirma después desde el pedido.
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-200">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm text-amber-100">
          {message}
        </p>
      )}
      {!candidates.length && (
        <p className="text-sm text-stone-400">
          No hay pedidos por API confirmados o en preparación en el filtro
          actual.
        </p>
      )}
      {candidates.map((order) => {
        const state = order.shippingImport?.status || "PENDING";
        const frozen =
          ["UNKNOWN", "PROCESSING", "SENDING", "IMPORTED"].includes(state) ||
          Boolean(order.trackingNumber || order.shippingExportedAt);
        return (
          <div
            key={order.id}
            className="space-y-3 rounded-xl border border-white/10 bg-black/20 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium text-white">{order.orderNumber}</p>
              <p className="text-sm text-stone-300">{labels[state] || state}</p>
            </div>
            {state === "IMPORTED" && (
              <p className="text-sm text-stone-300">
                Pendiente de pagar y obtener el rótulo en el portal. Cargá el
                seguimiento real antes de registrar el despacho.
              </p>
            )}
            {state === "UNKNOWN" && (
              <p className="text-sm text-amber-100">
                No podemos confirmar si Correo recibió la solicitud. Revisá la
                orden en MiCorreo antes de generar otro envío o usar CSV.
              </p>
            )}
            {["UNKNOWN", "PROCESSING"].includes(state) && (
              <MiCorreoImportReview orderId={order.id} onUpdated={onUpdated} />
            )}
            {order.shippingImport?.lastError && (
              <p className="text-sm text-amber-100">
                {order.shippingImport.lastError}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="border-white/15 bg-white/5 text-white hover:bg-white/10 hover:text-white"
                disabled={Boolean(busy) || frozen}
                onClick={() => void run(order.id, "import")}
              >
                {busy === order.id ? "Procesando..." : "Enviar a MiCorreo"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-[#f0e6d1] hover:bg-white/10 hover:text-white"
                disabled={Boolean(busy) || frozen}
                onClick={() => void run(order.id, "prepare")}
              >
                Revisar datos de envío
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-stone-300 hover:bg-white/10 hover:text-white"
                disabled={Boolean(busy) || frozen}
                onClick={() => void run(order.id, "csv")}
              >
                Usar CSV
              </Button>
              {state === "IMPORTED" || state === "UNKNOWN" ? (
                <a
                  href="https://micorreo.correoargentino.com.ar/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="self-center text-sm text-[#d4b27d] underline"
                >
                  Abrir MiCorreo
                </a>
              ) : null}
            </div>
            {editing === order.id && draft && (
              <div className="space-y-4 border-t border-white/10 pt-4">
                <p className="text-xs text-stone-300">
                  Verificá el domicilio y las medidas reales del paquete. Se
                  conserva la dirección original de la compra.
                </p>
                {issues.length > 0 && (
                  <ul className="list-disc pl-5 text-xs text-amber-100">
                    {issues.map((issue, index) => (
                      <li key={index}>{issue}</li>
                    ))}
                  </ul>
                )}
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {fields.map(([key, label]) => (
                    <label
                      key={key}
                      className="block space-y-2 text-xs text-stone-300"
                    >
                      <span>{label}</span>
                      <Input
                        type={
                          numbers.has(key)
                            ? "number"
                            : key === "recipientEmail"
                              ? "email"
                              : "text"
                        }
                        value={draft[key] ?? ""}
                        readOnly={key === "declaredValue"}
                        maxLength={
                          numbers.has(key)
                            ? undefined
                            : key === "floor" || key === "apartment"
                              ? 3
                              : key === "streetNumber"
                                ? 30
                                : key === "recipientEmail"
                                  ? 254
                                  : 191
                        }
                        min={numbers.has(key) ? 1 : undefined}
                        step={key === "declaredValue" ? "0.01" : "1"}
                        className="border-white/10 bg-black/20 text-white"
                        onChange={(event) =>
                          setDraft((previous) =>
                            previous
                              ? {
                                  ...previous,
                                  [key]: numbers.has(key)
                                    ? event.target.value === ""
                                      ? null
                                      : Number(event.target.value)
                                    : event.target.value,
                                }
                              : previous,
                          )
                        }
                      />
                    </label>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    className="bg-gold-600 text-white hover:bg-gold-700"
                    disabled={Boolean(busy)}
                    onClick={() => void run(order.id, "save")}
                  >
                    Guardar datos de envío
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-stone-300 hover:bg-white/10 hover:text-white"
                    disabled={Boolean(busy)}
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
          </div>
        );
      })}
    </section>
  );
}
