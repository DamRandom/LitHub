# LITHUB — PHASE 7.1: CONTROLLED REMOVAL OF OFFLINE-FIRST IMPLEMENTATION REPORT

**Fecha:** 2026-12-31 (Revisión Final)  
**Fase:** Phase 7.1 — Retirada controlada de Offline-First hacia Online-First  
**Restricciones cumplidas:** Sin conexión a Cloudflare R2; sin cambios de diseño visual; sin funcionalidades nuevas; sin modificar datos de usuarios; sin migraciones destructivas ni cambios en Prisma; sin despliegue a producción; sin borrar datos locales de dispositivos existentes durante esta revisión; Phase 7.2 no iniciada.

---

## 1. Resumen Ejecutivo

LitHub ha completado la transición oficial hacia una arquitectura **Online-First con Caché Local Inteligente** donde **Neon PostgreSQL es la única fuente de verdad** para todos los datos personales (libros, series, notas, citas, sesiones, préstamos, objetivos y planes).

- Se ha retirado de forma limpia toda la infraestructura de escritura offline, cola persistente (`sync_outbox`), snapshots personales (`user_snapshots`), identidad offline (`lithub_offline_user_v1`), checkpoint persistente de sesiones (`lithub_pending_reading_session_v1`), endpoints `/api/sync/*` y cachés HTML/RSC del Service Worker.
- Se han optimizado las escrituras del lector al servidor (debounce de 2.5s para posición/CFI, checkpoint de sesión en memoria cada 30s con filtro de cambios significativos y `keepalive: true` al ocultar/cerrar).
- Se ha auditado y documentado el procedimiento seguro de transición de dispositivos existentes con `sync_outbox` antes de cualquier despliegue.

---

## 2. Archivos Eliminados

| Archivo | Motivo de retirada |
|---|---|
| `src/lib/offline/sync-queue.ts` | Cola persistente `sync_outbox`, `sync_meta`, backoff y `flushSyncOutbox()`. |
| `src/components/OfflineSyncBadge.tsx` | UI exclusiva de sincronización offline (`Offline / Syncing / Synced / Retry`). |
| `src/app/api/sync/push/route.ts` | Endpoint batch de sincronización offline; las mutaciones van directamente a los endpoints REST CRUD. |
| `src/app/api/sync/pull/route.ts` | Endpoint incremental de delta sync; las lecturas van directamente a los endpoints REST del servidor. |
| `tests/phase6-4-offline-sync.test.ts` | Suite específica de `/api/sync/push` y `/api/sync/pull`, sustituida por `tests/phase7-1-online-first.test.ts`. |

---

## 3. Archivos Modificados y Creados

### Modificados
- **`src/lib/offline/db.ts`**:
  - Actualizado a `OFFLINE_DB_VERSION = 3`.
  - Eliminados `STORE_USER_SNAPSHOTS`, `STORE_SYNC_OUTBOX`, `STORE_SYNC_META`, `saveUserSnapshot()` y `loadUserSnapshot()`.
  - `onupgradeneeded` elimina los stores heredados `['user_snapshots', 'sync_outbox', 'sync_meta']` (ver Sección 6 sobre procedimiento seguro previo al despliegue).
  - Conservados `shared_catalog_assets`, `user_epub_cache` y `user_cover_cache` con limpieza por usuario en `clearUserOfflineData()`.
- **`src/lib/reading-tracker.ts`**:
  - Eliminados `PENDING_SESSION_STORAGE_KEY` (`lithub_pending_reading_session_v1`), `PendingSessionCheckpoint`, `savePendingSessionCheckpoint()`, `loadPendingSessionCheckpoint()` y `clearPendingSessionCheckpoint()`.
  - El seguimiento de lectura (`ReadingTrackerEngine`) opera 100% en memoria mientras se lee.
  - `CHECKPOINT_INTERVAL_MS` ajustado de `15s` a **`30s`** para reducir escrituras redundantes en Neon/Vercel.
- **`src/components/reader/BookReaderModal.tsx`**:
  - Eliminadas todas las llamadas a `savePendingSessionCheckpoint()` y `clearPendingSessionCheckpoint()`.
  - Debounce de guardado de posición (`triggerAutoSave` → `PUT /api/books/[id]`) optimizado de `500ms` a **`2500ms`** con clave de deduplicación (`bookId:progress:lastCfi`).
  - `flushReadingSession()` serializado (single-flight) omite escrituras no finales cuando no cambió `pagesRead` y han pasado `< 15s` desde el último guardado en servidor, manteniendo guardado inmediato en cierre (`isFinal: true`) y `fetch(..., { keepalive: true })` al ocultar pestaña / `pagehide` / `beforeunload`.
  - Preservados intactos gestos, navegación por preliminares (`epub-navigation.ts`), TTS, diseño y caché binaria 2+2 (`epub-cache.ts`).
- **`src/lib/context.tsx`**:
  - Eliminados imports y lógica de `sync-queue.ts`, `OfflineSyncBadge`, `loadUserSnapshot`, `saveUserSnapshot`, `loadPendingSessionCheckpoint`, `clearPendingSessionCheckpoint` y listeners automáticos de sincronización.
  - CRUD directo contra `/api/books`, `/api/collections`, `/api/quotes`, `/api/notes`, `/api/sessions` y `/api/loans` manteniendo estados de carga/éxito/error y `precacheDefaultCatalogEpubs()`.
- **`src/lib/use-reading-goals.ts`**:
  - Eliminados `loadUserSnapshot` y `saveUserSnapshot`; lectura directa desde `/api/stats/goals` y `/api/stats/planned-books`.
- **`src/lib/auth-context.tsx`**:
  - Eliminados `OFFLINE_USER_KEY` (`lithub_offline_user_v1`), `cacheOfflineUserIdentity()` y `readOfflineUserIdentity()`.
  - En `checkSession()`, si `/api/auth/me` falla por red, `currentUser` pasa a `null`.
  - Conservados JWT, CSRF, rate limiting, `mustChangePassword`, validación de usuarios activos y purga local en cambio de cuenta / `401` / `logout`.
- **`public/sw.js`**:
  - Actualizado a `STATIC_CACHE = 'lithub-static-v5'` + `CATALOG_CACHE = 'lithub-public-catalog-v1'`.
  - Eliminadas cachés HTML/RSC (`navigate` y `rsc`/`_rsc` van directo a red); bloqueo estricto de `/api/*`, `/uploads/*`, `.epub` y `.pdf`; limpieza automática de cachés heredadas en `activate`; PWA instalable intacta.
- **`tests/offline-cache-and-storage.test.ts`**:
  - Actualizado a SW v5 y autenticación estrictamente online.

### Creados
- **`tests/phase7-1-online-first.test.ts`**: Suite de verificación integral de Phase 7.1 (5 pruebas, incluyendo ausencia de `lithub_pending_reading_session_v1` y verificación de `keepalive: true`).

---

## 4. Auditoría de Persistencia de Lectura (Posición y Sesiones)

| Dato | Fuente de verdad | Mecanismo en Online-First |
|---|---|---|
| **Posición de lectura (`progress`, `lastCfi`, `lastOpenedAt`)** | **PostgreSQL (`Book`)** | Al abrir el lector se usa `currentBook.lastCfi` (servidor). Al pasar página, `triggerAutoSave` acumula cambios en memoria con debounce de **2500 ms** y deduplicación por `bookId:progress:lastCfi` antes de llamar a `PUT /api/books/[id]`. Al ocultar/cerrar se envía `fetch(..., { keepalive: true })`. |
| **Sesiones de lectura (`durationSeconds`, `pagesRead`, `startedAt`, `endedAt`)** | **PostgreSQL (`ReadingSession`)** | `ReadingTrackerEngine` mantiene el cronómetro y páginas leídas únicamente en memoria. Primera persistencia vía `POST /api/sessions` (asigna `sessionId`); actualizaciones sucesivas cada 30s o por cambio significativo de páginas vía `PUT /api/sessions/[id]`; cierre/ocultación vía `keepalive: true`. **Cero polling, cero cola local y cero checkpoint en `localStorage`.** |
| **Residuo histórico `epub_cfi_<id>`** | Secundario (solo fallback de lectura local si `lastCfi` es nulo) | `currentBook.lastCfi` de PostgreSQL tiene siempre prioridad. Se limpia al finalizar libro (`FinishedBooks.tsx`) y en logout/reset (`local-reset.ts`). |

---

## 5. Base de Datos (Prisma / Neon PostgreSQL)

- **Zero migraciones destructivas.**
- No se han eliminado ni alterado modelos ni columnas (`User.dataEpoch`, `User.syncSeq`, `IdempotencyRecord`, `version`, `serverSeq`, `deletedAt` permanecen intactos en `prisma/schema.prisma` y en Neon hasta una fase posterior de limpieza).
- `npx prisma validate` confirmado válido.

---

## 6. Seguridad de la Transición desde la Versión Anterior (`sync_outbox`)

### 6.1. ¿Podían quedar operaciones pendientes en `sync_outbox`?
**Sí**, pero únicamente en dispositivos que hayan ejecutado el despliegue de **Phase 6.4** (IndexedDB v2) y hayan realizado mutaciones estando desconectados sin volver a abrir la app con conexión después.

- Si la versión actualmente desplegada en producción en Vercel es anterior a Phase 6.4 (IndexedDB v1), el almacén `sync_outbox` **ni siquiera existe** en los dispositivos de los usuarios (riesgo = 0).
- Si algún dispositivo ya ejecutó Phase 6.4 offline, `lithub_offline_db` v2 puede contener registros en `sync_outbox` que **se perderían silenciosamente** en el instante en que el navegador abra la versión 3 (`db.deleteObjectStore('sync_outbox')` en `onupgradeneeded`), ya que en Phase 7.1 los endpoints `/api/sync/push` ya no existen.

### 6.2. ¿Qué operaciones podían contener esos registros?
Exclusivamente las 6 mutaciones que `context.tsx` encolaba en Phase 6.4:
1. `book` (`update`): progreso (`progress`), `lastCfi`, `status`, `dateStarted`, `dateFinished`, `favorite` o metadatos editados offline.
2. `note` (`create` / `update`): notas creadas o editadas offline.
3. `quote` (`create`): citas guardadas offline.
4. `session` (`create` / `update`): sesiones de lectura registradas offline.

### 6.3. ¿Existe mecanismo actual para comprobar si la cola estaba vacía?
- En la versión **Phase 6.4** (si estuviera desplegada), `OfflineSyncBadge` muestra el contador de operaciones pendientes (`Offline · N saved locally` o `Sync paused (N pending)`) y ejecuta automáticamente `flushSyncOutbox()` al abrir la app online o al reconectar. Además, en Chrome DevTools (o Remote Debugging de Android) puede inspeccionarse `Application → IndexedDB → lithub_offline_db → sync_outbox` (recuento `0`).
- **En el servidor (Neon)** no existe forma de saber qué hay en el IndexedDB local de un dispositivo desconectado, porque `sync_outbox` reside exclusivamente en el cliente.

### 6.4. Procedimiento Seguro de Transición Antes de Desplegar Phase 7.1
Para garantizar **cero pérdida de datos** en dispositivos existentes (especialmente al ser un entorno privado de pocos usuarios conocidos):

1. **Comprobar qué versión está en producción hoy:**
   - Si producción **nunca** tuvo desplegada Phase 6.4 (es decir, nunca creó `lithub_offline_db` v2 con `sync_outbox`), se puede desplegar Phase 7.1 directamente sin riesgo de pérdida de cola.
2. **Si algún dispositivo SÍ ejecutó Phase 6.4:**
   - **Antes** de desplegar Phase 7.1 a Vercel, abrir LitHub **con conexión a Internet** en cada dispositivo que haya usado Phase 6.4.
   - Esperar a que `OfflineSyncBadge` muestre `Synced` y desaparezca (confirmando que `POST /api/sync/push` vació `sync_outbox` en Neon).
   - Verificar visualmente en la biblioteca/notas/citas/estadísticas tras una recarga que los datos recientes aparecen en el servidor.
   - Solo una vez confirmadas todas las colas vacías, desplegar Phase 7.1 a Vercel.
   - Al abrir la app online tras el despliegue, el Service Worker `lithub-static-v5` purgará `lithub-pages-v1`/`lithub-rsc-v1` y IndexedDB v3 eliminará los stores vacíos `sync_outbox`, `sync_meta` y `user_snapshots`.

---

## 7. Resultados de Validación y Pruebas (Revisión Final)

| Verificación | Comando | Resultado |
|---|---|---|
| **Prisma Schema** | `npx prisma validate` | **PASS** — esquema válido. |
| **TypeScript** | `npx tsc --noEmit` | **PASS** — 0 errores. |
| **ESLint** | `npm run lint` | **PASS** — 0 errores. |
| **Suite de Tests** | `npm test` | **PASS** — **114/114 tests** en 37 suites (0 fallos). |
| **Build de Producción** | `npm run build` | **PASS** — Next.js 15.5.24 (`42/42` páginas estáticas, sin `/api/sync/*`, 0 errores). |

---

## 8. Riesgos y Limitaciones Conocidas

- **Desconexión total:** al ser Online-First, mutaciones sin red devuelven un error claro sin encolarse localmente.
- **Actualización de SW en Android:** requiere una apertura online tras el despliegue para activar `lithub-static-v5` y purgar cachés heredadas.
- **Pendiente para fases posteriores:** conexión de Cloudflare R2, compresión de `public/catalog/defaults/silence-and-shadow.jpg` (2.18 MB) y limpieza eventual del esquema Prisma.
