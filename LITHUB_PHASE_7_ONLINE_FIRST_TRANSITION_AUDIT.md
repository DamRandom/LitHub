# LITHUB — PHASE 7: ONLINE-FIRST TRANSITION AUDIT

**Fecha:** 2026-12-31  
**Tipo:** Auditoría técnica de solo lectura (sin cambios en código, modelos, migraciones, datos ni producción)  
**Ámbito:** Evaluación integral para la transición de LitHub desde **Offline-First completo (Phases 5–6.4)** hacia una arquitectura **Online-First con Caché Local Inteligente** (PWA instalable + servidor como única fuente de verdad + caché local de binarios EPUB y assets estáticos para reducir consumo en Vercel, Neon y Cloudflare R2).

---

## 1. Resumen Ejecutivo

LitHub acumuló en las fases 6.1–6.4 una capa completa de funcionamiento offline: Service Worker con precaché de rutas HTML y RSC (`lithub-pages-v1`, `lithub-rsc-v1`), base de datos IndexedDB con 6 stores (`lithub_offline_db` v2), cola de mutaciones persistente (`sync_outbox`), endpoints incrementales (`POST /api/sync/push`, `GET /api/sync/pull`), identidad offline en `localStorage` (`lithub_offline_user_v1`) y un indicador visual de sincronización (`OfflineSyncBadge`).

**Conclusión principal:**  
Para una aplicación privada de 1 a 5 usuarios sobre **Next.js 15 App Router + Neon PostgreSQL + Vercel + Cloudflare R2**, mantener una arquitectura **Offline-First completa con escritura desconectada** introduce una complejidad operativa desproporcionada (conflictos de estado, precaché RSC frágil en App Router, riesgo de desincronización de caché en Android PWA, duplicación de lógica entre endpoints CRUD y `/api/sync/*`) en comparación con el beneficio real.

La arquitectura recomendada es **Online-First con Caché Local Inteligente**:
- **PostgreSQL (Neon)** es la única fuente de verdad para todas las lecturas y escrituras de negocio (libros, series, notas, citas, sesiones, préstamos, estadísticas).
- **PWA instalable intacta** (manifest, iconos, modo `standalone`, Service Worker ligero solo para assets inmutables y portadas públicas).
- **Caché local inteligente conservada** para binarios EPUB (política **2 predeterminados + 2 personales LRU** en IndexedDB con verificación SHA-256) y validación HTTP (`ETag` + `304 Not Modified` + `Cache-Control: immutable`), logrando un ahorro superior al **90%** en ancho de banda y operaciones de lectura sobre Vercel y Cloudflare R2 sin mantener sincronización bidireccional ni colas de escritura offline.

---

## 2. Inventario Completo de Funcionalidades Offline Existentes

### 2.1. Módulos de Cliente (`src/lib/offline/`, `src/lib/`, `src/components/`)

| Archivo | Tamaño | Responsabilidad actual |
|---|---:|---|
| `src/lib/offline/db.ts` | 7.6 KB | Abre `lithub_offline_db` v2 con 6 object stores: `shared_catalog_assets`, `user_snapshots`, `user_epub_cache`, `user_cover_cache`, `sync_outbox`, `sync_meta`. Incluye limpieza selectiva `clearUserOfflineData()`. |
| `src/lib/offline/epub-cache.ts` | 17.2 KB | Política 2+2 de caché de binarios EPUB (SHA-256, LRU de 2 personales, deduplicación `inFlightDownloads`, precaché proactiva `precacheDefaultCatalogEpubs()`, resolución de rutas legacy y telemetría). |
| `src/lib/offline/sync-queue.ts` | 8.1 KB | Cola persistente `sync_outbox` en IndexedDB, `sync_meta`, backoff exponencial, `flushSyncOutbox()` single-flight y recuperación ante `409 EPOCH_MISMATCH`. |
| `src/components/OfflineSyncBadge.tsx` | 2.4 KB | Píldora flotante (`Offline · N saved locally`, `Syncing…`, `Synced`, `Retry`). |
| `src/lib/context.tsx` | ~38 KB | Hidratación desde `user_snapshots` antes de red, precaché de EPUBs al conectar, mutaciones optimistas con fallback a `enqueueSyncOp`, flush automático en `online`/`visibilitychange` y renderizado de `<OfflineSyncBadge />`. |
| `src/lib/auth-context.tsx` | ~8 KB | Persiste identidad no sensible (`lithub_offline_user_v1`) en `localStorage` para permitir arranque visual sin red cuando `/api/auth/me` falla por timeout/red. |
| `src/lib/local-reset.ts` | 1.8 KB | Limpia claves personales de `localStorage` (`epub_cfi_*`, `lithub_tts_*`, `lithub_sync_*`, `lithub_offline_*`, `lithub_pending_reading_session_v1`), borra stores personales de IndexedDB y elimina caches `lithub-pages-v1` y `lithub-rsc-v1`. |
| `src/components/reader/BookReaderModal.tsx` | ~120 KB | Usa `loadBookBinaryWithCache()` para abrir EPUB/PDF desde IndexedDB, guarda `epub_cfi_<id>` y checkpoint `lithub_pending_reading_session_v1` en `localStorage`. |
| `src/lib/epub-navigation.ts` | 2.4 KB | Cálculo puro de límites reales de spine EPUB (`computeEpubBoundaryState`, `canNavigateEpub`). **No es exclusivo de offline** (corrige navegación en preliminares tanto online como offline). |

### 2.2. Service Worker y Cache Storage (`public/sw.js` — 7.1 KB)

| Caché | Estrategia actual | Contenido |
|---|---|---|
| `lithub-static-v4` | Cache-First + Precache | `/_next/static/*`, iconos PWA, logos, `manifest.webmanifest`, `favicon.ico`. |
| `lithub-public-catalog-v1` | Cache-First | Portadas públicas del catálogo predeterminado (`/catalog/defaults/*.jpg`). |
| `lithub-pages-v1` | Precache en `install` + Network-First | 13 rutas HTML del app-shell (`/dashboard`, `/collections`, `/quotes`, `/stats`, `/stats/*`, `/settings`, `/finished`, `/paused`, `/abandoned`, `/reading`). |
| `lithub-rsc-v1` | Network-First + fallback `Response.error()` | Payloads RSC de navegación cliente (`RSC: 1` / `?_rsc=...`) de las 13 rutas shell. |

Bloqueo estricto vigente: `/api/*`, `/uploads/*`, `/sample_books/*`, `*.epub`, `*.pdf`, y respuestas con `Set-Cookie`, `no-store` o `private`.

### 2.3. Endpoints de Sincronización (`src/app/api/sync/`)

| Endpoint | Tamaño | Función |
|---|---:|---|
| `src/app/api/sync/push/route.ts` | 18.4 KB | Recepción batch transaccional e idempotente (`IdempotencyRecord`), validación `dataEpoch` (`409 EPOCH_MISMATCH`), deduplicación de sesiones (`max`), resolución de progreso por `lastOpenedAt`, tombstones `deletedAt`. |
| `src/app/api/sync/pull/route.ts` | 4.2 KB | Extracción incremental por `sinceSeq` + `dataEpoch` o snapshot completo (`fullSync`). |

### 2.4. Esquema de Base de Datos (`prisma/schema.prisma`)

Campos añadidos para soportar sincronización offline:
- `User.dataEpoch` (Int, default `1`), `User.syncSeq` (Int, default `0`).
- `IdempotencyRecord` (modelo dedicado para deduplicación de `opId`).
- `version`, `serverSeq`, `deletedAt` en `Book`, `Collection`, `Note`, `Quote`, `Highlight`, `ReadingSession`, `LoanRecord`.

> **Nota crítica:** Todos estos campos son aditivos, tienen defaults seguros y **no generan coste ni fricción** si se mantienen en PostgreSQL sin eliminar columnas (evitando migraciones destructivas en Neon).

### 2.5. Tests Afectados

- `tests/phase6-4-offline-sync.test.ts` (8 tests: navegación EPUB, resolución catálogo, push/pull, idempotencia, conflictos, aislamiento, epoch mismatch, SW RSC).
- `tests/offline-cache-and-storage.test.ts` (política 2+2 LRU, SHA-256, ETag/304, SW).
- `tests/phase6-security-verification.test.ts` (invalidación ETag, deduplicación, limpieza de `lithub-pages-v1`/`lithub-rsc-v1`).
- `tests/pwa.test.ts` (manifest, SW, seguridad de caché).

---

## 3. Mapa de Dependencias

```text
[public/sw.js]
  ├── lithub-static-v4          --> PWA instalable & bundles Next.js (CONSERVAR)
  ├── lithub-public-catalog-v1  --> Portadas del catálogo predeterminado (CONSERVAR)
  ├── lithub-pages-v1           --> Precaché HTML offline (RETIRAR)
  └── lithub-rsc-v1             --> Precaché RSC offline (RETIRAR)

[src/lib/auth-context.tsx]
  ├── lithub_offline_user_v1    --> Arranque offline sin /api/auth/me (RETIRAR)
  └── clearLocalPersonalData()  --> Limpieza en logout / cambio de cuenta (CONSERVAR)

[src/lib/context.tsx]
  ├── user_snapshots (IDB)      --> Snapshot offline completo (RETIRAR o limitar a memoria)
  ├── sync-queue.ts (IDB)       --> sync_outbox + sync_meta + flushSyncOutbox (RETIRAR)
  ├── OfflineSyncBadge.tsx      --> Indicador de outbox offline (RETIRAR / sustituir por aviso simple de red)
  ├── precacheDefaultCatalogEpubs() --> Precaché de 2 EPUBs base (CONSERVAR / bajo demanda)
  └── CRUD REST (/api/books, /api/notes, /api/quotes, /api/sessions...) --> Fuente de verdad (CONSERVAR)

[src/components/reader/BookReaderModal.tsx]
  ├── epub-cache.ts (IDB)       --> loadBookBinaryWithCache() 2+2 LRU + SHA-256 (CONSERVAR)
  ├── epub-navigation.ts        --> Navegación real de spine y preliminares (CONSERVAR)
  ├── epub_cfi_<id> (LS)        --> Recuperación ante recarga/cierre abrupto (CONSERVAR)
  └── lithub_pending_reading_session_v1 (LS) --> Checkpoint de sesión ante cierre inesperado (CONSERVAR)

[src/app/api/account/reset/route.ts]
  └── Incrementa dataEpoch & limpia IdempotencyRecord (CONSERVAR — inofensivo y seguro)
```

---

## 4. Matriz de Decisión: Qué RETIRAR, Qué CONSERVAR y Qué SIMPLIFICAR

| Componente / Capacidad | Decisión | Justificación técnica |
|---|---|---|
| `src/lib/offline/sync-queue.ts` (`sync_outbox`, `sync_meta`) | **RETIRAR** | Sin mutaciones offline no se requiere outbox, reintentos con backoff ni reconciliación de IDs temporales (`offline-*`). |
| `src/app/api/sync/push/route.ts` y `src/app/api/sync/pull/route.ts` | **RETIRAR** (o desactivar rutas) | Elimina ~600 líneas de lógica duplicada con los endpoints REST (`/api/books`, `/api/notes`, `/api/quotes`, `/api/sessions`) y reduce superficie de ataque y mantenimiento. |
| `src/components/OfflineSyncBadge.tsx` | **SIMPLIFICAR** | Sustituir el badge de cola de sincronización por un aviso minimalista pasivo (*"No internet connection"*) solo cuando `navigator.onLine === false` o falle una petición de red. |
| `lithub-pages-v1` y `lithub-rsc-v1` en `public/sw.js` | **RETIRAR** | Next.js App Router invalida payloads RSC en cada despliegue; precachear 13 rutas en `install` dispara 13 requests extra en cada actualización de SW y es la principal fuente de pantallas congeladas o versiones obsoletas en Android PWA. |
| `lithub_offline_user_v1` en `src/lib/auth-context.tsx` | **RETIRAR** | Evita el estado inconsistente donde la UI muestra sesión "activa" sin cookie válida o sin red y luego fallan las acciones del usuario. |
| `user_snapshots` en `src/lib/offline/db.ts` | **RETIRAR** | Elimina riesgo de mostrar datos obsoletos o divergentes entre dispositivos; las respuestas frescas de Neon tardan < 200 ms. |
| `shared_catalog_assets` + `user_epub_cache` (`src/lib/offline/epub-cache.ts`) | **CONSERVAR** | **Mayor retorno de ahorro de costes:** evita re-descargar EPUBs de 1–5 MB desde Vercel/R2 cada vez que el usuario abre el libro. Mantiene intacta la política **2 predeterminados + 2 personales LRU** con SHA-256. |
| `lithub-static-v4` y `lithub-public-catalog-v1` en `public/sw.js` | **CONSERVAR** | Mantiene la PWA 100% instalable en Android/iOS/Desktop con arranque rápido y cero descargas repetidas de bundles JS/CSS e iconos. |
| `ETag` + `304 Not Modified` + `Cache-Control: private, max-age=31536000, immutable` en `/api/files/[...key]` | **CONSERVAR** | Ahorro masivo de transferencia en portadas e imágenes de citas sin riesgo de caché compartida. |
| `src/lib/epub-navigation.ts` | **CONSERVAR** | Corrección pura del lector EPUB (navegación por preliminares y límites reales de spine); totalmente independiente del modo offline. |
| `lithub_pending_reading_session_v1` y `epub_cfi_<id>` en `BookReaderModal.tsx` | **CONSERVAR** | Protección ligera frente a cierres bruscos de la app móvil o pérdida breve de cobertura durante una sesión de lectura activa. |
| `src/lib/local-reset.ts` (`clearLocalPersonalData`) | **CONSERVAR (simplificado)** | Mantiene el aislamiento multiusuario en logout, cambio de cuenta y Factory Reset (limpiando `user_epub_cache` y claves locales). |
| Columnas `dataEpoch`, `syncSeq`, `version`, `serverSeq`, `deletedAt`, `IdempotencyRecord` en Prisma | **CONSERVAR EN SCHEMA (sin migración destructiva)** | Mantenerlas sin uso activo cuesta 0 en Neon y evita riesgo de pérdida de datos o migraciones destructivas en producción. |

---

## 5. Riesgos de la Transición a Online-First y Mitigaciones

| Riesgo | Severidad | Mitigación recomendada para Phase 7.1 |
|---|---|---|
| **1. Dispositivos Android con SW antiguo (`lithub-static-v4`) reteniendo `lithub-pages-v1` y `lithub-rsc-v1`** | **ALTA** | Subir versión del SW a `lithub-static-v5` con `ACTIVE_CACHES = new Set(['lithub-static-v5', 'lithub-public-catalog-v1'])` para que `activate` elimine automáticamente `lithub-pages-v1`, `lithub-rsc-v1` y `lithub-static-v4` en todos los clientes. |
| **2. Operaciones pendientes en `sync_outbox` de un usuario antes de actualizar** | **MEDIA** | Antes de desplegar Phase 7.1, pedir a los usuarios actuales abrir la app online una vez para vaciar cualquier outbox local (o realizar un flush único de migración si existieran registros). Al subir `OFFLINE_DB_VERSION` a `3`, eliminar los stores `sync_outbox`, `sync_meta` y `user_snapshots` de forma limpia. |
| **3. Micro-cortes de red durante una sesión de lectura activa** | **MEDIA** | Como el EPUB ya está cargado en memoria/IndexedDB (`epub-cache.ts`), el usuario **sigue leyendo sin interrupciones** durante micro-cortes; el progreso CFI y la sesión se guardan al recuperar red o al cerrar el lector usando el checkpoint existente (`lithub_pending_reading_session_v1`). |
| **4. Reemplazar errores crudos de `fetch` por UX editorial clara** | **MEDIA** | Mostrar un banner/toast discreto y claro (*"Connection required to save changes"*) cuando no haya conexión, evitando estados rotos o spinners infinitos. |
| **5. Ruptura de tests existentes al retirar `/api/sync/*`** | **BAJA** | Retirar/actualizar `tests/phase6-4-offline-sync.test.ts` conservando intactos los tests de navegación EPUB (`epub-navigation.ts`), resolución de catálogo, política 2+2 LRU, ETag/304, aislamiento multiusuario y PWA. |

---

## 6. Auditoría de Consumo de Recursos (Vercel, Neon y Cloudflare R2)

Estimación realista para un entorno privado de **2 a 5 usuarios activos** (30–60 minutos de lectura diaria por usuario, ~20–50 libros por biblioteca, ~2–5 MB por EPUB, ~150–500 KB por portada).

### 6.1. Vercel (Plan Hobby Free: 100 GB Fast Data Transfer/mes, 1M Edge Requests/mes, 100 GB-hrs Function Duration)

- **Coste principal actual en Offline-First:**
  - Cada actualización del SW precachea **13 rutas HTML** en `install` por dispositivo.
  - Los 2 EPUBs predeterminados en `public/catalog/defaults/` pesan juntos **4.17 MB** (`blood-and-moonlight.epub`: 1.23 MB + `silence-and-shadow.epub`: 2.94 MB) y sus 2 portadas **2.68 MB** (`501 KB` + `2.18 MB`).
  - **Hallazgo de optimización:** `public/catalog/defaults/silence-and-shadow.jpg` pesa **2.18 MB** (muy elevado para una portada móvil; comprimirla a WebP/JPEG optimizado de ~120 KB ahorraría >94% de transferencia en su primera descarga).
- **Consumo proyectado en Online-First + Caché Local Inteligente:**
  - Con `lithub-static-v5` + `epub-cache.ts` (2+2 en IndexedDB) + `ETag/304`:
    - Transferencia mensual estimada (5 usuarios): **< 0.5 GB / mes** (< 0.5% de la cuota gratuita de 100 GB).
    - Invocaciones de funciones: **~5,000–15,000 / mes** (< 1.5% de la cuota gratuita).
  - **Sin** caché local de EPUBs ni ETag, abrir un libro de 3 MB 2 veces al día por 5 usuarios consumiría ~0.9 GB/mes solo en un libro; **conservar `epub-cache.ts` elimina ese tráfico repetido casi a cero**.

### 6.2. Neon PostgreSQL (Plan Free: 0.5 GB almacenamiento, 190 compute hours/mes)

- **Almacenamiento:**
  - 5 usuarios × 100 libros × (metadatos + notas + citas + sesiones) ≈ **5–15 MB** totales (< 3% del límite de 0.5 GB). Ningún binario (EPUB/PDF/portada) se guarda en PostgreSQL.
- **Cómputo (Compute Hours):**
  - El mayor factor en Neon Free es mantener el compute despierto mediante polling o peticiones innecesarias.
  - **Ventaja de Online-First bien diseñado:** LitHub **no usa polling**; el refresco por `visibilitychange` ya tiene cooldown de 60s y sin `/api/sync/pull` ni `/api/sync/push` se reducen las transacciones concurrentes y consultas sobre `IdempotencyRecord`.
  - Consumo estimado (5 usuarios, 1h lectura/día con auto-suspend tras 5 min de inactividad): **~45–75 compute hours/mes** (holgadamente dentro de las 190h gratuitas).

### 6.3. Cloudflare R2 (Plan Free: 10 GB almacenamiento, 1M Class A ops/mes, 10M Class B ops/mes, **0€ egress**)

- **Estado actual:** `src/lib/storage/s3-provider.ts` ya está implementado y listo para conectar R2 vía variables `STORAGE_PROVIDER=r2`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`. (No conectado todavía.)
- **Consumo proyectado al conectar R2 con Online-First + Caché Local Inteligente:**
  - **Almacenamiento:** 5 usuarios × 50 EPUBs (3 MB c/u) + portadas ≈ **0.8 GB** (8% de los 10 GB gratuitos).
  - **Class A (PUT/DELETE — subidas y borrados):** < 500 ops/mes (< 0.05% del límite de 1M).
  - **Class B (GET/HEAD — lecturas):** Con `epub-cache.ts` (2+2 LRU) y `ETag/304` en `/api/files/[...key]`, cada EPUB o portada se lee de R2 una sola vez por dispositivo/cambio → **< 2,000 ops/mes** (< 0.02% del límite de 10M).
  - **Nota importante de arquitectura con R2 + Vercel:** Actualmente `/api/files/[...key]` actúa como proxy streaming desde R2 pasando por una Vercel Serverless Function. Al conservar `epub-cache.ts` (IndexedDB) e `immutable`/`ETag` en navegador, el proxy de Vercel solo transfiere cada archivo **una vez**, evitando consumo de ancho de banda y duración de función en Vercel.

### 6.4. Tabla Comparativa de Recursos

| Dimensión | Offline-First Completo (Actual) | Online-First + Caché Local Inteligente (Objetivo) |
|---|---|---|
| Complejidad de código y bugs en Android PWA | Alta (SW RSC + outbox + conflictos + epochs) | Baja (CRUD REST directo + caché binaria limpia) |
| Transferencia Vercel (5 usuarios/mes) | ~0.6 GB (incluye precaché 13 rutas por deploy) | **< 0.4 GB** |
| Neon Compute Hours (5 usuarios/mes) | ~55–85 h | **~45–75 h** |
| Cloudflare R2 Class B ops (cuando se conecte) | < 2,000 / mes | **< 2,000 / mes** (gracias a conservar `epub-cache.ts` + ETag) |
| Riesgo de desincronización / datos fantasma | Medio-Alto | **Mínimo (PostgreSQL = única fuente de verdad)** |
| Experiencia PWA instalable (`standalone`) | Sí | **Sí (100% preservada)** |

---

## 7. Arquitectura Objetivo Recomendada (Online-First + Smart Local Cache)

```text
┌────────────────────────────────────────────────────────────────────┐
│  PWA Instalable (Android / iOS / Desktop) — Modo standalone        │
│                                                                    │
│  1. Service Worker ligero (lithub-static-v5):                      │
│     • Cache-First solo para /_next/static/*, iconos, manifest      │
│     • Cache-First para portadas públicas (/catalog/defaults/*)     │
│     • Network-Only para HTML, RSC y /api/* (cero stale shells)     │
│                                                                    │
│  2. Datos de negocio (Online-First):                               │
│     • Única fuente de verdad: REST APIs -> Neon PostgreSQL         │
│     • Sin sync_outbox, sin user_snapshots, sin identidad offline   │
│     • Aviso editorial discreto si navigator.onLine === false       │
│                                                                    │
│  3. Caché Local Inteligente de Binarios (IndexedDB v3):            │
│     • shared_catalog_assets: 2 EPUBs permanentes (SHA-256)         │
│     • user_epub_cache: máx. 2 EPUBs personales por usuario (LRU)   │
│     • ETag / 304 / immutable en navegador para portadas privadas   │
│     • Checkpoint ligero en localStorage para sesión de lectura     │
└────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌────────────────────────────────────────────────────────────────────┐
│  Next.js 15 App Router (Vercel)                                    │
│  • Auth JWT + tokenVersion + CSRF + Ownership estricto             │
│  • REST CRUD (/api/books, /api/collections, /api/notes, etc.)      │
│  • /api/files/[...key] (ETag + 304 + private immutable)            │
└──────────────────────┬───────────────────────┬─────────────────────┘
                       ▼                       ▼
         ┌──────────────────────┐   ┌──────────────────────┐
         │   Neon PostgreSQL    │   │   Cloudflare R2      │
         │  (Metadatos, notas,  │   │  (EPUBs, PDFs y      │
         │   citas, sesiones)   │   │   portadas privadas) │
         └──────────────────────┘   └──────────────────────┘
```

### Hoja de Ruta Sugerida para Phase 7.1 (cuando se autorice)
1. Simplificar `public/sw.js` a `lithub-static-v5` (eliminar `lithub-pages-v1` y `lithub-rsc-v1`, mantener PWA instalable y limpieza automática de cachés viejas en `activate`).
2. Retirar `src/lib/offline/sync-queue.ts`, `src/app/api/sync/push/route.ts`, `src/app/api/sync/pull/route.ts` y `lithub_offline_user_v1` en `src/lib/auth-context.tsx`.
3. Subir `lithub_offline_db` a v3 conservando únicamente `shared_catalog_assets` y `user_epub_cache` (y opcionalmente `user_cover_cache`), eliminando `sync_outbox`, `sync_meta` y `user_snapshots`.
4. Simplificar `src/lib/context.tsx` y `src/components/OfflineSyncBadge.tsx` a un modelo Online-First limpio con mensaje editorial discreto ante falta de conexión.
5. Mantener intactos `epub-cache.ts`, `epub-navigation.ts`, `ETag/304`, `local-reset.ts` y el esquema Prisma sin migraciones destructivas.
6. Como optimización rápida adicional: comprimir `public/catalog/defaults/silence-and-shadow.jpg` (actualmente 2.18 MB) y conectar Cloudflare R2 en la fase de almacenamiento en la nube.
