# MOKSHA - Tienda Online de Joyería Premium

Una tienda online de joyería premium construida con Next.js 16, React 19, TypeScript y Tailwind CSS. Diseñada para ofrecer una experiencia de usuario excepcional con un enfoque en la estética minimalista, animaciones sutiles y performance impecable.

## Características

- **UX/UI Premium**: Diseño minimalista con paleta sobria, tipografías elegantes y microinteracciones suaves.
- **Responsive**: Optimizado para dispositivos móviles, tabletas y escritorio.
- **Performance**: Server-Side Rendering (SSR) y Static Site Generation (SSG) para carga rápida.
- **Accesibilidad**: Cumple con estándares WCAG.
- **SEO**: Optimizado para motores de búsqueda.
- **Autenticación**: Registro/login tradicional y social (Google, Facebook).
- **Carrito Persistente**: Gestión avanzada de carrito de compras.
- **Pagos**: transferencia, efectivo y Mercado Pago con coordinación de pago.
- **Panel Administrativo**: Gestión completa de productos, categorías, pedidos y usuarios.

## Tecnologías

- **Frontend**: Next.js 16, React 19, TypeScript, Tailwind CSS
- **Backend**: Next.js API Routes, Prisma, PostgreSQL
- **Autenticación**: NextAuth.js
- **Testing**: Vitest, Testing Library
- **Linting/Formatting**: ESLint, Prettier
- **Animaciones**: Framer Motion
- **Estado**: Zustand

## Instalación

1. Clona el repositorio
2. Instala dependencias: `npm install`
3. Configura variables de entorno (ver `.env.example`)
4. Ejecuta migraciones de base de datos: `npx prisma migrate dev`
5. Inicia el servidor de desarrollo: `npm run dev`

## Scripts Disponibles

- `npm run dev`: Inicia el servidor de desarrollo
- `npm run build`: Construye la aplicación para producción
- `npm run start`: Inicia el servidor de producción
- `npm run lint`: Ejecuta ESLint
- `npm run typecheck`: Ejecuta verificación de tipos TypeScript
- `npm run format`: Formatea el código con Prettier
- `npm test`: Ejecuta pruebas
- `npm run test:coverage`: Ejecuta pruebas con reporte de cobertura

## Arquitectura

El proyecto sigue los principios de Screaming Architecture y Scope Rule:

- `src/features/`: Funcionalidades específicas agrupadas por dominio
- `src/shared/`: Componentes, hooks y utilidades compartidas
- `src/infrastructure/`: Capas de infraestructura (API, autenticación, etc.)

## Contribución

1. Crea una rama para tu feature: `git checkout -b feature/nueva-funcionalidad`
2. Realiza tus cambios
3. Ejecuta tests y linting: `npm run lint && npm test`
4. Crea un commit descriptivo
5. Abre un Pull Request

## Licencia

Este proyecto está bajo la Licencia ISC.

## Checkout

El pedido se registra con el pago pendiente. El comercio coordina el pago por transferencia, efectivo o Mercado Pago y lo confirma desde Administración → Pedidos. La migración `20261103130000_checkout_integrity` agrega la protección contra pedidos duplicados y permite conservar los datos de contacto y domicilio de cada compra.

### Probar MODO con Payway

Copiá las variables `MODO_PREPROD_*` de `.env.example` a `.env.local`. Completá el usuario y la contraseña de la sección **Credenciales de Test → Genéricas** de MODO y usá `P1019` para Payway Ventas Online (Decidir Plus). [Credenciales de MODO v2](https://play-sistemico.atlassian.net/wiki/spaces/Developers/pages/5904924673/V2%2BCredenciales%2Bde%2Bintegraci%2Bn#Credenciales-de-Test)

```sh
node --env-file=.env.local scripts/test-modo-preprod.mjs
```

El script crea una solicitud de ARS 50 en preproducción y muestra el enlace para abrir el checkout de prueba de MODO. La prueba es independiente de los pedidos y del stock de Moksha. Para completar el pago usá la app y las tarjetas de preproducción de MODO. [App de pruebas](https://play-sistemico.atlassian.net/wiki/spaces/Developers/pages/5536481281/Testing) · [Tarjetas de prueba](https://play-sistemico.atlassian.net/wiki/spaces/Developers/pages/5877170177/Agregar%2BMedios%2Bde%2Bpago)

### Habilitar MODO en el checkout

1. Aplicá la migración `20261124190000_modo_payments` con `npx prisma migrate deploy` y generá el cliente con `npx prisma generate`.
2. Definí `MODO_ENVIRONMENT`, `MODO_USERNAME`, `MODO_PASSWORD` y `MODO_PROCESSOR_CODE` en el servidor. En `preprod`, usá una base de pruebas y, para Decidir Plus, podés usar las credenciales genéricas con código `P1019`. Para `production`, usá los datos que te entregue MODO tras el alta con Payway.
3. Configurá `PUBLIC_BASE_URL` con el dominio HTTPS de ese entorno. La tienda envía la URL de notificaciones `/api/payments/modo/preprod` o `/api/payments/modo/production` en cada solicitud de pago. Conservá el cron autenticado de `/api/cron/shipping` cada 5 minutos para conciliar notificaciones faltantes y pedidos vencidos.
4. Elegí `MODO_CC_CODE` según lo habilitado por Payway y MODO. El valor predeterminado es `1CSI` (un pago). Por ejemplo, usá `3CSI-6CSI` si el comercio tiene habilitadas 3 y 6 cuotas tradicionales sin interés. El comprador elige en MODO. [Códigos de cuotas](https://play-sistemico.atlassian.net/wiki/spaces/Developers/pages/5904924782/V2%2BListado%2Bde%2Bcondiciones%2Bcomerciales%2Bgen%2Bricas.)
5. Poné `MODO_ENABLED=true` y verificá un pago aprobado y uno rechazado. En producción, habilitá después de la homologación con MODO. Ante una pausa de ventas, conservá las credenciales del mismo entorno para que el cron pueda cerrar las operaciones pendientes. [Condiciones para comercios](https://www.modo.com.ar/comercios/tiendas-online/terminos-y-condiciones)

## Envíos y notificaciones de pedidos

MiCorreo permite importar automáticamente los pedidos confirmados mediante su API. La importación queda en cola después del pago y la procesa la tarea periódica; el pago postal y la obtención del rótulo siguen en el portal de MiCorreo. Ver [configuración y activación de la importación API](docs/shipping/micorreo-api-import.md). El [CSV y su plantilla configurable](docs/shipping/micorreo-carga-masiva.md) se conservan como alternativa sin credenciales API. Cada pedido usa una sola modalidad; la configuración CSV ya guardada no cambia automáticamente.

Aplicar migraciones hasta `20261104130000_micorreo_api_import` y generar Prisma antes de ejecutar. Completar credenciales, paquete, remitente y homologación antes de habilitar la importación real. Tarifas, promociones y Valor Declarado se configuran en `/admin/shipping`; Resend o Brevo envían los avisos del pedido y del despacho. La importación por sí sola no marca Enviado ni envía un aviso de despacho.

## Variables para Feed de Instagram

Para habilitar el feed de Instagram cacheado en servidor:

- `INSTAGRAM_USER_ID`: ID de la cuenta Business/Creator en Meta Graph API
- `INSTAGRAM_ACCESS_TOKEN`: token de larga duracion para Graph API
- `INSTAGRAM_API_VERSION` (opcional): default `v22.0`
- `INSTAGRAM_FEED_LIMIT` (opcional): default `4`
- `INSTAGRAM_CACHE_TTL_SECONDS` (opcional): default `3600`
