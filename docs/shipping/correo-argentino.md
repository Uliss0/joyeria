# Envíos de MOKSHA — Correo Argentino

La modalidad API permite [importar automáticamente a MiCorreo después de confirmar el pago](micorreo-api-import.md). Se conserva la [carga masiva CSV](micorreo-carga-masiva.md) como alternativa. La modalidad queda guardada en cada pedido: los pedidos CSV no usan la consulta de seguimiento API ni la entrega automática. La configuración CSV existente se conserva; elegir API en administración para las compras nuevas cuando la cuenta esté preparada.

La base del comercio está migrada. La habilitación de la API y los mails requiere completar la configuración correspondiente y probar cada integración con la cuenta del comercio.

## Qué ofrece Correo

La [API MiCorreo oficial](https://www.correoargentino.com.ar/MiCorreo/public/img/pag/apiMiCorreo.pdf) documenta cotización (`POST /rates`) e importación (`POST /shipping/import`). El cliente implementa ambas y conserva la consulta `GET /shipping/tracking` de la edición de 2025. El PDF público también puede servir la edición de 2022, que no incluye seguimiento: confirmar con Correo la versión habilitada para la cuenta. El GET de seguimiento lleva JSON con `shippingId`; se usa HTTPS de Node porque fetch no admite cuerpo en GET.

La autenticación MiCorreo usa credenciales de integración mediante Basic en `/token` y Bearer para las consultas. Solicitar usuario, contraseña de API e ID de cliente a Correo desde su [formulario de integración](https://www.correoargentino.com.ar/MiCorreo/public/mi-correo). El login del portal no reemplaza esas credenciales. La [API PAQ.AR](https://www.correoargentino.com.ar/MiCorreo/public/img/pag/apiPaqAr-v2.pdf), con `agreement` y `API-Key`, es otro contrato.

La cotización depende de origen, destino, peso total embalado y medidas. No hace falta inventar un precio aproximado cuando se usa la API. La tienda también puede cobrar una tarifa propia, absorber diferencias y ofrecer promociones. Una promoción de envío gratis elimina el cargo al comprador; el comercio sigue pagando a Correo.

**Corrección sobre joyas y alhajas:** la FAQ general menciona restricciones sin Valor Declarado, pero las [condiciones específicas de PAQ.AR](https://www.correoargentino.com.ar/MiCorreo/public//infopaqarpymes) y las [condiciones de integración](https://integracion.correoargentino.com.ar/terms) incluyen joyas/alhajas entre los artículos prohibidos. Agregar Valor Declarado no elimina esa exclusión. Antes de habilitar la opción, el comercio debe confirmar un servicio que admita los artículos vendidos y su cobertura contractual. `/rates` no acredita seguro ni admisibilidad. La función queda deshabilitada por defecto.

## Configuración administrativa

Acceso ADMIN: `/admin/shipping`, disponible desde el menú y Pedidos.

- **Tarifas de la tienda:** mantiene inicialmente estándar $5.000. Express conserva su valor histórico de $12.000 para la modalidad CSV y queda deshabilitado en API, donde sólo se implementa estándar `CP`. Son precios del proyecto, no tarifas verificadas de Correo; revisarlos antes de vender.
- **Cotización de Correo:** requiere variables de servidor, código postal de origen, peso embalado en gramos, dimensiones en centímetros y cantidad máxima de piezas para ese paquete. Se ofrecen sólo servicios reconocidos y devueltos por Correo. El manual verifica `CP` para estándar; no se inventa una tarifa express si no está disponible.
- **Envío estándar gratis:** inicialmente desde $50.000 inclusive para cumplir la promoción que ya se anunciaba. El mínimo es editable; dejar vacío lo desactiva. Se evalúa sobre el subtotal de productos guardado en servidor. Express conserva su cargo. No hay cupones ni descuentos de productos implementados en este flujo; si se agregan, evaluar el umbral sobre el subtotal neto antes del envío.
- El paquete configurado es el **bulto completo**, no el peso de una pieza. Las compras que excedan la capacidad declarada requieren coordinación de otro embalaje. Los campos históricos `Product.weight` y `dimensions` no tienen unidades/catálogo validados y no se usan para inventar medidas.
- Si falla la API, se informa el error y se bloquea la confirmación. Para operar con un importe propio, un administrador debe elegir explícitamente tarifas de la tienda.

## Flujo completo

1. El comprador autenticado ingresa domicilio argentino. El checkout solicita cotización al servidor al cambiar destino o carrito; precios y cantidades se contrastan con base de datos.
2. Selección, resumen y revisión comparten la misma cotización vigente. Cambiar el destino o carrito la invalida; también vence. Se puede reintentar una consulta fallida.
3. Al registrar el pedido, el servidor vuelve a comprobar productos, stock y envío antes de reservar stock. Si el importe difiere del total que vio el comprador, le pide revisar la compra.
4. Se guardan costo de envío y snapshot de fuente, tarifa original, promoción, destino y fecha. Cambiar la configuración no modifica pedidos existentes. Idempotencia y reserva de stock se mantienen.
5. El aviso de pedido recibido se registra con la compra. El comercio coordina el pago y lo confirma desde administración. Para pedidos API elegibles, esa confirmación deja también la importación pendiente. La tarea periódica realiza la llamada a Correo después.
6. La tarea periódica importa los pedidos API pendientes cuando están habilitadas las credenciales y la importación. Administración permite revisar datos y enviar un pedido explícitamente. Importar no paga el envío ni genera un rótulo: el comercio completa esos pasos en MiCorreo. La respuesta documentada no trae tracking. Los pedidos CSV siguen su preparación y carga por archivo. Ver [estados, errores y conciliación](micorreo-api-import.md).
7. El administrador carga un seguimiento y marca Enviado. Es obligatorio contar con un código válido; se conserva la primera fecha de despacho. El mail incluye productos, importe cobrado de envío, domicilio, código y acceso al pedido.
8. En pedidos API, cliente y administrador ven movimientos con consulta inicial y actualización mientras la pestaña está visible, siempre que Correo habilite ese endpoint para la cuenta. La API está protegida por propietario/ADMIN y usa caché de 15 minutos. Si Correo falla, conserva los datos anteriores. El proceso periódico consulta envíos API despachados y genera un aviso por el último movimiento nuevo, sin reenviar toda la historia ni repetir eventos. Los pedidos CSV muestran código y enlace oficial.
9. En pedidos API, una novedad inequívoca `ENTREGADO` o `ENTREGADO AL DESTINATARIO` puede pasar un pedido Enviado a Entregado. Se excluyen devoluciones, entregas al remitente y llegadas a sucursal. Si el pedido solicitó cobertura, debe estar confirmada para ese seguimiento. El cambio y el aviso se guardan juntos. Se admite la actualización manual y se conserva la primera fecha de entrega.

## Valor Declarado

En `/admin/shipping` se configura deshabilitado, opcional u obligatorio, con cargo fijo más porcentaje, límite del contrato y condiciones. Su habilitación exige confirmar la admisibilidad del contenido y la cobertura con el proveedor. No se inventó una prima de Correo: los importes deben acordarse con el servicio. Usar modalidad obligatoria cuando corresponda; opcional sólo para artículos admitidos sin cobertura.

Checkout muestra el cargo y el valor real del contenido antes de confirmar. El servidor calcula el importe y aplica la obligatoriedad. El envío gratis bonifica sólo el flete. Si se supera el límite, no se reduce artificialmente la declaración; se debe coordinar otro servicio o quitar la opción si es opcional y admisible. El pedido conserva tarifa y condiciones en `shippingSnapshot.insurance`; `shipping` incluye flete más ese cargo.

Seleccionar o pagar la opción en la tienda registra una solicitud pendiente, no contrata una póliza. En Pedidos se registra el comprobante de contratación real y el tracking. El backend bloquea despacho/entrega de un pedido que solicitó cobertura hasta esa confirmación. Cambiar el tracking invalida la contratación del código anterior. Cuenta y mails distinguen solicitud pendiente de contratación registrada.

## Mails y reintentos

Proveedores preparados: [Resend](https://resend.com/docs/api-reference/emails/send-email) y [Brevo transaccional](https://developers.brevo.com/reference/send-transac-email), vía HTTPS. Configurar `ORDER_EMAIL_PROVIDER=resend` o `brevo`, su clave (`RESEND_API_KEY` o `BREVO_API_KEY`), `ORDER_EMAIL_ENABLED=true`, `ORDER_EMAIL_FROM` con dominio verificado y `PUBLIC_BASE_URL` HTTPS (o `NEXTAUTH_URL`). Se usa un solo proveedor por aviso, con remitente y contenido congelados al primer intento. Brevo puede complementar Resend para campañas; esta implementación no importa contactos ni activa marketing. No se enviaron mails reales.

Los mensajes se guardan en `order_notifications` con destinatario del checkout (fallback a la cuenta en pedidos antiguos), contenido inmutable y clave única por evento. La entrega ocurre después del commit; un fallo del proveedor no deshace la compra o el pago. El proceso periódico reintenta pendientes y fallos temporales por lotes, con espera progresiva y máximo de intentos. Admin muestra estado e incluye reintento. Deshabilitar mails deja avisos pendientes, sin simular entregas exitosas.

Las claves idempotentes evitan duplicados dentro de su ventana: se usa un margen conservador de 23 horas para Resend y 14 minutos para Brevo. Una entrega incierta antigua pasa a revisión manual. “Aceptado por el proveedor” no demuestra recepción en la bandeja del destinatario.

## Programación periódica

`POST /api/cron/shipping` (también GET) exige `Authorization: Bearer <CRON_SECRET>`, secreto aleatorio de al menos 32 caracteres y `SHIPPING_AUTOMATION_ENABLED=true`. No exponer esa clave en frontend. El proceso atiende importaciones pendientes, seguimiento y reintentos de mails con lotes y tiempo limitados. La importación requiere además `CORREO_ARGENTINO_IMPORT_ENABLED=true`. Tracking tiene caché de 15 minutos; ejecutar la tarea cada **5 minutos** permite atender también pedidos y mails pendientes.

Se agregó `.github/workflows/shipping-sync.yml` con ejecución cada 5 minutos y manual. En GitHub cargar los secrets `SHIPPING_SYNC_URL` (URL HTTPS completa del endpoint) y `SHIPPING_CRON_SECRET` (mismo valor privado de `CRON_SECRET`). El workflow debe estar en la rama predeterminada. En otro hosting puede programarse el mismo POST cada 5 minutos; evitar dos programadores duplicados. El archivo no configura secretos ni activa un hosting: no se programó nada externo durante este trabajo. El botón ADMIN de `/admin/shipping` permite una ejecución explícita con importación, tracking o mails configurados, aunque el proceso periódico esté deshabilitado.

## Instalación y verificación con el comercio

1. En instalaciones nuevas, aplicar las migraciones del proyecto con `npx prisma migrate deploy` y generar el cliente con `npx prisma generate`. Para una base existente, comprobar las migraciones aplicadas antes de actualizarla.
2. Completar las variables de `.env.example` en el entorno privado. No subir credenciales al repositorio. Next no carga `env.env` automáticamente; usar `.env.local` o variables del hosting. Para Prisma CLI en PowerShell, `DOTENV_CONFIG_PATH=.env.local` si corresponde.
3. Revisar tarifas/umbral, origen y paquete en administración. Probar primero en ambiente `test` de MiCorreo con las credenciales habilitadas por Correo.
4. Verificar destinos de distintas zonas, carrito por debajo/en/por encima del umbral, capacidad de paquete y caída de API. Comparar cotización con MiCorreo y confirmar el tratamiento de Valor Declarado.
5. Seguir la [activación y prueba de importación API](micorreo-api-import.md), completar una compra autorizada de prueba, confirmar el pago, revisar la importación en MiCorreo y registrar el seguimiento real. Revisar admin, cuenta y mail. Las pruebas automatizadas usan mocks: no homologan credenciales, contrato comercial, tarifas ni entrega real.

## Hallazgos corregidos

Antes había dos precios en código sin cotización, una promesa de envío gratis que no se aplicaba, tracking sólo como texto, domicilios incompletos en admin y ningún envío de mails. También se permitía despachar sin seguimiento y sobrescribir las fechas al guardar nuevamente. La página pública de envíos ahora describe el alcance nacional real.

## Verificación local

- La suite de envíos, pedidos, pagos, seguro, proveedores de mail y seguimiento pasa con servicios simulados. La suite general excluye `src/app/api/instagram/feed/route.integration.test.ts`, cuyos tres fallos previos requieren aislar su base de datos.
- `tsc --noEmit` aprobado. Prisma generado y esquema validado usando una URL ficticia sólo para validar su estructura, sin conectarse a ninguna base.
- Next compiló y pasó TypeScript; el build se detuvo al generar `/producto/[slug]` porque falta `DATABASE_URL` para leer el catálogo.
- ESLint no pudo arrancar por la configuración heredada del repositorio (`Converting circular structure to JSON` en `@eslint/eslintrc`). No se modificó esa configuración como parte de envíos.
- Las pruebas de MiCorreo y Resend están simuladas; quedan pendientes las verificaciones con cuentas y paquetes reales descriptas arriba.
