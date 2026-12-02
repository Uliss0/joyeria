# MiCorreo: preparación y carga masiva por CSV

Alternativa conservada junto con la [importación automática por API MiCorreo](micorreo-api-import.md). Correo confirma la [carga masiva por CSV](https://www.correoargentino.com.ar/MiCorreo/public/faqs) desde Nuevo Envío → Masivo; el nombre del menú puede variar según la versión del portal.

## Primera configuración

1. Para una instalación nueva, aplicar migraciones hasta `20261104130000_micorreo_api_import` y generar Prisma. La base del comercio ya está actualizada.
2. En Administración → Envíos y promociones, elegir **MiCorreo: archivo CSV y carga en el portal**. Se puede cobrar una tarifa de la tienda y ofrecer envío gratuito sin ninguna credencial API. Las instalaciones nuevas proponen API, pero una configuración CSV guardada conserva su elección.
3. Completar peso y medidas reales del paquete y su capacidad. Son valores iniciales; cada envío se revisa antes de exportar. El total cobrado al comprador no se modifica cuando se prepara el paquete o se paga el envío en MiCorreo.
4. Desde la cuenta del comercio en MiCorreo, descargar la plantilla de **paquetería** vigente. No usar una plantilla de Carta Documento/SIE ni asumir que el formato de un plugin es el del portal.
5. En Configuración de envíos, cargar ese CSV. Sólo se lee su cabecera localmente: no se envían muestras ni datos personales del archivo al servidor. Asociar cada columna con el dato correcto del pedido, o con un valor fijo/vacío cuando la plantilla lo permita. Se conservan el orden y los encabezados.
6. Verificar separador, encabezados, UTF-8/BOM, unidad de peso, decimales y representación de provincia. “Letra provincial del CPA” no es una garantía de que la plantilla admita esa letra. Los códigos de servicios deben copiarse de las instrucciones del portal. La fuente “Provincia según formato del perfil” usa nombre o letra según la opción elegida. No se inventan códigos ni documentos.
7. Confirmar el formato y guardar. Probar primero con un envío en el portal antes de pagar un lote grande.

No se encontró una plantilla pública oficial de paquetería que permita fijar universalmente sus columnas. Por eso **la exportación permanece bloqueada hasta cargar y verificar la plantilla real de la cuenta**. El perfil sólo comprueba estructura, asociaciones mínimas y seguridad; no reemplaza la validación que haga MiCorreo. La salida implementada es CSV UTF-8, no XLSX. Si la plantilla de la cuenta exige otra codificación/unidad/código no representable, adaptar el perfil antes de operar, sin inventar equivalencias.

## Trabajo por lote

1. En Administración → Pedidos, seleccionar hasta 100 pedidos confirmados o en preparación. La exportación admite pedidos de la modalidad CSV que todavía no tengan seguimiento.
2. Revisar la vista previa. Completar calle y altura separadas: no se deducen automáticamente de un domicilio libre como “25 de Mayo 123”. Verificar piso/departamento, localidad, provincia, CP, nombre, teléfono, email y paquete. DNI/CUIL se ingresa sólo si la plantilla lo exige y se dispone del dato real.
3. Guardar las correcciones. Se conservan en `shippingPreparation`, separadas de la dirección original del pedido. Las vistas y los avisos de despacho utilizan el destino preparado. El valor del contenido se toma de los productos y no puede reducirse para el archivo.
4. Generar el CSV y descargarlo. Se conserva un lote con archivo y perfil inmutables; volver a descargar ese lote entrega los mismos bytes aunque cambie después el pedido o la configuración. El historial resumido no incluye domicilios, documentos o teléfonos.
5. Subirlo en MiCorreo → Masivo. Revisar allí errores, cantidades, tarifas y contenido. Cargar el archivo en la tienda **no** significa que Correo lo haya importado o aceptado.
6. Pagar los envíos en MiCorreo, descargar los rótulos y preparar los paquetes.
7. Registrar en el pedido el código real. Si se solicitó Valor Declarado, registrar también su contratación real y comprobante para ese código.
8. Al entregar efectivamente el paquete al operador, marcar **Enviado**. Recién entonces se registra el mail de despacho al comprador. Registrar Entregado cuando corresponda.

Exportar sólo registra modalidad, lote y fecha: no cambia el estado comercial, no reserva o libera stock, no cobra, no crea un envío remoto y no envía mails. Las versiones de cada pedido evitan que dos operadores exporten simultáneamente el mismo estado. Si se necesita exportar nuevamente, primero revisar MiCorreo y confirmar la reexportación para evitar duplicados; preferir descargar el lote existente cuando se necesita el mismo archivo.

## Seguimiento, mails y convivencia con API

Los envíos CSV muestran código y enlace al seguimiento oficial. No se afirma que el endpoint API de órdenes importadas pueda consultar un envío cargado por archivo: para esta modalidad no se lo llama ni se marca la entrega automáticamente. Los estados se administran desde Pedidos. La carga masiva no requiere credenciales API.

Resend o Brevo siguen enviando los avisos del pedido según la configuración existente. La tarea periódica puede reintentar mails pendientes aunque no haya credenciales de Correo. Cada pedido conserva `shippingWorkflow`: sólo los que indiquen explícitamente `api` usan la importación y el seguimiento API; los pedidos CSV y los antiguos sin modalidad se tratan como manuales.

Desde el panel API de Pedidos se puede pasar un pedido elegible a CSV antes de que se haya importado, exportado o tenga tracking. Esto cancela su cola API pendiente. Si la respuesta de Correo fue incierta o la importación está en curso, primero hay que revisar el portal y conciliar el resultado; no se habilita CSV como reintento automático. Un pedido ya importado no se exporta también por archivo. El cambio de modalidad conserva los datos preparados y no modifica lo cobrado.

## Valor Declarado y contenido admitido

El archivo puede incluir el valor real del contenido, pero ese campo por sí solo no compra seguro ni elimina exclusiones. Las condiciones de PAQ.AR incluyen restricciones sobre joyas/alhajas; confirmar con Correo un servicio que admita el contenido y su cobertura antes de habilitar la opción. Se mantiene el bloqueo de despacho cuando un pedido solicitó cobertura y aún no se registró su contratación. Cambiar el tracking invalida la confirmación del código anterior.

## Privacidad y pruebas

CSV, configuración e historial sólo son accesibles a ADMIN y se descargan sin caché. El archivo incluye datos de compradores necesarios para el despacho: guardarlo en un lugar privado y cargarlo únicamente en la cuenta oficial del comercio. No se han exportado compradores reales ni subido archivos a Correo en las pruebas.

Las pruebas verifican formato, acentos, comillas, separadores, fórmulas potenciales, límites, permisos, datos faltantes, pagos, concurrencia, reexportación, descarga inmutable y separación entre exportación/despacho/mails. La aceptación del CSV sigue pendiente de probar con la plantilla y la cuenta reales.
