"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/orders";
import type { ShippingConfig } from "@/lib/shipping/settings";
import { MiCorreoCsvProfile } from "@/features/admin/shipping/MiCorreoCsvProfile";

type Connection = {
  ratesConfigured: boolean;
  trackingConfigured: boolean;
  importsConfigured?: boolean;
  environment: string | null;
};
type Automation = {
  enabled: boolean;
  configured: boolean;
  intervalMinutes: number;
};
type EmailStatus = {
  enabled: boolean;
  configured: boolean;
  ready: boolean;
  provider: "resend" | "brevo";
};
export default function ShippingSettingsPage() {
  const { data: session, status } = useSession();
  const [config, setConfig] = useState<ShippingConfig | null>(null);
  const [connection, setConnection] = useState<Connection | null>(null);
  const [automation, setAutomation] = useState<Automation | null>(null);
  const [email, setEmail] = useState<EmailStatus | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (session?.user?.role !== "ADMIN") return;
    const controller = new AbortController();
    setMessage("");
    fetch("/api/admin/shipping", { signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.message);
        setConfig(payload.config);
        setConnection(payload.connection);
        setAutomation(payload.automation);
        setEmail(payload.email);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setMessage(error.message || "No se pudo cargar la configuración.");
      });
    return () => controller.abort();
  }, [session?.user?.role, reload]);
  if (status === "loading") return <p className="p-8">Cargando...</p>;
  if (session?.user?.role !== "ADMIN")
    return <p className="p-8">Acceso exclusivo para administradores.</p>;

  const update = <K extends keyof ShippingConfig>(
    key: K,
    value: ShippingConfig[K],
  ) =>
    setConfig((previous) =>
      previous ? { ...previous, [key]: value } : previous,
    );
  const updateInsurance = <K extends keyof ShippingConfig["insurance"]>(
    key: K,
    value: ShippingConfig["insurance"][K],
  ) =>
    setConfig((previous) =>
      previous
        ? { ...previous, insurance: { ...previous.insurance, [key]: value } }
        : previous,
    );
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/shipping", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message);
      setConfig(payload.config);
      setMessage("Configuración guardada. Se aplicará a las nuevas compras.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "No se pudo guardar.",
      );
    } finally {
      setBusy(false);
    }
  };
  const synchronize = async () => {
    if (syncBusy) return;
    setSyncBusy(true);
    setSyncMessage("");
    try {
      const response = await fetch("/api/admin/shipping/sync", {
        method: "POST",
        cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok)
        throw new Error(
          payload.message || "No pudimos sincronizar los envíos.",
        );
      const result = payload.result;
      setSyncMessage(
        `${payload.message || "Sincronización completada."}${result?.imports ? ` Importados a MiCorreo: ${result.imports.imported ?? 0}. Requieren revisión: ${(result.imports.blocked ?? 0) + (result.imports.unknown ?? 0)}.${result.imports.hasMore ? " Quedan importaciones pendientes." : ""}` : ""}${result ? ` Seguimientos revisados: ${result.processed ?? 0}. Actualizados: ${result.refreshed ?? 0}. Con error: ${result.failed ?? 0}.${result.hasMore ? " Quedan envíos para la próxima pasada." : ""}` : ""}`,
      );
    } catch (error) {
      setSyncMessage(
        error instanceof Error
          ? error.message
          : "No pudimos sincronizar los envíos.",
      );
    } finally {
      setSyncBusy(false);
    }
  };
  const numericFields: Array<{
    key:
      | "standardCost"
      | "expressCost"
      | "freeShippingThreshold"
      | "packageWeightGrams"
      | "packageHeightCm"
      | "packageWidthCm"
      | "packageLengthCm"
      | "maxItemsPerPackage";
    label: string;
    step?: string;
    nullable?: boolean;
  }> = [
    {
      key: "standardCost",
      label: "Tarifa estándar de la tienda (ARS)",
      step: "0.01",
    },
    {
      key: "expressCost",
      label: "Tarifa express de la tienda (ARS)",
      step: "0.01",
    },
    {
      key: "freeShippingThreshold",
      label: "Envío estándar gratis desde (ARS; vacío desactiva)",
      step: "0.01",
      nullable: true,
    },
    {
      key: "packageWeightGrams",
      label: "Peso total del paquete embalado (gramos)",
      nullable: true,
    },
    { key: "packageHeightCm", label: "Alto del paquete (cm)", nullable: true },
    { key: "packageWidthCm", label: "Ancho del paquete (cm)", nullable: true },
    { key: "packageLengthCm", label: "Largo del paquete (cm)", nullable: true },
    {
      key: "maxItemsPerPackage",
      label: "Cantidad máxima de piezas que admite ese paquete",
      nullable: true,
    },
  ];
  return (
    <main className="mx-auto max-w-4xl px-4 py-10 text-foreground">
      <Link href="/admin/orders" className="text-sm underline">
        Volver a pedidos
      </Link>
      <h1 className="mt-4 text-3xl font-serif">Envíos y promociones</h1>
      <p className="mt-3 text-muted-foreground">
        Definí cuánto paga el cliente. El envío gratuito se aplica al estándar
        cuando el subtotal de productos alcanza el mínimo; la tienda absorbe ese
        costo.
      </p>
      <div className="mt-6 space-y-2 rounded-2xl border border-border bg-card p-6 text-sm">
        <h2 className="text-lg font-serif font-semibold">
          {config?.workflow === "api"
            ? "Importación automática en MiCorreo"
            : "Preparación por carga masiva en MiCorreo"}
        </h2>
        <p className="text-muted-foreground">
          {config?.workflow === "api"
            ? "Los pedidos con pago aprobado y datos completos se registran en MiCorreo por API cuando la integración está habilitada. Después pagás los envíos y obtenés los rótulos en MiCorreo."
            : "Desde Pedidos seleccioná las compras confirmadas, verificá los datos de destinatarios y paquetes y generá el archivo de carga masiva. Después cargalo en MiCorreo para pagar los envíos y obtener los rótulos."}
        </p>
        <p className="text-muted-foreground">
          Al despachar, registrá el código de seguimiento y la contratación de
          Valor Declarado cuando corresponda. Registrar el envío no despacha
          pedidos ni envía avisos de despacho.
        </p>
        {config?.workflow === "api" && (
          <p className="text-muted-foreground">
            Revisá que los datos del remitente y el domicilio de origen de la
            cuenta MiCorreo sean correctos antes de habilitar la importación. La
            alternativa CSV permanece disponible para pedidos que todavía no
            fueron enviados a Correo.
          </p>
        )}
        <Link
          href="/admin/orders"
          className="inline-flex text-gold-600 underline underline-offset-4 dark:text-gold-400"
        >
          Gestionar envíos desde Pedidos
        </Link>
      </div>
      {message && (
        <p role="status" className="my-4 rounded-xl border border-border p-4">
          {message}
        </p>
      )}
      {config && (
        <section className="mt-6 space-y-3 rounded-2xl border border-border bg-card p-6">
          <h2 className="text-lg font-serif font-semibold">
            Seguimiento y avisos automáticos
          </h2>
          <p className="text-sm text-muted-foreground">
            {config.workflow === "micorreo_csv"
              ? "Seguimiento: código y enlace oficial de Correo. Los movimientos y la entrega se registran desde Pedidos."
              : "Sincronización de pedidos API:"}{" "}
            {config.workflow === "api" && (
              <>
                {automation?.enabled && automation.configured
                  ? "habilitada en el servidor"
                  : "pendiente de habilitación o configuración"}
                . El seguimiento se consulta como máximo cada 15 minutos.
              </>
            )}
          </p>
          <p className="text-sm text-muted-foreground">
            Importación API:{" "}
            {connection?.importsConfigured
              ? "habilitada y configurada"
              : "pendiente de habilitación o credenciales"}
            . Registrar el envío por API no compra el rótulo ni registra el
            despacho.
          </p>
          <p className="text-sm text-muted-foreground">
            Mails de pedidos:{" "}
            {email?.ready
              ? `habilitados con ${email.provider === "brevo" ? "Brevo" : "Resend"}`
              : "pendientes de habilitación o configuración"}
            .
          </p>
          <p className="text-xs text-muted-foreground">
            Programá la tarea cada 5 minutos para importar los pedidos API
            pendientes, consultar sus seguimientos y reintentar avisos. La
            alternativa CSV y su gestión manual no requieren credenciales API.
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={
              syncBusy ||
              (!email?.ready &&
                !connection?.trackingConfigured &&
                !connection?.importsConfigured)
            }
            onClick={() => void synchronize()}
          >
            {syncBusy
              ? "Procesando..."
              : config.workflow === "micorreo_csv"
                ? "Reintentar avisos pendientes"
                : "Sincronizar envíos"}
          </Button>
          {syncMessage && (
            <p role="status" className="text-sm text-muted-foreground">
              {syncMessage}
            </p>
          )}
        </section>
      )}
      {!config ? (
        <Button
          className="mt-4"
          onClick={() => setReload((value) => value + 1)}
        >
          Reintentar carga
        </Button>
      ) : (
        <form
          onSubmit={save}
          className="mt-6 space-y-6 rounded-2xl border border-border bg-card p-6"
        >
          <label className="block space-y-2">
            <span>Cómo gestionar los envíos</span>
            <select
              value={config.workflow}
              onChange={(event) =>
                update(
                  "workflow",
                  event.target.value as ShippingConfig["workflow"],
                )
              }
              className="block w-full rounded-lg border border-border bg-background p-3"
            >
              <option value="micorreo_csv">
                MiCorreo: archivo CSV y carga en el portal
              </option>
              <option value="api">
                MiCorreo: importación automática por API
              </option>
            </select>
          </label>
          <p className="text-xs text-muted-foreground">
            La modalidad queda guardada en cada pedido. La carga por archivo
            funciona con tarifas de la tienda y no requiere credenciales API; si
            tenés acceso al cotizador, también podés usarlo sin cambiar la
            gestión por CSV.
          </p>
          <label className="block space-y-2">
            <span>Cómo calcular el costo</span>
            <select
              value={config.mode}
              onChange={(event) =>
                update("mode", event.target.value as ShippingConfig["mode"])
              }
              className="block w-full rounded-lg border border-border bg-background p-3"
            >
              <option value="fixed">Tarifas definidas por la tienda</option>
              <option value="correo">Cotización de Correo Argentino</option>
            </select>
          </label>
          <p className="text-sm text-muted-foreground">
            Las tarifas iniciales de $5.000 y $12.000 conservan los valores
            anteriores: revisalas antes de vender. En modo Correo se cobra la
            cotización disponible para domicilio; si Correo falla, el cliente
            debe reintentar. Express sólo aparece si hay un servicio compatible.
          </p>
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              checked={config.workflow !== "api" && config.expressEnabled}
              disabled={config.workflow === "api"}
              onChange={(event) =>
                update("expressEnabled", event.target.checked)
              }
            />
            {config.workflow === "api"
              ? "API MiCorreo: servicio estándar CP"
              : "Ofrecer express cuando esté disponible"}
          </label>
          <div className="grid gap-5 sm:grid-cols-2">
            {numericFields.map((field) => (
              <label key={field.key} className="block space-y-2">
                <span className="text-sm">{field.label}</span>
                <Input
                  type="number"
                  step={field.step || "1"}
                  min={
                    field.key === "standardCost" || field.key === "expressCost"
                      ? "0"
                      : field.key === "freeShippingThreshold"
                        ? "0.01"
                        : "1"
                  }
                  value={config[field.key] ?? ""}
                  required={
                    !field.nullable ||
                    (config.mode === "correo" &&
                      field.key !== "freeShippingThreshold")
                  }
                  onChange={(event) =>
                    update(
                      field.key,
                      event.target.value === ""
                        ? (null as never)
                        : Number(event.target.value),
                    )
                  }
                />
              </label>
            ))}
          </div>
          <label className="block space-y-2">
            <span>Código postal de origen (para cotizar con Correo)</span>
            <Input
              value={config.originPostalCode}
              maxLength={8}
              required={config.mode === "correo"}
              onChange={(event) =>
                update("originPostalCode", event.target.value.toUpperCase())
              }
            />
          </label>
          <p className="text-sm text-muted-foreground">
            Informá peso y medidas reales del paquete completo, incluida la
            caja. Las compras que excedan su capacidad requieren coordinar otro
            embalaje. Los campos históricos de peso de productos no se usan
            hasta definir sus unidades y completar el catálogo.
          </p>
          <div className="rounded-xl border border-border p-4 text-sm space-y-2">
            <p>
              Cotización API:{" "}
              {connection?.ratesConfigured
                ? "credenciales configuradas"
                : "faltan credenciales en el servidor"}
              . Seguimiento API:{" "}
              {connection?.trackingConfigured
                ? "credenciales configuradas"
                : "pendiente"}
              . Ambiente: {connection?.environment || "sin configurar"}.
            </p>
            <p>
              Para alhajas y metales preciosos, confirmá con Correo el servicio,
              Valor Declarado y su costo. La cotización básica no acredita
              cobertura.{" "}
              <a
                className="underline"
                href="https://www.correoargentino.com.ar/atencion-al-cliente/preguntas-frecuentes"
                target="_blank"
                rel="noopener noreferrer"
              >
                Condiciones de Correo Argentino
              </a>
              .
            </p>
            <p>
              La cuenta MiCorreo se usa para pagar el envío y obtener el rótulo.
              Después cargá el código de seguimiento en el pedido.
            </p>
          </div>
          <fieldset className="space-y-4 border-t border-border pt-6">
            <legend className="text-lg font-serif font-semibold">
              Valor Declarado
            </legend>
            <p className="text-sm text-muted-foreground">
              Configurá el cargo y las condiciones del servicio contratado.
              Antes de habilitarlo, verificá que ese contrato admita los
              artículos vendidos: algunas condiciones de paquetería excluyen
              alhajas aun con Valor Declarado. La selección se guarda en el
              pedido; la cobertura se contrata y se verifica al despachar.
            </p>
            <label className="block space-y-2">
              <span>Disponibilidad para las nuevas compras</span>
              <select
                value={config.insurance.mode}
                onChange={(event) =>
                  updateInsurance(
                    "mode",
                    event.target.value as ShippingConfig["insurance"]["mode"],
                  )
                }
                className="block w-full rounded-lg border border-border bg-background p-3"
              >
                <option value="disabled">No disponible</option>
                <option value="optional">Opcional</option>
                <option value="required">Obligatorio</option>
              </select>
            </label>
            <p className="text-xs text-muted-foreground">
              Para piezas que requieran Valor Declarado, usá la modalidad
              obligatoria. El envío gratuito bonifica el flete; este cargo se
              muestra por separado.
            </p>
            <div className="grid gap-5 sm:grid-cols-2">
              <label className="block space-y-2">
                <span className="text-sm">Cargo fijo (ARS)</span>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={config.insurance.feeFixed}
                  onChange={(event) =>
                    updateInsurance("feeFixed", Number(event.target.value))
                  }
                />
              </label>
              <label className="block space-y-2">
                <span className="text-sm">
                  Porcentaje sobre el valor de los productos
                </span>
                <Input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  required
                  value={config.insurance.feePercentage}
                  onChange={(event) =>
                    updateInsurance("feePercentage", Number(event.target.value))
                  }
                />
              </label>
              <label className="block space-y-2 sm:col-span-2">
                <span className="text-sm">
                  Valor máximo admitido por el servicio (ARS)
                </span>
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  required={config.insurance.mode !== "disabled"}
                  value={config.insurance.maxDeclaredValue ?? ""}
                  onChange={(event) =>
                    updateInsurance(
                      "maxDeclaredValue",
                      event.target.value === ""
                        ? null
                        : Number(event.target.value),
                    )
                  }
                />
              </label>
            </div>
            <p className="text-xs text-muted-foreground">
              Ejemplo para productos por {formatCurrency(100000)}:{" "}
              {formatCurrency(
                (Math.round(config.insurance.feeFixed * 100) +
                  Math.round(100000 * config.insurance.feePercentage)) /
                  100,
              )}{" "}
              de cargo por Valor Declarado.
            </p>
            <label className="block space-y-2">
              <span className="text-sm">Condiciones que verá el cliente</span>
              <textarea
                value={config.insurance.terms}
                maxLength={2000}
                required={config.insurance.mode !== "disabled"}
                onChange={(event) =>
                  updateInsurance("terms", event.target.value)
                }
                rows={3}
                className="block w-full rounded-lg border border-border bg-background p-3 text-sm"
                placeholder="Servicio, alcance y condiciones confirmadas con Correo."
              />
            </label>
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={config.insurance.providerConfirmed}
                onChange={(event) =>
                  updateInsurance("providerConfirmed", event.target.checked)
                }
                className="mt-1"
              />
              <span>
                Confirmé con Correo que el servicio contratado admite los
                artículos vendidos y su cobertura de Valor Declarado.
              </span>
            </label>
            {config.insurance.mode !== "disabled" &&
              (!config.insurance.providerConfirmed ||
                !config.insurance.terms.trim() ||
                !config.insurance.maxDeclaredValue) && (
                <p role="status" className="text-sm text-muted-foreground">
                  Para habilitar esta opción completá el límite, las condiciones
                  y la confirmación del servicio con Correo.
                </p>
              )}
          </fieldset>
          <Button
            type="submit"
            disabled={
              busy ||
              (config.insurance.mode !== "disabled" &&
                (!config.insurance.providerConfirmed ||
                  !config.insurance.terms.trim() ||
                  !config.insurance.maxDeclaredValue))
            }
          >
            {busy ? "Guardando..." : "Guardar configuración"}
          </Button>
        </form>
      )}
      {config && <MiCorreoCsvProfile />}
    </main>
  );
}
