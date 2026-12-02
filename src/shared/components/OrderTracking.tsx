"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

type Tracking = {
  trackingNumber?: string;
  status?: string | null;
  events?: Array<{
    date: string | null;
    description: string;
    location: string | null;
  }>;
};
type TrackingState = { tracking: Tracking | null; checkedAt: string | null };
const REFRESH_INTERVAL_MS = 15 * 60_000;

function initialState(
  tracking: unknown,
  checkedAt: string | null | undefined,
  code: string | null,
): TrackingState {
  const value = tracking as Tracking | null;
  return {
    tracking: value?.trackingNumber === code ? value : null,
    checkedAt:
      value?.trackingNumber === code &&
      checkedAt &&
      Number.isFinite(Date.parse(checkedAt))
        ? checkedAt
        : null,
  };
}

export function OrderTracking({
  orderId,
  trackingNumber,
  workflow,
  initialTracking,
  initialCheckedAt,
  onUpdated,
}: {
  orderId: string;
  trackingNumber: string | null;
  workflow?: string | null;
  initialTracking?: unknown;
  initialCheckedAt?: string | null;
  onUpdated?: (result: {
    orderStatus?: string;
    deliveredAt?: string | null;
  }) => void;
}) {
  const code = trackingNumber?.trim().toUpperCase() || null;
  const apiEnabled = workflow === "api";
  const identity = `${orderId}:${code}:${apiEnabled ? "api" : "manual"}`;
  const [result, setResult] = useState<TrackingState>(() =>
    initialState(initialTracking, initialCheckedAt, code),
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const resultRef = useRef(result);
  const identityRef = useRef(identity);
  identityRef.current = identity;
  const mounted = useRef(false);
  const busyRef = useRef(false);
  const terminal = useRef(false);
  const lastAttempt = useRef(0);
  const requestVersion = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const reportedStatus = useRef<string | null>(null);
  const onUpdatedRef = useRef(onUpdated);
  onUpdatedRef.current = onUpdated;

  const refresh = useCallback(async () => {
    if (!apiEnabled || !code || busyRef.current) return;
    const version = ++requestVersion.current;
    const current = () =>
      mounted.current &&
      identityRef.current === identity &&
      requestVersion.current === version;
    const requestController = new AbortController();
    controller.current = requestController;
    busyRef.current = true;
    lastAttempt.current = Date.now();
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(
        `/api/orders/${encodeURIComponent(orderId)}/tracking`,
        { method: "POST", cache: "no-store", signal: requestController.signal },
      );
      const payload = await response.json();
      if (!current()) return;
      if (payload.tracking?.trackingNumber === code) {
        const next = initialState(payload.tracking, payload.checkedAt, code);
        resultRef.current = next;
        setResult(next);
      }
      if (payload.terminal === true || payload.manual === true)
        terminal.current = true;
      if (
        typeof payload.orderStatus === "string" &&
        payload.orderStatus !== reportedStatus.current
      ) {
        reportedStatus.current = payload.orderStatus;
        onUpdatedRef.current?.({
          orderStatus: payload.orderStatus,
          ...(typeof payload.deliveredAt === "string"
            ? { deliveredAt: payload.deliveredAt }
            : {}),
        });
      }
      if (payload.message) setMessage(String(payload.message));
      else if (!response.ok) setMessage("No pudimos consultar el seguimiento.");
    } catch {
      if (current() && !requestController.signal.aborted)
        setMessage("No pudimos consultar el seguimiento. Intentá nuevamente.");
    } finally {
      if (current()) {
        busyRef.current = false;
        setBusy(false);
        controller.current = null;
      }
    }
  }, [apiEnabled, code, identity, orderId]);

  useEffect(() => {
    mounted.current = true;
    busyRef.current = false;
    terminal.current = false;
    lastAttempt.current = 0;
    reportedStatus.current = null;
    const initial = initialState(initialTracking, initialCheckedAt, code);
    resultRef.current = initial;
    setResult(initial);
    setBusy(false);
    setMessage(null);
    const refreshWhenDue = () => {
      if (
        !apiEnabled ||
        !code ||
        document.visibilityState !== "visible" ||
        terminal.current ||
        busyRef.current
      )
        return;
      const checked = resultRef.current.checkedAt
        ? Date.parse(resultRef.current.checkedAt)
        : 0;
      if (
        Date.now() >=
        Math.max(
          checked + REFRESH_INTERVAL_MS,
          lastAttempt.current + REFRESH_INTERVAL_MS,
        )
      )
        void refresh();
    };
    refreshWhenDue();
    const timer = apiEnabled ? setInterval(refreshWhenDue, 60_000) : null;
    if (apiEnabled)
      document.addEventListener("visibilitychange", refreshWhenDue);
    return () => {
      mounted.current = false;
      requestVersion.current += 1;
      controller.current?.abort();
      if (timer !== null) clearInterval(timer);
      if (apiEnabled)
        document.removeEventListener("visibilitychange", refreshWhenDue);
    };
    // Same-shipment snapshots merge below without resetting polling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity, refresh]);

  useEffect(() => {
    const initial = initialState(initialTracking, initialCheckedAt, code);
    if (
      initial.tracking &&
      initial.checkedAt &&
      Date.parse(initial.checkedAt) >
        Date.parse(resultRef.current.checkedAt || "1970-01-01")
    ) {
      resultRef.current = initial;
      setResult(initial);
    }
  }, [initialTracking, initialCheckedAt, code]);

  if (!code)
    return (
      <p className="text-sm opacity-75">
        El seguimiento estará disponible cuando se registre el despacho.
      </p>
    );
  if (!apiEnabled)
    return (
      <div className="space-y-3 text-sm">
        <p className="font-medium">Correo Argentino · {code}</p>
        <p className="opacity-75">
          Este envío se gestiona desde MiCorreo. Consultá sus movimientos en el
          seguimiento oficial con este código.
        </p>
        <a
          href="https://www.correoargentino.com.ar/seguimiento-de-envios"
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-4"
        >
          Seguimiento oficial
        </a>
      </div>
    );
  const tracking =
    result.tracking?.trackingNumber === code ? result.tracking : null;
  return (
    <div className="space-y-3 text-sm">
      <p className="font-medium">Correo Argentino · {code}</p>
      {tracking?.status && (
        <p>Estado informado por Correo: {tracking.status}</p>
      )}
      {tracking?.events?.length ? (
        <ol className="space-y-2 border-l border-current/20 pl-4">
          {tracking.events.map((event, index) => (
            <li key={`${event.date}-${index}`}>
              <p className="font-medium">{event.description}</p>
              <p className="opacity-75">
                {[event.date, event.location].filter(Boolean).join(" · ")}
              </p>
            </li>
          ))}
        </ol>
      ) : null}
      {tracking && result.checkedAt && (
        <p className="text-xs opacity-70">
          Última consulta: {new Date(result.checkedAt).toLocaleString("es-AR")}
        </p>
      )}
      {message && (
        <p role="status" className="opacity-80">
          {message}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void refresh()}
        >
          {busy ? "Consultando..." : "Consultar seguimiento"}
        </Button>
        <a
          href="https://www.correoargentino.com.ar/seguimiento-de-envios"
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-4"
        >
          Seguimiento oficial
        </a>
      </div>
    </div>
  );
}
