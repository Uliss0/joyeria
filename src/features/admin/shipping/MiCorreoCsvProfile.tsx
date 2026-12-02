"use client";

import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  parseCsvHeader,
  type MiCorreoCsvProfile as CsvProfile,
} from "@/lib/shipping/csv-format";
type Field = { key: string; label: string };
const MAX_TEMPLATE_BYTES = 256 * 1024;
const selectClass =
  "block w-full rounded-lg border border-border bg-background p-3 text-sm text-foreground";

export function MiCorreoCsvProfile() {
  const [profile, setProfile] = useState<CsvProfile | null>(null);
  const [fields, setFields] = useState<Field[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetch("/api/admin/shipping/csv-profile", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok)
          throw new Error(
            payload.message || "No se pudo cargar el formato CSV.",
          );
        if (!Array.isArray(payload.fields))
          throw new Error("No se pudieron cargar los campos de exportación.");
        if (!controller.signal.aborted) {
          setProfile(payload.profile || null);
          setFields(payload.fields);
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error
              ? cause.message
              : "No se pudo cargar el formato CSV.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [reload]);

  const change = <K extends keyof CsvProfile>(key: K, value: CsvProfile[K]) => {
    setMessage("");
    setProfile((previous) =>
      previous ? { ...previous, [key]: value, confirmed: false } : previous,
    );
  };
  const changeColumn = (index: number, source: string, value?: string) => {
    setMessage("");
    setProfile((previous) =>
      previous
        ? {
            ...previous,
            confirmed: false,
            columns: previous.columns.map((column, position) =>
              position === index
                ? {
                    header: column.header,
                    source,
                    ...(source === "constant" ? { value: value ?? "" } : {}),
                  }
                : column,
            ),
          }
        : previous,
    );
  };
  const readTemplate = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    setMessage("");
    if (!/\.csv$/i.test(file.name) || file.size > MAX_TEMPLATE_BYTES) {
      setError("Usá la plantilla .csv de MiCorreo, de hasta 256 KB.");
      return;
    }
    setReading(true);
    try {
      // Only the header and format are retained. Sample/customer rows never
      // leave the browser and are not saved in the profile request.
      const bytes = await file.arrayBuffer();
      let template: string;
      try {
        template = new TextDecoder("utf-8", {
          fatal: true,
          ignoreBOM: true,
        }).decode(bytes);
      } catch {
        throw new Error(
          "La plantilla debe estar codificada en UTF-8. Revisá el archivo original de MiCorreo.",
        );
      }
      const detected = parseCsvHeader(template);
      setProfile({
        headers: detected.headers,
        delimiter: detected.delimiter,
        includeBom: detected.includeBom,
        includeHeader: true,
        confirmed: false,
        weightUnit: "g",
        decimalSeparator: ".",
        provinceFormat: "name",
        serviceValues: { standard: "", express: "" },
        columns: detected.headers.map((header) => ({ header, source: "" })),
      });
      setMessage(
        "Cabecera leída. Asigná los campos y verificá el formato antes de habilitarlo.",
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "No pudimos leer la cabecera de la plantilla.",
      );
    } finally {
      setReading(false);
    }
  };
  const complete = Boolean(
    profile &&
    profile.columns.every((column) =>
      fields.some((field) => field.key === column.source),
    ),
  );
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!profile || !complete || !profile.confirmed || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/shipping/csv-profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profile),
      });
      const payload = await response.json();
      if (!response.ok)
        throw new Error(
          payload.message || "No se pudo guardar el formato CSV.",
        );
      setProfile(payload.profile || profile);
      setMessage(
        payload.message ||
          "Formato CSV guardado. Ya podés preparar la exportación desde Pedidos.",
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "No se pudo guardar el formato CSV.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="mt-6 space-y-5 rounded-2xl border border-border bg-card p-6 text-foreground"
      aria-labelledby="micorreoCsvHeading"
    >
      <div className="space-y-2">
        <h2
          id="micorreoCsvHeading"
          className="text-lg font-serif font-semibold"
        >
          Plantilla para carga masiva en MiCorreo
        </h2>
        <p className="text-sm text-muted-foreground">
          Descargá la plantilla vigente en tu cuenta de MiCorreo, desde Nuevo
          Envío → Masivo. Cargá aquí ese CSV y relacioná cada columna con un
          dato del pedido. Se conserva el orden de sus columnas.
        </p>
        <a
          href="https://micorreo.correoargentino.com.ar/"
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-gold-600 underline underline-offset-4 dark:text-gold-400"
        >
          Abrir MiCorreo
        </a>
      </div>
      {loading ? (
        <p role="status" className="text-sm text-muted-foreground">
          Cargando formato CSV...
        </p>
      ) : (
        <>
          <label className="block space-y-2 text-sm">
            <span>Plantilla oficial CSV (hasta 256 KB)</span>
            <Input
              type="file"
              accept=".csv,text/csv"
              disabled={busy || reading || fields.length === 0}
              onChange={(event) => void readTemplate(event)}
            />
          </label>
          <p className="text-xs text-muted-foreground">
            El archivo se lee en tu navegador. Sólo se guardan cabecera y
            configuración; no se envían filas de ejemplo ni datos personales que
            contenga.
          </p>
          {reading && (
            <p role="status" className="text-sm text-muted-foreground">
              Leyendo cabecera...
            </p>
          )}
          {profile ? (
            <form onSubmit={save} className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-2 text-sm">
                  <span>Separador de columnas</span>
                  <select
                    className={selectClass}
                    value={profile.delimiter}
                    onChange={(event) =>
                      change(
                        "delimiter",
                        event.target.value as CsvProfile["delimiter"],
                      )
                    }
                  >
                    <option value=",">Coma (,)</option>
                    <option value=";">Punto y coma (;)</option>
                    <option value={"\t"}>Tabulación</option>
                  </select>
                </label>
                <label className="block space-y-2 text-sm">
                  <span>Unidad de peso que pide la plantilla</span>
                  <select
                    className={selectClass}
                    value={profile.weightUnit}
                    onChange={(event) =>
                      change(
                        "weightUnit",
                        event.target.value as CsvProfile["weightUnit"],
                      )
                    }
                  >
                    <option value="g">Gramos</option>
                    <option value="kg">Kilogramos</option>
                  </select>
                </label>
                <label className="block space-y-2 text-sm">
                  <span>Separador decimal</span>
                  <select
                    className={selectClass}
                    value={profile.decimalSeparator}
                    onChange={(event) =>
                      change(
                        "decimalSeparator",
                        event.target.value as CsvProfile["decimalSeparator"],
                      )
                    }
                  >
                    <option value=".">Punto (1.5)</option>
                    <option value=",">Coma (1,5)</option>
                  </select>
                </label>
                <label className="block space-y-2 text-sm">
                  <span>Formato de provincia</span>
                  <select
                    className={selectClass}
                    value={profile.provinceFormat}
                    onChange={(event) =>
                      change(
                        "provinceFormat",
                        event.target.value as CsvProfile["provinceFormat"],
                      )
                    }
                  >
                    <option value="name">Nombre de provincia</option>
                    <option value="code">Código de provincia</option>
                  </select>
                </label>
              </div>
              <p className="text-xs text-muted-foreground">
                Verificá estas opciones en las instrucciones de tu plantilla.
                Las medidas del paquete están expresadas en centímetros. Los
                códigos de servicio o provincia deben coincidir con los que
                admite tu cuenta.
              </p>
              <div className="flex flex-wrap gap-5 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="accent-gold-600"
                    checked={profile.includeHeader}
                    onChange={(event) =>
                      change("includeHeader", event.target.checked)
                    }
                  />
                  Incluir fila de encabezados
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="accent-gold-600"
                    checked={profile.includeBom}
                    onChange={(event) =>
                      change("includeBom", event.target.checked)
                    }
                  />
                  UTF-8 con BOM
                </label>
              </div>
              <div className="space-y-3">
                <h3 className="text-sm font-medium">Datos de cada columna</h3>
                {profile.columns.map((column, index) => (
                  <div
                    key={`${index}:${column.header}`}
                    className="grid gap-3 rounded-xl border border-border bg-background/50 p-3 sm:grid-cols-2"
                  >
                    <label className="block min-w-0 space-y-2 text-sm">
                      <span className="block break-words">
                        {index + 1}. {column.header || "(encabezado vacío)"}
                      </span>
                      <select
                        aria-label={`Dato para columna ${index + 1}: ${column.header}`}
                        className={selectClass}
                        value={column.source}
                        onChange={(event) =>
                          changeColumn(index, event.target.value)
                        }
                      >
                        <option value="">Seleccionar dato</option>
                        {fields.map((field) => (
                          <option key={field.key} value={field.key}>
                            {field.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    {column.source === "constant" ? (
                      <label className="block space-y-2 text-sm">
                        <span>Valor fijo de la columna {index + 1}</span>
                        <Input
                          value={column.value || ""}
                          maxLength={191}
                          onChange={(event) =>
                            changeColumn(index, "constant", event.target.value)
                          }
                        />
                      </label>
                    ) : (
                      <p className="self-center text-xs text-muted-foreground">
                        {column.source === "blank"
                          ? "Se exportará vacía."
                          : "Se completa con los datos revisados de cada pedido."}
                      </p>
                    )}
                  </div>
                ))}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-2 text-sm">
                  <span>Valor de servicio estándar según plantilla</span>
                  <Input
                    value={profile.serviceValues.standard}
                    maxLength={80}
                    onChange={(event) =>
                      change("serviceValues", {
                        ...profile.serviceValues,
                        standard: event.target.value,
                      })
                    }
                  />
                </label>
                <label className="block space-y-2 text-sm">
                  <span>Valor de servicio express según plantilla</span>
                  <Input
                    value={profile.serviceValues.express}
                    maxLength={80}
                    onChange={(event) =>
                      change("serviceValues", {
                        ...profile.serviceValues,
                        express: event.target.value,
                      })
                    }
                  />
                </label>
              </div>
              <p className="text-xs text-muted-foreground">
                Estos valores se usan al asignar una columna al servicio. No se
                infieren códigos del nombre comercial del envío.
              </p>
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-1 accent-gold-600"
                  checked={profile.confirmed}
                  disabled={!complete}
                  onChange={(event) => {
                    setMessage("");
                    setProfile((previous) =>
                      previous
                        ? { ...previous, confirmed: event.target.checked }
                        : previous,
                    );
                  }}
                />
                <span>
                  Verifiqué que este formato coincide con la plantilla vigente
                  de mi cuenta MiCorreo.
                </span>
              </label>
              <p className="text-xs text-muted-foreground">
                Descargar el CSV no carga pedidos en Correo ni los marca
                enviados. Subilo desde MiCorreo y revisá su resultado antes de
                pagar. Evitá abrir y volver a guardar el archivo en Excel: puede
                cambiar códigos postales, teléfonos o separadores.
              </p>
              <Button
                type="submit"
                disabled={!complete || !profile.confirmed || busy || reading}
              >
                {busy ? "Guardando..." : "Guardar formato CSV"}
              </Button>
            </form>
          ) : (
            !error && (
              <p className="text-sm text-muted-foreground">
                Todavía no hay una plantilla configurada. Cargá el CSV de tu
                cuenta para preparar las exportaciones.
              </p>
            )
          )}
        </>
      )}
      {error && (
        <div
          role="alert"
          className="space-y-2 text-sm text-red-600 dark:text-red-400"
        >
          <p>{error}</p>
          {!profile && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setReload((value) => value + 1)}
            >
              Reintentar carga
            </Button>
          )}
        </div>
      )}
      {message && (
        <p role="status" className="text-sm text-muted-foreground">
          {message}
        </p>
      )}
    </section>
  );
}
