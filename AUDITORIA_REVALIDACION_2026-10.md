# Revalidación de auditoría — La Comanda TPV

**Fecha:** 27 de octubre de 2026  
**Código revisado:** commit `682052e` (`V.55`, 3 de septiembre de 2026)  
**Alcance:** revalidación estática de los hallazgos pendientes de seguridad y operación de `AUDITORIA_2026-08.md`, con foco en aislamiento multi-tenant, ventas offline e idempotencia. No se modificó código.

## Resumen ejecutivo

Hay avances verificables desde la revisión del 19 de agosto: el móvil ya envía `vectorClock` y clave de idempotencia para ventas; el servidor valida el origen de imágenes por firma; el endpoint de fichaje filtra por tenant; el rate-limit ya no toma sin más la IP de cabeceras HTTP del cliente; y la cola web persiste ventas offline.

No obstante, **no considero cerrada la auditoría**. Persisten riesgos de pérdida silenciosa de ventas, reembolsos duplicables, consultas de backup sin aislamiento en varias tablas y claves primarias que no incorporan tenant. También hay un defecto en el cliente móvil: cuando una llamada proporciona cabeceras propias, el orden de los spreads reemplaza las cabeceras comunes de autenticación.

## Hallazgos actuales

| ID | Severidad | Estado | Hallazgo y evidencia |
|---|---|---|---|
| R-01 | Alta | Abierto | **Ventas offline pueden desaparecer sin aviso.** La cola persiste una venta tras fallar el envío inicial y el reintento, pero `useOfflineSync` elimina mutaciones tras 10 intentos, ante errores 4xx y ante conflictos 409. Para ventas, eliminar la mutación equivale a perder el único envío pendiente; el usuario no recibe una alerta de fallo permanente. Revisar `lib/offline.ts` y `hooks/useOfflineSync.ts`. |
| R-02 | Alta | Abierto | **El cliente móvil pierde cabeceras de autenticación al enviar ventas.** En `mobile/lib/api.ts`, `apiFetch` construye cabeceras comunes y después aplica `...options`; si `options.headers` existe, ese spread reemplaza el objeto combinado. `addSale` y sus reintentos pasan solo `x-idempotency-key`, por lo que pueden perder `Authorization`, `x-tenant-id` y `x-tpv-key`. La ruta de ventas exige rol. Revisar `mobile/lib/api.ts` y `app/api/sales/route.ts`. |
| R-03 | Alta | Abierto | **Los reembolsos normales no usan la clave de idempotencia.** El suscriptor hace `fetch` directo a `/api/sales/refund` sin `x-idempotency-key`; solo añade una clave al encolar el reembolso tras una excepción de red. La ruta envuelve el handler con `withIdempotency`, pero el wrapper no deduplica solicitudes sin clave y Stripe no recibe una clave propia de idempotencia. Un doble envío puede crear reembolsos repetidos. Revisar `application/subscribers/payment-subscribers.ts`, `app/api/sales/refund/route.ts` y `lib/idempotency.ts`. |
| R-04 | Alta | Parcial | **Backup cron todavía incluye tablas sin filtro de tenant.** `backupAll(tenantId)` filtra las tablas con `tenant_id`, pero usa `tqPlain()` para tablas como `clockin_corrections`, `supplier_price_history`, `buffet_waste`, `product_batches`, `fiskaly_config` y `gestoria_settings`. Por tanto, un backup solicitado para un tenant puede incorporar datos compartidos o de otros tenants en esas tablas. El endpoint cron requiere `CRON_SECRET`; esto reduce quién puede invocarlo, pero no corrige el alcance del contenido. Revisar `lib/backup.ts` y `app/api/backup-cron/route.ts`. |
| R-05 | Media | Abierto | **Claves primarias no compuestas con tenant.** `sales.id` sigue siendo PK simple; `product_stock` usa PK `(location, product_id)` sin `tenant_id`. Esto permite conflictos entre tenants si se repiten identificadores y debilita la integridad del aislamiento. Revisar `db/schema.ts`. |
| R-06 | Media | Parcial | **Conflictos offline del piso siguen descartándose.** El móvil ya construye y envía `vectorClock`, cerrando el defecto concreto de reloj vacío. Sin embargo, la cola elimina la mutación ante 409 y solo confía en que el polling de realtime vuelva a sincronizar el piso; no re-aplica ni reconcilia el cambio local rechazado. Una edición concurrente puede perderse. Revisar `mobile/lib/api.ts` y `hooks/useOfflineSync.ts`. |
| R-07 | Media | Cerrado | **Se unificó la autoridad de tenant para waitlist y KDS.** Waitlist y las operaciones autenticadas de KDS/audit ya no están en las rutas públicas del proxy; las rutas usan el tenant del empleado autenticado, no `x-tenant-id`. El bypass de KDS se limita al emparejamiento por código y a la comprobación de estado por `deviceId`; esta última solo devuelve `paired`, no metadatos de otro tenant. Cubierto por pruebas de aislamiento y clasificación de rutas. |
| R-08 | Media | Parcial | **El token de Realtime ahora limita el tenant a la lista permitida, pero su autorización no queda demostrada.** `/api/realtime/token` puede emitir un JWT con `role: authenticated` incluso sin sesión, para un tenant en `ALLOWED_PUBLIC_TENANTS`. Esto cierra la selección arbitraria de tenant, pero falta comprobar que las políticas RLS de Supabase impidan a ese token anónimo publicar eventos privilegiados. No encontré políticas RLS en el código revisado; el impacto depende de la configuración desplegada. Revisar `app/api/realtime/token/route.ts` y validar las políticas en Supabase antes de cerrar R-1. |
| R-09 | Media | Abierto | **El pairing KDS no comprueba la caducidad del código.** Se guarda `expiresAt` al generar el código, pero la consulta de `action: verify` solo filtra por código y `revoked = false`. Un código vencido puede seguir emparejando un dispositivo si todavía existe. El filtrado de `_debug.allCodes`, el uso de aleatoriedad criptográfica y el rate-limit sí están presentes. Revisar `app/api/kds/route.ts`. |
| R-10 | Baja / operativa | Parcial | **El rate-limit por IP depende de la topología desplegada.** El custom server sobrescribe las cabeceras de IP con `socket.remoteAddress`, lo que evita confiar en un `x-forwarded-for` suministrado directamente por el cliente. Detrás de un balanceador, esa dirección puede ser la del proxy y no la del usuario; además, el fallback en memoria no comparte estado entre réplicas. Verificarlo en el entorno de producción. Revisar `server.js` y `lib/rate-limit.ts`. |
| R-11 | Baja / decisión | Aceptado con riesgo | **`NEXT_PUBLIC_TPV_API_KEY` permanece en el bundle.** Es pública por diseño y no debe tratarse como secreto. La revisión de autorización debe garantizar que la API key de cliente no concede permisos de empleado ni privilegios administrativos. Revisar `lib/api.ts`, `lib/auth/api-keys.ts` y los permisos de rutas públicas. |

## Hallazgos anteriores revalidados como cerrados

- **A-6, IDOR en fichajes:** el `UPDATE` de `clockin_logs` incluye `tenantId` junto con el ID.
- **A-7, SVG cargado como imagen:** SVG ya no está en la lista permitida; se valida extensión y firma binaria para formatos rasterizados admitidos.
- **A-4, spoofing directo de IP por cabeceras:** el custom server elimina las cabeceras entrantes y deriva el valor de la dirección del socket. Queda la salvedad operativa de R-10.
- **A-5, lockout únicamente local en móvil:** ya existe bloqueo y contador de intentos en servidor para la verificación del PIN. El almacenamiento en memoria sin Redis sigue siendo una limitación ante reinicios o múltiples réplicas.
- **D-3, clave de idempotencia móvil:** el móvil ahora la envía explícitamente en las llamadas de venta y reintentos; el defecto R-02 impide considerar resuelta su operación real hasta corregir la combinación de cabeceras.
- **S-1, login sin PIN en servidor:** la sesión exige un `loginTicket` firmado emitido tras verificar el PIN, deriva tenant y empleado del ticket y obtiene el rol de la base de datos.
- **S-3, settings y credenciales:** el GET limita las claves sensibles a administradores; las escrituras exigen rol admin.
- **S-4, filtración de códigos KDS:** ya no se devuelven códigos de otros tenants y se usa aleatoriedad criptográfica. La caducidad del código sigue pendiente en R-09.

## Validación ejecutada

Comandos de pruebas focalizados:

- App web: `npm --prefix tpv-restaturante run test -- --run __tests__/tenant.test.ts __tests__/backup.test.ts __tests__/offline.test.ts __tests__/rate-limit-prod.test.ts` — **4 archivos, 36 tests aprobados**.
- Core: `npm --workspace @tpv/core run test -- --run src/__tests__/sales-queue.test.ts` — **1 archivo, 6 tests aprobados**.
- R-07: `npx vitest run __tests__/proxy-public-path.test.ts __tests__/integration/kds.test.ts __tests__/integration/waitlist-tenant.test.ts` — **3 archivos, 11 tests aprobados**. ESLint focalizado terminó sin errores; quedan avisos preexistentes en `integration/kds.test.ts`.

Estas pruebas validan los comportamientos existentes de cola, backup, tenant y rate-limit, pero **no cubren** la deduplicación del flujo normal de reembolso, la expiración de códigos KDS ni la preservación de cabeceras en `mobile/lib/api.ts`.

## Límites de esta revalidación

Es una revalidación estática y focalizada de hallazgos anteriores, no una prueba contra producción ni una auditoría exhaustiva de todas las rutas. No se accedió a la base de datos desplegada, a secretos ni a la configuración RLS de Supabase. La lista de brechas de `tpv-restaturante/docs/GAP_LIST.md` conserva fecha de agosto y debe actualizarse cuando se resuelvan estos puntos.
