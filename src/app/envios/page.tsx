import Link from "next/link";

export const metadata = {
  title: "Envíos - MOKSHA",
  description:
    "Costos, promociones y seguimiento de los envíos de MOKSHA en Argentina.",
};

export default function EnviosPage() {
  return (
    <main className="container mx-auto max-w-3xl px-4 py-12 text-foreground">
      <h1 className="mb-6 text-3xl font-serif">Envíos</h1>
      <p className="text-muted-foreground">
        Realizamos envíos a domicilio en Argentina. Ingresá tu dirección y
        código postal al comprar para consultar las opciones disponibles para tu
        pedido.
      </p>

      <h2 className="mt-8 mb-2 text-xl font-semibold">Costos y promociones</h2>
      <p className="text-muted-foreground">
        El checkout muestra el costo de envío antes de confirmar la compra.
        Según la configuración vigente, puede ser una tarifa de la tienda o una
        cotización de Correo Argentino para el destino y el paquete. Si tu
        compra cumple una promoción de envío gratuito, verás el beneficio
        aplicado en el resumen del pedido.
      </p>

      <h2 className="mt-8 mb-2 text-xl font-semibold">Preparación y plazos</h2>
      <p className="text-muted-foreground">
        Preparamos el pedido una vez confirmado el pago. Los plazos de entrega
        que se informan son estimados desde el despacho y pueden variar según el
        destino y la operación del transportista.
      </p>

      <h2 className="mt-8 mb-2 text-xl font-semibold">Valor Declarado</h2>
      <p className="text-muted-foreground">
        Cuando esté disponible para tu pedido, podrás agregar Valor Declarado
        durante la compra y consultar su cargo y condiciones antes de confirmar.
        En las compras que lo requieran se incluirá de forma obligatoria. El
        cargo se muestra separado del flete, incluso si el envío tiene una
        promoción gratuita. La cobertura se contrata con Correo al despachar;
        podrás consultar su confirmación en el pedido.
      </p>

      <h2 className="mt-8 mb-2 text-xl font-semibold">Seguimiento</h2>
      <p className="text-muted-foreground">
        Cuando se registre el despacho, podrás consultar el número de
        seguimiento y el enlace de Correo Argentino en{" "}
        <Link href="/cuenta/pedidos" className="underline underline-offset-4">
          tus pedidos
        </Link>
        . Con ese código podés consultar los movimientos del paquete en el
        sitio oficial de Correo Argentino. En la tienda verás el estado del
        pedido registrado por nuestro equipo.
      </p>

      <h2 className="mt-8 mb-2 text-xl font-semibold">Datos de entrega</h2>
      <p className="text-muted-foreground">
        Revisá la dirección, el código postal, el teléfono y el email antes de
        confirmar. Si necesitás corregirlos después, contactanos con tu número
        de pedido para que podamos revisar el despacho.
      </p>
      <p className="mt-8 text-sm text-muted-foreground">
        Actualizado: noviembre de 2026
      </p>
    </main>
  );
}
