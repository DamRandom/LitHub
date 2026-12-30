# LITHUB — READING TRACKER, SESSION MANAGEMENT & STATISTICS SYNCHRONIZATION V1

**Date:** 2026-12-29  
**Scope:** End-to-end audit and rebuild of reading session tracking, Smart Reading Activity Check (5m / 30s modal), deduplicated EPUB/PDF/Physical page tracking, midnight-crossing statistics synchronization, Daily Statistics metric centering, and automated verification across all 22 scenarios.

---

## 1. Diagnóstico de los fallos anteriores (Root-Cause Audit)

La auditoría completa desde `BookReaderModal.tsx` hasta `/api/sessions`, Prisma (`ReadingSession`) y `src/lib/statistics.ts` identificó **7 causas raíz** que provocaban que las sesiones reales aparecieran en cero en Estadísticas:

1. **Bloqueo de persistencia por umbral de 60 segundos (`MIN_STREAK_READING_SECONDS`)**: `flushReadingSession` descartaba silenciosamente cualquier sesión con `< 60 s` y `pagesRead === 0`, por lo que lecturas cortas o pruebas de TTS nunca se enviaban a PostgreSQL.
2. **Cálculo erróneo de páginas leídas en EPUB (`currentPage - initialPage`)**:
   - Mientras `epubBook.locations.generate(600)` corría en segundo plano, `location.start.percentage` era `0` o `undefined` y caía en `spine.index / spine.length` (capítulo, no página), dejando `calculatedPage === 1` y `pagesRead === 0` incluso tras pasar varias pantallas.
   - Redondear `pct * 100` a entero cuantizaba libros largos en saltos de varias páginas.
   - Retroceder para releer restaba páginas (`currentPage - initialPage` volvía a `0`).
3. **Condiciones de carrera y pérdidas al cerrar o cambiar de pestaña**: `handleModalClose` invocaba `flushReadingSession(true)` sin cola serializada ni `keepalive: true`, pudiendo abortar la petición en móvil/Safari o disparar `POST /api/sessions` duplicados si un checkpoint de 15 s estaba en vuelo.
4. **Deriva de temporizador basada en ticks de `setInterval`**: Contar ticks de 1 segundo sin usar marcas de tiempo reales (`Date.now()`) provocaba deriva y desajuste al suspender pestañas o bloquear pantalla.
5. **Visualización de `0m` en sesiones sub-minuto**: `formatReadingDuration` devolvía `0m` para cualquier sesión entre `1 s` y `59 s`, ocultando actividad real registrada.
6. **Sesiones que atraviesan la medianoche sin reparto**: `getSessionLocalDateKey` asignaba el 100% del tiempo al día de finalización en lugar de repartirlo entre los días locales abarcados.
7. **Alineación izquierda en tarjetas Daily Statistics**: En `src/components/Stats.tsx`, los valores de `Pages Read` y `Reading Time` carecían de composición vertical centrada (`flex flex-col items-center text-center`).

---

## 2. Arquitectura implementada

### 2.1 Motor centralizado: `src/lib/reading-tracker.ts`
Se creó `ReadingTrackerEngine`, una máquina de estados pura y determinista (`idle` → `active` ↔ `paused_hidden` / `awaiting_confirmation` → `finalized`) con reloj inyectable (`nowFn`) y helpers de recuperación ante fallos (`savePendingSessionCheckpoint`, `loadPendingSessionCheckpoint`, `clearPendingSessionCheckpoint`):
- **Inicio automático**: Al abrir un libro en `BookReaderModal`, la sesión comienza inmediatamente sin botón Play ni interacción extra.
- **Cronometraje real basado en `Date.now()`**: Acumula tiempo activo real con tope de seguridad `MAX_TICK_DELTA_MS` (10 s) para impedir que suspensiones del SO o bloqueos de pantalla se contabilicen como lectura.
- **Visibilidad y bloqueo de pantalla**: `setVisibility(visible, isTtsPlaying)` pausa el conteo cuando `document.visibilityState !== 'visible'`, conserva la misma sesión al volver al primer plano y no genera duplicados.
- **TTS activo**: Mientras `tts.status === 'playing'`, el tiempo sigue acumulándose y se reinicia el contador de inactividad para evitar falsos avisos.

### 2.2 Persistencia serializada y recuperación (`BookReaderModal.tsx` + `context.tsx`)
- **Cola single-flight (`flushQueueRef`)**: Todas las operaciones `POST /api/sessions` y `PUT /api/sessions/[id]` se ejecutan en serie; si hay un `POST` en vuelo al cerrar, el cierre espera el `sessionId` y ejecuta `PUT`, eliminando sesiones duplicadas.
- **Checkpoints cada 15 s + eventos de página**: Persiste inmediatamente en cuanto existe actividad real (`seconds > 0 || pagesRead > 0`), sin el descarte previo de 60 s.
- **Protección ante cierres abruptos**: En `visibilitychange -> hidden`, `pagehide`, `beforeunload` y desmontaje, envía `fetch(..., { keepalive: true })` y guarda un checkpoint en `localStorage` (`lithub_pending_reading_session_v1`).
- **Recuperación automática en `AppProvider` (`src/lib/context.tsx`)**: Al recargar o reconectar, si existe un checkpoint pendiente no reflejado aún en PostgreSQL, lo sincroniza automáticamente (`PUT` si ya existe por `id` o `bookId+startedAt`, `POST` en caso contrario) y limpia el almacenamiento local.

### 2.3 Smart Reading Activity Check (5 min + cuenta atrás de 30 s)
- Tras **5 minutos (`300_000 ms`)** sin actividad significativa (avance/retroceso, interacción en lector o TTS activo), se muestra el modal integrado con la identidad editorial de LitHub:
  - Título: **`Are you still reading?`**
  - Descripción: **`We haven't detected reading activity for a while. Confirm to keep your reading session active.`**
  - Única acción: **`Yes, I'm reading (30)`** (cuenta atrás calculada por tiempo real transcurrido hasta `0`).
- **Confirmación**: Cierra el modal, mantiene la **misma sesión** activa y reinicia la ventana de 5 minutos.
- **Expiración (`0`)**: `finalizeAndCloseReader(true)` ejecuta `tracker.finalize()` de forma idempotente (una sola vez), guarda tiempo, páginas, progreso y `lastCfi`, cierra el lector y redirige a `/dashboard`.

### 2.4 Estrategia de conteo de páginas y deduplicación
Se distingue explícitamente entre posición actual (`currentPage`), ubicaciones visitadas (`visitedLocationKeys`), páginas contabilizadas (`countedLocationKeys` → `pagesRead`) y progreso total del libro (`progress` + `lastCfi`):
- **EPUB**: Usa `location.start.cfi` normalizado (incluso antes de que `epubBook.locations` termine de generarse). La ubicación inicial al abrir (`direction: 'initial'`) se siembra sin sumar página. Cada pantalla nueva al avanzar suma `+1`; retroceder para releer marca la ubicación como visitada/contabilizada (no suma ni duplica al volver a pasar por ella) y mantiene activo el cronómetro.
- **PDF**: Usa el número real de página (`handlePageChange`) con el mismo conjunto deduplicado.
- **Libros físicos**: Nunca inventa páginas por tiempo transcurrido; el usuario registra sus páginas reales mediante `SessionLogger`.

### 2.5 Sincronización centralizada de Estadísticas (`src/lib/statistics.ts`)
- **Fuente única de verdad**: `expandSessionsByLocalDay` deduplica por `session.id` y divide sesiones que cruzan la medianoche (`splitSessionByLocalDay`) distribuyendo segundos y páginas proporcionalmente por solapamiento real de cada día local (método de mayores restos para conservar suma exacta).
- **Vistas sincronizadas**: `computeDailyStats`, `computeMonthlyStats`, `computeAnnualStats`, `computeAllTimeStats` y `computeMonthCalendar` consumen todas `expandSessionsByLocalDay`.
- **Formato de duración**: `formatReadingDuration` muestra `0m` para `0 s`, `${s}s` para `1–59 s`, `${m}m` para `< 1 h` y `${h}h ${m}m` para `>= 1 h`.
- **Alineación visual (Phase 1)**: En `src/components/Stats.tsx`, las métricas de la tarjeta `Daily Statistics` (`Pages Read` y `Reading Time`) usan `flex flex-col items-center text-center` para compartir eje central con cualquier longitud numérica (`0`, `9`, `125`, `1,250`, `0m`, `45s`, `45m`, `2h 15m`).

---

## 3. Cambios de base de datos y APIs

- **Base de datos (Prisma / Neon PostgreSQL)**: No fue necesaria nueva migración destructiva; el modelo `ReadingSession` ya cuenta con `bookId`, `pagesRead`, `durationMinutes`, `durationSeconds`, `date`, `startedAt`, `endedAt`, `usuario` e índices `(usuario, date)`.
- **APIs verificadas**:
  - `POST /api/sessions` y `PUT /api/sessions/[id]`: validan ownership (`usuario`), admiten `seconds`, `minutes`, `pagesRead`, `startedAt`, `endedAt`, y actualizan en sitio sin duplicar registros.
  - `GET /api/sessions`: filtra por `usuario` y rangos (`date`, `month`, `year`, `bookId`).

---

## 4. Archivos modificados y creados

- **Creado:** `src/lib/reading-tracker.ts`
- **Creado:** `tests/reading-tracker.test.ts`
- **Modificado:** `src/components/Stats.tsx`
- **Modificado:** `src/components/reader/BookReaderModal.tsx`
- **Modificado:** `src/lib/context.tsx`
- **Modificado:** `src/lib/statistics.ts`
- **Modificado:** `tests/reading-streak-and-loans.test.ts`

---

## 5. Pruebas realizadas y resultados

- **Suite automatizada (`tests/reading-tracker.test.ts`)**: Cubre los **22 escenarios** exigidos en Phase 7 (inicio automático, avance/retroceso/relectura EPUB/PDF/físico, lectura prolongada en una página, modal a los 5 min, confirmación, cuenta atrás real de 30 s, cierre automático idempotente, cierre manual, cambio de pestaña, bloqueo de pantalla/salto de suspensión, TTS activo > 5 min, persistencia `POST`/`PUT`/`GET`, recuperación sin duplicados, reparto de sesiones a medianoche y consistencia Daily/Monthly/Annual/All-Time/Book Calendar).
- **Validaciones técnicas**:
  - `npx tsc --noEmit`: **PASS** (0 errores)
  - `npm run lint`: **PASS** (0 errores; 0 nuevos warnings)
  - `npm test`: **PASS** (**85/85** tests en 29 suites)
  - `npm run build`: **PASS** (39/39 rutas compiladas, Middleware `34.2 kB`)

---

## 6. Limitaciones conocidas

- **Cierre forzado de proceso (kill del navegador móvil sin `pagehide`)**: Aunque los checkpoints periódicos (15 s), los cambios de página, `visibilitychange`, `keepalive` y la recuperación en `localStorage` minimizan al máximo la pérdida, hasta 14 segundos desde el último checkpoint podrían perderse si el sistema operativo mata la app sin emitir eventos de ciclo de vida.
- **Compatibilidad Safari iOS / Chrome móvil en segundo plano**: El motor usa deltas de `Date.now()` con tope `MAX_TICK_DELTA_MS` y pausa el countdown de 30 s cuando la pestaña está oculta para evitar cierres erróneos en navegadores móviles con throttling agresivo de timers.
