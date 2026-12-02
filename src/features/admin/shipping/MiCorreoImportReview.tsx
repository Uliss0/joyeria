"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
export function MiCorreoImportReview({
  orderId,
  onUpdated,
}: {
  orderId: string;
  onUpdated: () => void | Promise<void>;
}) {
  const [resolution, setResolution] = useState("imported");
  const [note, setNote] = useState("");
  const [trackingNumber, setTracking] = useState("");
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const save = async () => {
    if (busy || !checked || !note.trim()) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(
        `/api/admin/orders/${encodeURIComponent(orderId)}/shipping-import/reconcile`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            resolution,
            confirmedPortalChecked: checked,
            note,
            ...(resolution === "imported" && trackingNumber.trim()
              ? { trackingNumber }
              : {}),
          }),
        },
      );
      const payload = await response.json();
      if (!response.ok)
        throw new Error(payload.message || "No pudimos registrar la revisión.");
      setMessage(payload.message);
      await onUpdated();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "No pudimos registrar la revisión.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3 border-t border-white/10 pt-3 text-sm text-stone-300">
      <p>
        Si la importación quedó en curso por más de 90 segundos o su resultado
        es incierto, verificá la referencia del pedido en MiCorreo antes de
        habilitar otro intento.
      </p>
      <label className="block space-y-2">
        <span>Resultado comprobado en MiCorreo</span>
        <select
          value={resolution}
          onChange={(event) => {
            setResolution(event.target.value);
            setChecked(false);
          }}
          className="w-full rounded-md border border-white/10 bg-[#181513] p-2"
        >
          <option value="imported">El pedido ya está registrado</option>
          <option value="not_imported">Confirmé que no se creó el envío</option>
        </select>
      </label>
      {resolution === "imported" && (
        <label className="block space-y-2">
          <span>Tracking real, si ya está disponible</span>
          <Input
            maxLength={40}
            value={trackingNumber}
            onChange={(event) => setTracking(event.target.value)}
            className="border-white/10 bg-black/20 text-white"
          />
        </label>
      )}
      <label className="block space-y-2">
        <span>Nota de la revisión</span>
        <Input
          value={note}
          maxLength={2000}
          onChange={(event) => setNote(event.target.value)}
          className="border-white/10 bg-black/20 text-white"
        />
      </label>
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => setChecked(event.target.checked)}
          className="mt-1 accent-gold-600"
        />
        Revisé el portal y confirmé este resultado para evitar duplicar el
        envío.
      </label>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busy || !checked || !note.trim()}
        onClick={() => void save()}
      >
        {busy ? "Guardando..." : "Guardar revisión de MiCorreo"}
      </Button>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
