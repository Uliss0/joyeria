# Clover / Fiserv en Argentina

**Referencia histórica.** El comercio descartó esta integración. Los detalles siguientes describen el prototipo anterior y se conservan como referencia. Para operar la tienda usá los métodos de pago coordinados vigentes.

Esta integración prepara el cobro web mediante **Fiserv IPG Connect Hosted Payment Page (HPP)**. La opción se identifica como Clover / Fiserv en la tienda, pero requiere el alta de comercio electrónico de Fiserv. Tener una terminal Clover no acredita esa habilitación: Clover limita su Ecommerce API a Norteamérica; para Argentina, Fiserv ofrece Gateway Posnet. [Regiones de Clover](https://docs.clover.com/dev/docs/region-specific-features), [e-commerce de Fiserv Argentina](https://merchants.fiserv.com/es-ar/pago-para-ecommerce/).

El código queda deshabilitado por defecto. No hay homologación ni cobros reales comprobados sin credenciales del comercio.

## Alcance de esta etapa

- Crear el pedido con precios calculados en servidor y reservar existencias.
- Validar las opciones del producto y reservar también los stocks por variante. Si una variante tiene un precio distinto del mostrado por el catálogo actual, bloquear el cobro hasta actualizar esa publicación.
- Preparar un formulario HPP firmado en servidor y redirigir al comprador al sitio de Fiserv para ingresar los datos de pago.
- Guardar una referencia y una clave de idempotencia únicas por intento; mantener un solo intento `CloverPayment` por pedido. Un `requestHash` impide reutilizar la clave con otro carrito o envío.
- Procesar notificaciones verificadas, sin considerar el retorno del navegador como confirmación de cobro.
- Mantener la selección de cuotas y tarjetas en el checkout alojado, según la configuración del comercio.

La pasarela ofrece sus medios de pago habilitados cuando no se fija `paymentMethod`. Las opciones concretas deben comprobarse con la cuenta de homologación. [Campos HPP](https://docs.fiserv.dev/public/docs/mandatory-fields).

El panel muestra el estado del pago, impide preparar o enviar pedidos Clover sin aprobación y excluye los pendientes o en revisión de ventas y comisiones. Cancelar desde el panel es una acción operativa: no modifica el stock ni anula o devuelve dinero en Fiserv. No se permite registrar un reembolso Clover desde este panel hasta implementar su conciliación.

## Cuotas y QR

**Tres cuotas sin interés:** el comercio informó una promoción de tres cuotas sin interés durante tres meses e indicó que noviembre de 2026 es el primer mes. Quedan pendientes el día exacto de inicio, el vencimiento y la confirmación de su aplicación al canal web/IPG, tarjetas y costos. Se registra como condición por confirmar; no se anuncia ni se fuerza un plan de cuotas en el código.

Como referencia, Clover App publica un beneficio de dos y tres cuotas sin costo financiero durante **90 días corridos desde el alta**, con arancel de cuotas, en su propuesta para monotributistas. No demuestra que ese beneficio esté habilitado para la cuenta IPG del comercio, ni equivale necesariamente a tres meses calendario. [Clover App y condiciones](https://ar.clover.com/clover-app/). Fiserv documenta cuotas digitales sujetas al canal y a la cuenta; deben comprobarse en homologación. [Link de Pago](https://www.fiserv.com.ar/link-de-pagos/), [campos de financiación HPP](https://docs.fiserv.dev/public/docs/mandatory-fields).

**QR en la web:** el reglamento que Fiserv enlaza actualmente desde su página de documentación contempla **QR Factura** con exposición en sitios web e integración por API, para obligaciones de pago específicas. El artículo 39 incluye transferencias y tarjetas. [Reglamento del 13/04/2026, artículo 39](https://www.fiserv.com.ar/content/dam/firstdata/ar/es/pdf/Reglamento_de_Comerciantes_13-04-26.pdf). Los términos específicos describen QR interoperable para billeteras homologadas y requieren adhesión e integración del comercio. [Términos QR Factura enlazados por Fiserv](https://www.fiserv.com.ar/content/dam/firstdata/ar/es/img/home/Reglamento-QR-Factura-2024.pdf).

Las credenciales de IPG **no habilitan automáticamente QR Factura**. El QR de una terminal Clover tampoco se incorpora automáticamente a este checkout. Se necesita solicitar el alta específica, contrato técnico de API y autenticación, generación del QR por pedido, vencimiento, verificación del pago y entorno de pruebas. La página general de pagos QR describe actualmente terminales; no acredita una API web disponible para esta cuenta. No se encontró documentación pública suficiente para implementar y verificar ese flujo, por lo que esta etapa todavía no muestra ni procesa pagos QR.

Naranja X y la API de Correo Argentino quedan para las siguientes etapas.

## Requisitos de activación

Solicitar al equipo de Fiserv:

1. Alta de Gateway Posnet / IPG para comercio electrónico argentino y moneda ARS.
2. `storename` y secreto compartido de homologación, separados de producción.
3. URL HPP de producción correspondiente al comercio. La documentación publica `https://test.ipg-online.com/connect/gateway/processing` para pruebas y exige obtener la URL productiva del soporte; no deducirla de la dirección del portal de administración. [Inicio de IPG Connect](https://docs.fiserv.dev/public/docs/getting_started-connect).
4. Notificaciones servidor a servidor y configuración de las URLs HTTPS públicas de la aplicación. La recepción no puede depender de cookies ni de una sesión del comprador. [Notificaciones S2S](https://docs.fiserv.dev/public/docs/s2s-notifications).
5. Activación de `extendedResponseHashSupported` y comprobación de que las notificaciones incluyen `extended_response_hash`, además de `notification_hash`. Es requisito de esta implementación para autenticar también la referencia del pedido y el identificador de transacción. [Firmas de respuesta](https://docs.fiserv.dev/public/docs/response-fields).
6. Planes de cuotas, marcas, 3DS y demás condiciones autorizadas para la cuenta.

No compartir secretos por chat, incorporarlos al repositorio ni exponerlos mediante variables `NEXT_PUBLIC_*`. Cargarlos en el gestor de secretos o configuración privada del servidor.

Un **Merchant ID y Access Token de la API Clover no sustituyen** el Store ID y secreto compartido de IPG Connect. Aunque el comercio ya tenga esas credenciales de Clover, hace falta el alta y las credenciales específicas de IPG.

## Configuración

| Variable | Uso |
| --- | --- |
| `CLOVER_ENABLED` | `false` por defecto. Cambiar a `true` únicamente en el entorno que se va a probar o activar, con la configuración completa. |
| `CLOVER_IPG_STORE_ID` | Store ID / `storename` entregado por Fiserv. |
| `CLOVER_IPG_SHARED_SECRET` | Secreto compartido privado del servidor para ese Store ID y entorno. |
| `CLOVER_IPG_CHECKOUT_URL` | URL HTTPS de IPG explícita. En homologación: `https://test.ipg-online.com/connect/gateway/processing`. En producción: la informada por soporte. |
| `CLOVER_PUBLIC_BASE_URL` | Origen HTTPS público de la tienda, sin rutas, consultas ni fragmentos; por ejemplo `https://tienda.example.com`. |
| `CLOVER_IPG_EXTENDED_RESPONSE_HASH` | Establecer `true` solo después de que soporte habilite la firma extendida y se compruebe su recepción. Declararla no habilita el servicio en Fiserv. |

### Archivo local y carga de variables

Para desarrollar en este repositorio, usar **`.env.local` en la raíz**, al lado de `package.json`. Está excluido de Git. Copiar `.env.example` solo si aún no existe una configuración privada; en caso contrario, agregar las claves que falten y conservar las demás. `DATABASE_URL`, `NEXTAUTH_URL` y `NEXTAUTH_SECRET` también deben estar configuradas para la aplicación. No reemplazar las credenciales existentes por los valores vacíos de la plantilla.

El archivo `env.env` presente en el repositorio **no se carga automáticamente**. Next.js carga las variables del proceso y sus archivos convencionales: `.env.<modo>.local`, `.env.local`, `.env.<modo>` y `.env`, en ese orden de prioridad; omite `.env.local` en modo test. Tras modificar la configuración, reiniciar el servidor de Next.js.

La configuración actual de Prisma importa `dotenv/config`: por defecto busca **`.env`**, no `.env.local`. Para que los comandos de Prisma utilicen el mismo archivo privado, ejecutar desde la raíz con `DOTENV_CONFIG_PATH` definido en la terminal. No alcanza con escribir esa variable dentro de `.env.local`, porque el cargador necesita conocer la ruta antes de abrirlo.

En el hosting, cargar las variables privadas en la configuración del servidor. Mantener Store ID, secreto y URL del mismo entorno; evitar mezclar homologación y producción. No duplicar secretos en distintos archivos con valores contradictorios.

Antes de activar en un entorno respaldado y con `DATABASE_URL` configurada, aplicar la migración y generar el cliente:

```powershell
$env:DOTENV_CONFIG_PATH = ".env.local"
npx prisma migrate deploy
npx prisma generate
```

Verificar primero en la base de pruebas. Estos comandos no sustituyen la configuración del proveedor ni las pruebas de pago.

Se entregan las migraciones `20261103120000_clover_payments` y `20261103130000_checkout_integrity`. No se aplicaron automáticamente a una base de datos del comercio. La segunda incorpora la idempotencia para todos los medios de pago, contacto y método de envío del pedido, y la separación entre dirección histórica y libreta.

## Rutas de la aplicación

| Ruta | Función |
| --- | --- |
| `GET /api/payments/methods` | Informa disponibilidad de los medios de pago. |
| `POST /api/orders` | Inicia el pedido con `paymentData.paymentMethod: "CLOVER"` e `idempotencyKey` UUID; devuelve los datos para continuar en HPP. |
| `POST /api/payments/clover/notification` | Recibe y verifica la notificación servidor a servidor de IPG. |
| `GET` o `POST /api/payments/clover/return?reference=<reference>` | Devuelve al comprador con una redirección 303 a la pantalla del pedido; no modifica el pago. |
| `GET /api/orders/[orderId]` | Permite al dueño del pedido consultar `paymentStatus`. |

La URL de notificación que se configura en homologación es `${CLOVER_PUBLIC_BASE_URL}/api/payments/clover/notification`. Las URLs de éxito y fallo apuntan al retorno de la aplicación con la referencia del intento; la aplicación las firma al crear el formulario.

## Confirmación y estados

Fiserv firma el formulario con `hashExtended`: valores no vacíos de los campos admitidos, ordenados por nombre ASCII y unidos por `|`, con HMAC SHA256 y salida Base64. El secreto permanece en el servidor. [Firma HPP](https://docs.fiserv.dev/public/docs/payments-generate-a-hash).

La notificación estándar usa `notification_hash`; su conjunto firmado contiene importe, moneda, fecha de transacción, comercio y código de aprobación. No incluye todos los identificadores. Por eso se exige también `extended_response_hash`, que protege los parámetros de respuesta, además de validar la referencia y el importe contra el intento persistido. El navegador puede abandonar, repetir o manipular un retorno: llegar a una página de éxito no acredita un pago. [Respuesta IPG](https://docs.fiserv.dev/public/docs/response-fields), [notificaciones S2S](https://docs.fiserv.dev/public/docs/s2s-notifications).

| Estado `CloverPayment` | Tratamiento |
| --- | --- |
| `PENDING` | Esperar confirmación verificable; conservar la reserva. |
| `APPROVED` | Confirmación aprobada verificada; los avisos repetidos no deben duplicar efectos. |
| `DECLINED` / `FAILED` | Rechazo o fallo verificado antes de una aprobación; liberar la reserva una sola vez. |
| `REVIEW` | Conciliar manualmente con Fiserv. Incluye una aprobación tardía después de liberar existencias. |

Un aviso antiguo no debe degradar una aprobación. No existe vencimiento automático del intento ni liberación automática por abandono del navegador: el pago podría completarse más tarde. Revisar los pendientes con el portal y soporte antes de tomar decisiones sobre la reserva.

## Pruebas de homologación

Utilizar un despliegue de pruebas con base separada y callbacks HTTPS públicos accesibles por Fiserv. Configurar las URLs que construye la aplicación tanto en la cuenta IPG como en el entorno de prueba, según lo que soporte permita. No realizar pruebas sobre pedidos o tarjetas reales.

1. Con `CLOVER_ENABLED=false`, comprobar que Clover no se puede usar para iniciar un cobro.
2. Aplicar la migración, cargar credenciales de homologación y habilitar la firma extendida en Fiserv. Comprobar que la configuración incompleta impide iniciar el flujo.
3. Crear un pedido y abrir HPP. Verificar importe, moneda ARS, referencia y opciones de la cuenta. Los datos de tarjeta se ingresan en Fiserv.
4. Completar una aprobación con los medios de prueba proporcionados por soporte. Comprobar recepción de ambas firmas, cambio a `APPROVED`, pedido confirmado y ausencia de efectos duplicados.
5. Repetir la notificación y la solicitud con la misma clave de idempotencia; verificar que se conserva el mismo pedido/intento y la reserva no se duplica.
6. Alterar firma, referencia, identificador o importe de una notificación de prueba. Confirmar que se rechaza y que pedido y existencias no cambian. Una notificación sin firma extendida tampoco debe acreditar el pago.
7. Probar rechazo, fallo y estado pendiente. Verificar que la reserva se libera solo ante un rechazo o fallo firmado y que un retorno del navegador no cambia el estado financiero.
8. Cerrar el navegador antes del retorno y verificar que una notificación válida todavía se procesa.
9. Probar avisos fuera de orden: una aprobación no debe degradarse; una aprobación posterior a una liberación debe pasar a `REVIEW` para resolución manual.
10. Validar las cuotas ofrecidas y su costo con soporte. No publicar “3 cuotas sin interés” hasta comprobar el plan autorizado.

Las pruebas locales automatizadas comprueban el comportamiento del código. La aprobación de esta lista requiere además pruebas extremo a extremo contra IPG de homologación y conciliación con el portal.

## Operación y límites

- Para un pendiente, contrastar referencia, importe y transacción con el portal de Fiserv; no confirmar solo por una captura de pantalla del comprador.
- Para `REVIEW`, verificar si hubo cobro efectivo y disponibilidad antes de confirmar la entrega o gestionar una devolución con Fiserv. Registrar la resolución operativa.
- El cambio administrativo de un pedido a cancelado o reembolsado **no ejecuta** una anulación ni una devolución en Fiserv. Esta etapa no incorpora `void`, reembolsos automáticos, contracargos ni conciliación periódica por API.
- Deshabilitar nuevos cobros con `CLOVER_ENABLED=false` no anula transacciones iniciadas ni devuelve dinero. Las rutas de notificación y retorno permiten procesar operaciones existentes con el inicio de cobros deshabilitado; conservar las demás variables válidas, incluida la firma extendida, para recibirlas y conciliar pendientes.
- Esta entrega no despliega ni activa producción. La integración queda pendiente de credenciales, habilitación de firmas y homologación con la cuenta argentina.

## Verificación local del 3 de noviembre de 2026

- 203 pruebas nuevas de pagos aprobadas: firmas, creación, reintentos, reservas, notificaciones, administración y filtros de finanzas.
- Esquema Prisma validado y SQL de la migración cotejado con el diff generado por Prisma. La migración no se ejecutó en la base del comercio.
- Compilación de producción completada, incluyendo generación de páginas con lectura de los productos configurados.
- Los siete tests unitarios existentes de Instagram pasan. Tres tests de integración previos de Instagram fallan porque simulan una capa de caché que la ruta actual ya no utiliza; no se modificó esa funcionalidad.

Estas verificaciones no equivalen a un cobro probado contra la cuenta IPG del comercio.

## Revisión del recorrido de compra

Se corrigieron diferencias entre los importes de envío mostrados en el carrito y los cobrados por el servidor. El resumen y la revisión usan ahora las mismas tarifas y respetan la selección estándar o express; no se aplica el umbral de envío gratis que el backend nunca había implementado. Estas tarifas son las actuales de la tienda y no constituyen una cotización de Correo Argentino.

El checkout solicita sesión al entrar y mantiene el destino al alternar registro/inicio de sesión. Se retiró el acceso de prueba del login. El borrador de envío y pago sólo se restaura para el mismo usuario; el carrito no se borra ante errores o rechazos. “Editar carrito” abre el modal disponible en la tienda.

Todos los métodos usan una clave de idempotencia persistida para reintentos. El servidor valida el total esperado antes de reservar existencias, valida las variantes, guarda el contacto y el método de envío, y conserva una dirección del pedido independiente de la libreta editable. Los pagos manuales siguen pendientes de coordinación: no se convierten en cobros automáticos por esta revisión.

La prueba automatizada de interfaz recorre envío → pago → revisión → error temporal → reintento → pedido registrado, además de restauración del borrador y retornos de autenticación. Los ensayos de Fiserv permanecen pendientes de las credenciales IPG y de homologación. Las reservas abandonadas requieren conciliación operativa; no se liberan por un vencimiento financiero supuesto.

Resultado de esta revisión: 298 pruebas seleccionadas aprobadas, TypeScript correcto y compilación de producción completada. La selección excluye la integración de Instagram, que conserva sus tres fallos previos. No se crearon pedidos ni cobros reales, no se aplicaron migraciones y no se habilitó la pasarela.
