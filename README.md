# La Comanda — TPV Restaurante

Monorepo del TPV para restaurantes: caja web, cocina (KDS), pedidos y reservas del cliente, y app del camarero. El detalle de arquitectura, cobro, offline y seguridad está en [`tpv-restaturante/README.md`](tpv-restaturante/README.md). El paquete de dominio está en [`packages/core/README.md`](packages/core/README.md).

Las cifras de abajo salen del código (diciembre 2026). `npm test` es la fuente vigente del número de tests.

<<<<<<< HEAD
## Piezas
=======
## Estado de despliegue

- El servicio web se sirve en Render: `https://tpv-restaurante.onrender.com`.
- El endpoint `GET /api/health` devuelve `200` cuando PostgreSQL responde `SELECT 1` y `503` con `database: "unavailable"` si no puede conectar.
- Los errores PostgreSQL se registran en servidor solo por nombre y código seguro; no se registran ni devuelven la URL de conexión, usuario, contraseña, stack ni mensaje completo.
- Para Supabase y Render se recomienda usar el Transaction Pooler en el puerto `6543`. La aplicación ya acepta `DATABASE_URL_POOLER`; si no existe, puede usar `DATABASE_URL` y `DB_POOLER_PORT=6543`.
- Render Free puede suspender el servicio por inactividad y retrasar la primera petición.

## Arquitectura
>>>>>>> 97698209f9b71667652fb629b16226e15b8c5221

| Ruta | Paquete | Qué es |
|------|---------|--------|
| `tpv-restaturante/` | `tpv-restaturante` | Next.js 16, React 19, Tailwind 4. API, sala, cocina y páginas públicas. |
| `packages/core/` | `@tpv/core` | Dominio puro compartido (pedidos, precios, mesas, factura, stock). |
| `tpv-restaturante/mobile/` | `la-comanda-movil` | Expo SDK 56 / React Native. PIN, sala y cobro NFC (Stripe Terminal). |

PostgreSQL con Drizzle ORM. En producción, Supabase (pooler, eu-west-3) y Supabase Realtime como broadcast de la sala. Despliegue de demo: `render.yaml` (Docker en Render).

## Datos y superficie

- **82 tablas** en `tpv-restaturante/db/schema.ts`. `tenant_id` está en las tablas de negocio; no está en `_migrations`, `tenants`, ni en `fiskaly_config`, `floor_plan`, `shift_objectives`, `clockin_corrections`, `supplier_price_history`, `modifier_recipes`, `auto_order_settings`, `product_batches`, `buffet_rounds`, `buffet_waste`.
- Migraciones Drizzle `0000` → `0010` (`db/migrations/meta/_journal.json`).
- **84** rutas en `app/api/*/route.ts`.
- **35** páginas de dominio bajo `app/(taller)/` (la raíz redirige a `/salon`) más páginas públicas (`/pedir`, `/reservar`, `/waitlist`, `/qr/[tableId]`, `/menu`, `/fichar`, `/kds`, `/descargar`, …).
- El menú real está en `tpv-restaturante/modules/core/nav-config.ts`.

## Tests definidos

| Ámbito | Casos `it` / `test` | Archivos |
|--------|---------------------|----------|
| Web (`tpv-restaturante/__tests__`) | 476 | 54 (14 de integración, 88 casos) |
| `@tpv/core` | 127 | 10 |
| Móvil (`mobile/__tests__`) | 87 | 8 |
| Playwright | 3 specs | `e2e/login`, `e2e/critical-flow`, `e2e/full-flow` |

## Comandos

Desde la raíz del monorepo:

```bash
npm run build          # build del workspace web
npm run build:core     # compilar @tpv/core
npm test               # Vitest en los workspaces que tienen script test
```

<<<<<<< HEAD
Dentro de `tpv-restaturante/`:
=======
## Variables de Entorno

Ver `.env.example`. Claves mínimas:

| Variable | Descripción |
|----------|-------------|
| `DATABASE_URL` | Conexión PostgreSQL principal (Supabase directo o pooler) |
| `DATABASE_URL_POOLER` | Pooler preferido para despliegues serverless o Render; puerto `6543` recomendado para Transaction Pooler |
| `DB_POOLER_PORT` | Puerto opcional usado al adaptar `DATABASE_URL`; ej. `6543` |
| `TPV_API_KEY` | Clave API para el proxy |
| `NEXT_PUBLIC_TPV_API_KEY` | Clave API pública (debe coincidir con TPV_API_KEY) |
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto Supabase |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Clave anónima Supabase |
| `UPSTASH_REDIS_REST_URL` | (producción) URL REST de Upstash; necesaria para rate limit compartido |
| `UPSTASH_REDIS_REST_TOKEN` | (producción) Token REST de Upstash |
| `STRIPE_SECRET_KEY` | (opcional) Stripe Terminal |
| `STRIPE_WEBHOOK_SECRET` | (opcional) Webhook Stripe |
| `FISKALY_API_KEY` | (opcional) Verifactu |

> Supabase: el project ref de `NEXT_PUBLIC_SUPABASE_URL` debe coincidir con el proyecto al que apunta `DATABASE_URL`. No uses secretos ni URLs con contraseña en documentación o logs.

## Docker
>>>>>>> 97698209f9b71667652fb629b16226e15b8c5221

```bash
npm run dev            # Next.js en el puerto 3000
npm run test           # Vitest (jsdom); no incluye e2e
npm run test:e2e       # Playwright
npm run db:generate    # generar migración tras cambiar db/schema.ts
npm run db:migrate     # aplicar el journal
docker compose up --build
```

El entrypoint de Docker (`scripts/docker-entrypoint.sh`) ejecuta `drizzle-kit migrate` y, si la base está vacía, siembra la demo. Login de demo: Administrador `1234`, Ana `1111`, Luis `2222`.

Variables mínimas: ver `tpv-restaturante/.env.example` (`DATABASE_URL`, `TPV_API_KEY`, `NEXT_PUBLIC_TPV_API_KEY`, `JWT_SECRET`, `CRON_SECRET`). Stripe, Fiskaly y Supabase Realtime son opcionales.
