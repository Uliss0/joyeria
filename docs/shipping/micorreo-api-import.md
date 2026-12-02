# MiCorreo: importación automática de pedidos

La base del comercio tiene las migraciones hasta `20261104130000_micorreo_api_import`. Quedan por configurar las credenciales y probar la importación con Correo. El CSV sigue disponible como modalidad alternativa. [Guía de carga masiva](micorreo-carga-masiva.md).

## Contrato y alcance

La [documentación oficial de MiCorreo](https://www.correoargentino.com.ar/MiCorreo/public/img/pag/apiMiCorreo.pdf) incluye `POST /shipping/import`. Requiere cliente, referencia externa, destinatario y datos del paquete; autentica mediante token obtenido con credenciales de integración. El ejemplo de éxito devuelve únicamente `createdAt`, sin número de seguimiento. También documenta el error de orden ya importada. Las credenciales se solicitan a Correo para cada ambiente; no son las del portal ni las de PAQ.AR.

La tienda importa envíos **a domicilio**, estándar `CP` (Paq.ar Clásico). No se habilita express en esta modalidad hasta homologar su contrato. Importar carga los datos en MiCorreo; el comercio paga el envío, obtiene el rótulo y verifica el código real en el portal. La importación no solicita retiros, no confirma Valor Declarado y no marca el pedido Enviado.

El request utiliza remitente con campos nulos, como el ejemplo oficial. Hay que completar y comprobar el remitente real de la cuenta de MiCorreo con Correo antes de activar; el código postal de origen de cotización no constituye un domicilio remitente completo. No se inventa un origen a partir de ese código.

## Flujo implementado

1. Elegir API en `/admin/shipping`. Sin configuración guardada es la opción inicial; las configuraciones CSV existentes mantienen su modalidad. Cada pedido conserva la modalidad elegida al comprar.
2. Checkout solicita calle y altura separadas, piso y departamento opcionales, localidad, provincia, CP, teléfono y email. El servidor guarda esos datos y el valor real del contenido. La cotización puede ser de Correo o una tarifa de la tienda; ese precio cobrado no se reemplaza al importar.
3. Después de coordinar el pago con el comprador, el comercio confirma el pedido desde administración. Esa confirmación registra una fila pendiente en `shipping_imports`. La llamada a Correo ocurre después, al procesar la cola.
4. La tarea periódica procesa un lote pequeño de pendientes. Guarda una copia del payload, cuenta, ambiente e identificador estable (`extOrderId` = ID del pedido) antes del único intento remoto. Pedidos permite también revisar datos y ejecutar el envío explícitamente como ADMIN.
5. Al aceptar MiCorreo se registra **Importado**. El estado comercial, stock y mail de despacho no cambian. La respuesta no se interpreta como un tracking ni se usa la referencia interna como código postal de seguimiento.
6. El comercio completa pago y rótulo en MiCorreo, registra el tracking real y la contratación de cobertura si se solicitó. Al entregar el paquete al operador, marca Enviado: entonces se registra el aviso de despacho para Resend o Brevo.
7. El seguimiento API y la actualización periódica se conservan para pedidos API con código registrado, sujetos a la versión de API habilitada por Correo. Los pedidos CSV muestran el enlace oficial y se administran manualmente. Ver [seguimiento, mails y entrega](correo-argentino.md).

Pedidos antiguos no se importan masivamente al desplegar. Un pedido API confirmado puede encolarse desde su panel; uno sin modalidad se conserva manual. No cambiar referencias para forzar que Correo acepte otra importación.

## Datos y errores

Configurar el peso y las medidas del **paquete completo**, además de su cantidad máxima de piezas, en `/admin/shipping`. La automatización bloquea paquetes sin datos o que excedan esa capacidad. El administrador puede revisar y guardar un paquete real por pedido antes de importar explícitamente. Las correcciones operativas se guardan separadas de la dirección original y se usan en vistas y avisos posteriores.

La integración aplica límites locales conservadores: enteros de 1 a 25.000 gramos y de 1 a 150 cm por lado, alineados con el cotizador; no se afirman como los máximos universales del contrato de importación. Piso y departamento admiten hasta 3 caracteres y se rechazan excesos para no perder datos silenciosamente. Revisar direcciones que no se puedan representar antes de enviar.

| Estado             | Acción                                                                                             |
| ------------------ | -------------------------------------------------------------------------------------------------- |
| Pendiente          | Espera la tarea o una acción ADMIN. Si la importación está deshabilitada, no se simula un envío.   |
| Bloqueado          | Faltan datos, configuración o condiciones de elegibilidad. Corregir desde Pedidos y revisar.       |
| Falló              | Rechazo definitivo. Corregir y reintentar explícitamente; el proceso periódico no lo reenvía solo. |
| En curso           | No editar ni usar CSV mientras se está enviando. Un intento abandonado pasa a revisión.            |
| Revisión requerida | No se sabe si Correo aceptó el envío. No hay reintento automático ni cambio directo a CSV.         |
| Importado          | No volver a importar. Completar los pasos postales en MiCorreo.                                    |

Una desconexión, timeout, respuesta inválida, conflicto o posible duplicado puede dejar resultado incierto. ADMIN debe buscar el pedido en MiCorreo por su referencia, confirmar expresamente que revisó el portal y dejar una nota. Si ya existe, registra esa conclusión y, opcionalmente, su tracking real. Si no existe, registra la comprobación: recién entonces queda permitido un reintento explícito o pasar a CSV. La conciliación guarda fecha, administrador y nota. No marca Enviado ni envía mails.

No se permite cancelar, reembolsar o despachar desde el panel mientras exista una importación en curso o incierta. Si un pedido ya importado se cancela localmente, la orden postal debe revisarse y anularse por separado en MiCorreo; el panel no ejecuta esa anulación remota.

## Activación con la cuenta del comercio

1. En instalaciones nuevas, aplicar las migraciones del proyecto con `npx prisma migrate deploy` y generar el cliente con `npx prisma generate`. Para una base existente, comprobar las migraciones aplicadas antes de actualizarla.
2. Completar las variables privadas de `.env.example`, inicialmente con ambiente `test`: `CORREO_ARGENTINO_USERNAME`, `CORREO_ARGENTINO_PASSWORD`, `CORREO_ARGENTINO_CUSTOMER_ID` y `CORREO_ARGENTINO_ENVIRONMENT`. Next no carga `env.env` automáticamente; usar `.env.local` o variables del hosting.
3. Configurar modalidad API, tarifas/promociones, origen, paquete, capacidad y remitente real. Confirmar con Correo contenido admitido, servicio y Valor Declarado. El seguro continúa deshabilitado por defecto y la importación no elimina restricciones sobre joyas/alhajas.
4. Habilitar `CORREO_ARGENTINO_ENABLED=true` y, por separado, `CORREO_ARGENTINO_IMPORT_ENABLED=true` cuando se autorice crear pedidos de prueba en esa cuenta. El segundo flag es necesario para importar, aunque ya funcione la cotización. La cuenta y el ambiente de un intento quedan registrados; un cambio exige revisión antes de usar otra cuenta.
5. Ejecutar una compra autorizada de prueba, confirmar el pago, revisar los datos y usar **Enviar a MiCorreo**. Verificar en el portal destinatario, paquete, valor, remitente y referencia. Completar allí los pasos postales permitidos para la prueba; comparar la tarifa real con lo cobrado y revisar el seguimiento habilitado para esa cuenta.
6. Preparar `CRON_SECRET` aleatorio de al menos 32 caracteres y `SHIPPING_AUTOMATION_ENABLED=true`. Programar `POST /api/cron/shipping` cada 5 minutos con `Authorization: Bearer <CRON_SECRET>`. El workflow `.github/workflows/shipping-sync.yml` admite los secrets `SHIPPING_SYNC_URL` y `SHIPPING_CRON_SECRET`; no se cargaron ni programaron servicios externos durante este trabajo. El botón de sincronización ADMIN permite una ejecución explícita sin habilitar el cron.
7. Probar rechazo definitivo, datos faltantes, doble clic, pago no aprobado y conciliación de una respuesta incierta, verificando que no aparezcan duplicados ni mails de despacho anticipados. Luego repetir la homologación autorizada en producción con sus propias credenciales.

La suite automatizada usa servicios simulados. Comprueba elegibilidad, persistencia de cola, permisos, exclusión con CSV, fallos inciertos y separación de importación/despacho; no valida credenciales ni aceptación comercial. La disponibilidad del entorno de pruebas y las operaciones permitidas deben confirmarse con Correo.
