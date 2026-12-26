# LITHUB — PHASE 1 FINAL CLOSURE + PWA INSTALLATION REPORT

> **Fecha:** 2026-12-26  
> **Alcance:** Cierre definitivo de todas las condiciones de Phase 1 (seguridad, persistencia, almacenamiento privado S3/R2, rate limiting distribuido, migración real en Neon PostgreSQL, limpieza Git de SQLite, pruebas HTTP runtime) + implementación completa de Lithub como Progressive Web App (PWA) instalable con privacidad estricta.  
> **Restricciones cumplidas:** No se inició Phase 2, no se rediseñó la aplicación, no se eliminaron datos ni archivos históricos locales y no se almacenan libros ni datos privados en cachés del Service Worker.

---

## 1. Resumen ejecutivo

Phase 1 queda técnicamente cerrada y Lithub queda preparado como **PWA instalable** en Android, iOS y escritorio:

- **Condiciones de Phase 1 resueltas:**
  - Corregida la regresión del modo invitado en `AddBookModal.tsx` (EPUB/PDF operan localmente vía `URL.createObjectURL` sin disparar `401` al servidor).
  - Alineada la contraseña mínima de registro a **8 caracteres** en `src/app/page.tsx` y el backend.
  - Reforzado el guardado de progreso en `BookReaderModal.tsx` (`pagehide`/`beforeunload` con `keepalive: true`, deduplicación por clave y secuencia monotónica contra sobrescritura) y limpieza de `lastCfi` + `epub_cfi_${book.id}` al releer en `FinishedBooks.tsx`.
  - Reemplazado `VercelBlobStorageProvider` (que tenía riesgo de URLs públicas y búsqueda por prefijo) por **`S3PrivateStorageProvider`** (AWS SigV4 sobre bucket privado Cloudflare R2 / AWS S3 con claves exactas y cero URLs públicas).
  - Actualizado `src/lib/rate-limit.ts` con soporte distribuido **Upstash Redis REST**, extracción segura de IP (`x-vercel-forwarded-for` prioritario) y protección aplicada también a `PUT /api/auth/profile`.
  - **Migración `20261225_phase1_stabilization` aplicada y verificada en Neon PostgreSQL** (`Database schema is up to date!`).
  - **`prisma/lithub.db` retirado del seguimiento de Git** (`git rm --cached prisma/lithub.db`) conservando el archivo local y su backup intactos.
  - Añadidas **pruebas reales de integración HTTP runtime** (`tests/api-integration.test.ts`) ejecutando los Route Handlers de Auth, IDOR, Sesiones, Completado y Archivos/Uploads (**33/33 tests aprobados**).
- **PWA implementada:** `src/app/manifest.ts`, 4 iconos PNG editoriales propios de Lithub (`192`, `512`, `512 maskable`, `180 apple-touch`), metadatos `Viewport`/`appleWebApp` y safe-areas iOS en `layout.tsx`/`globals.css`, Service Worker estricto en privacidad (`public/sw.js`), instalación Android/Desktop (`beforeinstallprompt`), guía de 4 pasos para Safari iOS y actualizaciones controladas que **nunca interrumpen una sesión de lectura activa**.

---

## 2. Correcciones finales de seguridad

1. **Almacenamiento privado real (`S3PrivateStorageProvider`):** Eliminado `vercel-blob-provider.ts` (y `'x-add-random-suffix': '0'` / `list?prefix=...&limit=1`). Los archivos en la nube usan buckets 100% privados (Cloudflare R2 / AWS S3) firmados con AWS SigV4 y accedidos exclusivamente vía `GET /api/files/[...key]` tras autenticación y verificación de ownership.
2. **Validación adicional de URLs privadas en libros:** `isOwnedPrivateOrPublicUrl()` en `POST /api/books` y `PUT /api/books/[id]` impide que Usuario A guarde una referencia `/api/files/userB/...` en sus libros.
3. **Rate limiting distribuido y anti-spoofing:** `src/lib/rate-limit.ts` prioriza `x-vercel-forwarded-for` y `cf-connecting-ip`, soporta Upstash Redis REST (`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`) para instancias serverless y ahora protege también `PUT /api/auth/profile` (10 req / 15 min por usuario+IP).
4. **Contraste de validación de contraseñas:** `src/app/page.tsx:149` alineado a mínimo 8 caracteres antes de enviar la petición.
5. **Higiene Git:** `prisma/lithub.db` retirado del índice Git con `git rm --cached prisma/lithub.db`.

---

## 3. Correcciones funcionales

- **Modo invitado (`src/components/AddBookModal.tsx`):** Cuando `isGuest === true`, al importar un `.epub` o `.pdf` el archivo nunca se sube al servidor; se extraen título/autor localmente y se genera un `URL.createObjectURL(file)` para lectura local inmediata, evitando el error `401` al guardar. El flujo autenticado permanece intacto.
- **Relectura de libros terminados (`src/components/FinishedBooks.tsx`):** `handleReread` ahora hace `await updateBook` con `{ status: 'reading', progress: 0, lastCfi: null, lastOpenedAt, dateStarted }`, elimina `epub_cfi_${book.id}` de `localStorage` y pasa el libro actualizado a `openReader(...)`, conservando notas, citas e historial de sesiones.
- **Registro (`src/app/page.tsx`):** Validación cliente de mínimo 8 caracteres sincronizada con `POST /api/auth/register`.

---

## 4. Cambios de persistencia

- **`BookReaderModal.tsx`:**
  - `progressSaveSeqRef` (secuencia monotónica) evita que respuestas lentas sobrescriban progreso más reciente.
  - `lastFlushedProgressKeyRef` evita peticiones `PUT` duplicadas para el mismo `(bookId, progress, lastCfi)`.
  - `flushPendingProgress(true)` se dispara en `visibilitychange (hidden)`, `pagehide` y `beforeunload` utilizando `fetch(..., { keepalive: true })`.
  - `sessionFlushInFlightRef` evita crear registros duplicados de `ReadingSession` si el tick de 15s coincide con una petición lenta.
- **Limitación documentada de cierres abruptos:** Aunque `fetch(..., { keepalive: true })` sobrevive a cierres normales de pestaña y recargas, los navegadores (especialmente iOS Safari en terminación forzada de proceso o pérdida total de conectividad) pueden abortar peticiones en vuelo si el SO mata la app inmediatamente; en esos casos `localStorage('epub_cfi_<id>')` actúa como respaldo local hasta la siguiente sincronización.

---

## 5. Arquitectura de almacenamiento

- **Alternativa elegida:** **Almacenamiento privado compatible con S3 (Cloudflare R2 recomendado / AWS S3)** frente a Vercel Blob público.
- **Justificación técnica:**
  - Buckets 100% privados (cero URLs públicas permanentes ni protección basada solo en "URL difícil de adivinar").
  - Operaciones `PUT`, `GET` y `DELETE` por clave exacta (`<usuario>/<books|covers>/<timestamp>-<6bytes>-<safeName>.<ext>`) sin búsquedas ambiguas por prefijo.
  - Implementado con `crypto` nativo de Node.js (AWS SigV4, cero dependencias externas) y sin tarifas de egress en Cloudflare R2.
- **Compatibilidad:** En desarrollo local continúa usando `LocalPrivateStorageProvider` (`.lithub-storage/` fuera de `public/`). Los archivos locales heredados en `public/uploads/` no fueron movidos ni borrados y siguen funcionando.
- **Estado de producción:** Integración lista en código (`src/lib/storage/s3-provider.ts`), pero **no se declara activa la privacidad cloud en producción** hasta que se configuren las credenciales del bucket R2/S3 en Vercel (ver §16).

---

## 6. Migración Neon y estado real

Ejecución verificada directamente contra `ep-late-darkness-b52roc51.c-7.us-east-2.aws.neon.tech` (`neondb`):

1. `npx prisma migrate status` previo confirmó 2 migraciones encontradas y `20261225_phase1_stabilization` pendiente.
2. `npx prisma migrate deploy` ejecutado con éxito:
   - `Applying migration 20261225_phase1_stabilization`
   - `All migrations have been successfully applied.`
3. `npx prisma migrate status` posterior confirmó:
   - **`Database schema is up to date!`**

No se utilizó `prisma db push` ni se ejecutaron operaciones destructivas.

---

## 7. Cambios en Git y SQLite

- Inspección de `prisma/lithub.db`, `prisma/lithub.db.backup` y `prisma/migrate-data.mjs`: ninguna parte de `src/` ni de `prisma/schema.prisma` usa SQLite; son archivos históricos de la migración previa a Neon PostgreSQL.
- Ejecutado `git rm --cached prisma/lithub.db`: el archivo fue retirado del seguimiento de Git para evitar futuros commits de la BD local, **conservando intactos tanto `prisma/lithub.db` como `prisma/lithub.db.backup` y `prisma/migrate-data.mjs` en disco local**.

---

## 8. Pruebas de integración HTTP

Creado `tests/api-integration.test.ts` junto con el harness aislado (`tests/mocks/{next-headers,next-server,prisma-mock}.ts`), que ejecuta en runtime los **Route Handlers reales** (sin tocar producción):
- **Auth & Revocación:** registro (rechaza <8 chars, crea con `201`), `/api/auth/me` (`200`), `logout` revoca token (`tokenVersion`), reutilizar token antiguo -> `401`, cambio de contraseña exige `currentPassword` (incorrecta -> `401`, correcta -> `200` + rotación de token y revocación del anterior -> `401`).
- **Seguridad IDOR (Usuario A vs Usuario B):** libros (`GET`/`PUT`/`DELETE` -> `404`), colecciones (`PUT`/`DELETE` -> `404` y `sagaId` ajeno en `POST /api/books` -> `403`), notas (`POST` en libro ajeno -> `403`, `PUT`/`DELETE` -> `404`), citas (`POST` en libro ajeno -> `403`, `PUT`/`DELETE` -> `404`), listado `GET /api/books` aislado.
- **Sesiones y finalización no destructiva:** CRUD completo de `/api/sessions` y `/api/sessions/[id]`, bloqueo cross-tenant (`403`/`404`), persistencia de `lastCfi` y `lastOpenedAt`, y `POST /api/books/[id]/complete` verificando que el libro pasa a `finished`/`100%` conservando notas, citas y sesiones.
- **Archivos privados y uploads:** rechazo de `.svg` (`400`), rechazo de `.epub` spoofed con `<script>` (`400`), rechazo de archivo >50 MB (`413`), subida válida de EPUB (ZIP) -> `/api/files/<user>/books/...`, lectura del propietario (`200` + `nosniff`), bloqueo a otro usuario (`403`) y bloqueo no autenticado (`401`).

---

## 9. Resultados de tests

Comando ejecutado: `npm test` (`node --experimental-strip-types --import ./tests/ts-loader.mjs --test tests/*.test.ts`)

- **Resultado real:** **PASS — 33/33 tests aprobados en 12 suites** (`6.5s`, 0 fallos):
  - `tests/api-integration.test.ts`: 4 suites de integración HTTP runtime (Auth, IDOR, Sesiones+Completado, Uploads+Archivos).
  - `tests/pwa.test.ts`: 3 pruebas de Manifest, cabeceras PNG de los 4 iconos y reglas de privacidad del Service Worker.
  - `tests/validation-and-storage.test.ts`: 12 pruebas unitarias/FS (magic bytes, XSS, passwords, bounds, storage local, rate limit).
  - `tests/security-and-persistence.test.ts`: 14 pruebas de contrato estático.

---

## 10. TypeScript, ESLint y build

| Verificación | Comando | Resultado real |
| :--- | :--- | :--- |
| **TypeScript** | `npx tsc --noEmit` | **PASS (Exit 0)** — 0 errores. |
| **ESLint** | `npm run lint` | **PASS (Exit 0)** — 0 errores; únicamente los 3 warnings preexistentes `react-hooks/exhaustive-deps` en `BookReaderModal.tsx`. |
| **Tests** | `npm test` | **PASS (Exit 0)** — **33/33 aprobados** (12 suites). |
| **Build Producción** | `npm run build` | **PASS (Exit 0)** — 26 rutas compiladas (incl. `/manifest.webmanifest`), Middleware `34.2 kB`. |

---

## 11. Implementación PWA

- **Identidad visual propia:** Iconos editoriales generados específicamente para Lithub (libro abierto blanco + marcapáginas ámbar `#f59e0b` sobre tinta oscura `#14171a`), coherentes con la paleta de Lithub.
- **Instalación Android / Desktop (`PWAManager.tsx`):** Captura `beforeinstallprompt`, muestra aviso discreto instalable, invoca `prompt()`, gestiona `userChoice` y oculta al dispararse `appinstalled` o en `display-mode: standalone`.
- **Instalación iOS Safari (`PWAManager.tsx`):** Detecta Safari en iOS fuera de `navigator.standalone` y ofrece modal con los 4 pasos exactos (Safari → Compartir → Añadir a pantalla de inicio → Confirmar).
- **Actualizaciones seguras durante lectura:** `PWAManager` lee `activeReaderBook` de `useApp()`. Si el usuario está leyendo, **difiere cualquier banner de actualización** hasta que cierre el lector; cuando el usuario acepta actualizar, envía `{ type: 'SKIP_WAITING' }` al worker en espera y recarga una única vez en `controllerchange`.
- **Safe areas y experiencia standalone:** `viewportFit: 'cover'` en `layout.tsx` y `.pwa-safe-area` (`env(safe-area-inset-*)`) + `overscroll-behavior-y: contain` en `globals.css`.

---

## 12. Archivos creados y modificados

### Creados en esta fase de cierre + PWA
- `src/lib/storage/s3-provider.ts` — Proveedor privado S3/R2 con AWS SigV4.
- `src/app/manifest.ts` — Web App Manifest Next.js (`/manifest.webmanifest`).
- `public/sw.js` — Service Worker estricto en privacidad.
- `public/icons/{icon-192.png,icon-512.png,icon-512-maskable.png,apple-touch-icon.png}` — Iconos PWA de Lithub.
- `src/components/pwa/PWAManager.tsx` — Registro SW, actualizaciones controladas e instalación Android/iOS.
- `tests/api-integration.test.ts`, `tests/pwa.test.ts`, `tests/mocks/{next-headers,next-server,prisma-mock}.ts` — Pruebas HTTP runtime y PWA.
- `LITHUB_PHASE_1_FINAL_REPORT.md` — Este informe.

### Modificados / Eliminados
- Modificados: `.env.example`, `src/lib/storage/index.ts`, `src/lib/rate-limit.ts`, `src/lib/sample-books.ts`, `src/app/api/auth/{login,register,profile}/route.ts`, `src/app/api/books/route.ts`, `src/app/api/books/[id]/route.ts`, `src/app/page.tsx`, `src/app/layout.tsx`, `src/styles/globals.css`, `src/components/AddBookModal.tsx`, `src/components/FinishedBooks.tsx`, `src/components/reader/BookReaderModal.tsx`, `tests/ts-loader.mjs`, `tests/validation-and-storage.test.ts`.
- Eliminado del código: `src/lib/storage/vercel-blob-provider.ts`.
- Retirado de Git (conservado en disco): `prisma/lithub.db`.

---

## 13. Manifest y Service Worker

- **Manifest (`/manifest.webmanifest` vía `src/app/manifest.ts`):** `name: "Lithub"`, `short_name: "Lithub"`, `description: "Biblioteca personal y lector digital."`, `start_url: "/"`, `scope: "/"`, `display: "standalone"`, `orientation: "portrait"`, `background_color: "#ffffff"`, `theme_color: "#14171a"`, iconos `192x192`, `512x512` y `512x512 maskable`.
- **Service Worker (`public/sw.js`):**
  - Versión de caché: `lithub-static-v1` con purga automática de cachés antiguos en `activate` y `clients.claim()`.
  - **Privacidad garantizada:** Nunca intercepta ni cachea `/api/*`, `/uploads/*`, `/sample_books/*`, `.epub`, `.pdf`, peticiones con `Authorization`, métodos distintos de `GET` ni documentos HTML de navegación (`mode === 'navigate'`). Solo cachea assets estáticos públicos (`/_next/static/`, `/icons/`, `/logo/`, `/manifest.webmanifest`).

---

## 14. Compatibilidad Android, iOS y escritorio

- **Android (Chrome / Edge):** Compatible con instalación nativa vía `beforeinstallprompt`, modo `standalone`, icono maskable `512x512` y detección `appinstalled`.
- **iOS (Safari):** Compatible mediante `appleWebApp` (`capable`, `statusBarStyle`, `apple-touch-icon.png` `180x180`), `viewportFit: 'cover'`, safe-area CSS y guía interactiva de 4 pasos que se oculta automáticamente en `navigator.standalone`.
- **Escritorio (Chrome / Edge):** Compatible con instalación PWA desde barra de direcciones y botón de instalación cuando `beforeinstallprompt` está disponible.

---

## 15. Pruebas de instalación realizadas

- **Verificado automáticamente en este entorno:**
  - Compilación real de `/manifest.webmanifest` en `next build`.
  - Integridad binaria PNG de los 4 iconos (`192`, `512`, `512 maskable`, `180`) e inspección visual de `public/icons/icon-512.png`.
  - Reglas de exclusión de privacidad y ciclo `SKIP_WAITING`/`clients.claim` en `public/sw.js` (`tests/pwa.test.ts`).
- **Requiere verificación manual en dispositivos físicos / HTTPS en producción:**
  - No se pudo ejecutar Lighthouse ni el prompt real de Chrome en este entorno (Chrome Remote Debugging no habilitado y `beforeinstallprompt`/Safari Add to Home Screen requieren HTTPS real en Android y un iPhone/iPad físico con Safari).

---

## 16. Configuración externa pendiente

1. **Bucket privado de almacenamiento en producción (Cloudflare R2 o AWS S3):** Crear bucket **privado** (sin acceso público) y configurar en Vercel las variables documentadas en `.env.example`:
   - `STORAGE_PROVIDER` (`"r2"` o `"s3"`)
   - `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`
2. **Rate limiting distribuido (opcional pero recomendado en producción):** Configurar `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN` en Vercel.
3. **Verificación PWA en dispositivo físico:** Tras desplegar en HTTPS (Vercel), probar instalación en Chrome Android, Safari iOS y auditoría Lighthouse PWA.

---

## 17. Riesgos restantes

- **Sin credenciales R2/S3 en Vercel:** Hasta configurar las variables de §16, `/api/upload`, `/api/upload/extract` y `/api/files/[...key]` devolverán `501` en producción (comportamiento seguro y explícito).
- **Sin Upstash Redis en Vercel:** El rate limiting cae al fallback en memoria por instancia serverless (efectivo en instancias calientes, pero no compartido globalmente).
- **Cierre forzado de app móvil durante lectura:** `fetch(..., { keepalive: true })` cubre cierres normales de pestaña, pero un cierre forzado del proceso por el SO antes de enviar el paquete puede depender del respaldo local `epub_cfi_<id>`.
- **Items propios de Phase 2 (no tocados intencionadamente):** Bugs del lector EPUB/TTS (auto-avance TTS, bordes de página EPUB, triple touch, TOC, marcadores, resaltados persistentes, `pdfjs-dist`) y los 3 warnings preexistentes `exhaustive-deps` en `BookReaderModal.tsx`.
