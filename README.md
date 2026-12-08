# La Comanda — TPV Restaurante

Monorepo del TPV para restaurantes: caja web, cocina (KDS), pedidos y reservas del cliente, y app del camarero. El detalle de arquitectura, cobro, offline y seguridad está en [`tpv-restaturante/README.md`](tpv-restaturante/README.md). El paquete de dominio está en [`packages/core/README.md`](packages/core/README.md).

Las cifras de abajo salen del código (diciembre 2026). `npm test` es la fuente vigente del número de tests.

## Piezas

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

Dentro de `tpv-restaturante/`:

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
