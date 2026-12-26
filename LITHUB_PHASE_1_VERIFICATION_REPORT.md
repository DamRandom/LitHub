# LITHUB — PHASE 1 VERIFICATION REPORT

> **Fecha de verificación:** 2026-12-26  
> **Alcance:** Auditoría independiente de solo lectura sobre los cambios implementados en Phase 1 (`git status`, 16+ Route Handlers, `prisma/schema.prisma`, migración SQL, `src/lib/storage/*`, `src/lib/validation.ts`, `src/lib/auth-jwt.ts`, `src/lib/rate-limit.ts`, `src/middleware.ts`, frontend modificado y los 26 tests).  
> **Restricciones cumplidas:** No se modificó código, configuraciones, tests ni base de datos; no se ejecutaron migraciones ni se configuraron servicios externos.

### Leyenda de clasificación
- **`VERIFIED`**: Implementado correctamente y comprobado en código/ejecución.
- **`CRITICAL`** | **`HIGH`** | **`MEDIUM`** | **`LOW`**: Severidad de problemas, riesgos o regresiones detectadas.

---

## 1. Resumen ejecutivo

La implementación de Phase 1 **existe realmente en el código**, compila sin errores (`npx tsc --noEmit` = 0 errores, `npm run lint` = 0 errores, `npm run build` = exit 0) y resuelve las vulnerabilidades críticas de seguridad y pérdida de datos de Phase 0 (IDOR en notas/citas/colecciones/sesiones/archivos, Stored XSS en portadas EPUB, eliminación destructiva al completar libros, ausencia de `/api/sessions` y `PUT /api/notes/[id]`, y bucle de modo invitado).

No obstante, esta auditoría independiente detectó **brechas reales y 1 regresión funcional** que impiden aprobar Phase 1 sin condiciones:

1. **Cobertura real de tests insuficiente en rutas API (`HIGH`):** De los 26 tests, **0 ejecutan realmente los Route Handlers HTTP en runtime**; 14 son aserciones estáticas por regex sobre texto fuente (`readFileSync`), mientras los otros 12 son unitarios reales sobre helpers (`validation`, `rate-limit`, `LocalPrivateStorageProvider`).
2. **Privacidad en `VercelBlobStorageProvider` (`HIGH` para producción):** Usa `'x-add-random-suffix': '0'` con la API estándar de Vercel Blob (pública por defecto si el store no es privado), dejando blobs potencialmente accesibles en `*.public.blob.vercel-storage.com` con rutas menos opacas, y `get()`/`delete()` dependen de `list?prefix=...&limit=1`.
3. **Regresión en modo invitado al subir EPUB/PDF (`MEDIUM`):** `AddBookModal.tsx:223-227` ahora aborta el guardado si `POST /api/upload` responde `!res.ok` (`401` en invitado), impidiendo a usuarios invitados añadir un archivo local con fallback.
4. **Inconsistencias menores y condiciones de carrera (`MEDIUM` / `LOW`):** `page.tsx:149` aún valida contraseña mínima de 4 chars frente a los 8 del backend; `handlePageHide`/`beforeunload` en `BookReaderModal.tsx:852` no hace flush de `pendingProgressSaveRef`; `FinishedBooks.tsx:16-24` no limpia `lastCfi` al releer; y la migración Prisma aún no se ha desplegado sobre Neon.

**Veredicto final:** **`APPROVED WITH CONDITIONS`** (ver Sección 11).

---

## 2. Correcciones verificadas (`VERIFIED`)

| Área | Corrección verificada en código | Evidencia | Clasificación |
| :--- | :--- | :--- | :---: |
| **IDOR — Notas y Citas** | `POST /api/notes` y `POST /api/quotes` comprueban `prisma.book.findFirst({ where: { id: bookId, usuario: user.usuario } })` devolviendo `403`. `PUT`/`DELETE` en `[id]` filtran por `{ id, usuario }`. | `src/app/api/notes/route.ts:62-71`, `src/app/api/quotes/route.ts:45-54`, `notes/[id]/route.ts:28`, `quotes/[id]/route.ts:26` | `VERIFIED` |
| **IDOR — Colecciones (`sagaId`)** | `POST /api/books` y `PUT /api/books/[id]` verifican ownership de `sagaId` en `prisma.collection.findFirst({ where: { id: sagaId, usuario } })` (`403`). | `src/app/api/books/route.ts:82-98`, `src/app/api/books/[id]/route.ts:86-103` | `VERIFIED` |
| **IDOR — Consultas anidadas** | `GET /api/books/[id]` filtra explícitamente `quotes`, `notes` y `sessions` con `where: { usuario: user.usuario }`. | `src/app/api/books/[id]/route.ts:29-31` | `VERIFIED` |
| **IDOR — Sesiones** | `POST /api/sessions` verifica ownership del libro (`403`); `GET` filtra por `usuario`; `PUT`/`DELETE /api/sessions/[id]` verifican ownership de la sesión (`404`). | `src/app/api/sessions/route.ts:39,81-91`, `sessions/[id]/route.ts:43,129` | `VERIFIED` |
| **IDOR — Archivos privados** | `GET /api/files/[...key]` exige `getSessionUser()` (`401`), valida 3 segmentos sin `..` (`400`) y exige `parsed.usuario === user.usuario` (`403`) con `CSP: default-src 'none'` y `nosniff`. | `src/app/api/files/[...key]/route.ts:18-48`, `src/lib/storage/index.ts:35-53` | `VERIFIED` |
| **XSS / Magic bytes / Tamaño** | `validateBookMagicBytes` verifica firmas binarias ZIP (EPUB) y `%PDF-` (PDF); `detectSafeCoverImage` solo acepta JPEG/PNG/WebP/GIF por magic bytes (bloquea SVG y HTML); límites 50 MB (libros) / 5 MB (portadas); `isSafeUrl` bloquea `javascript:`, `data:image/svg+xml`, `data:text/html` y `//`. | `src/lib/validation.ts:1-202`, `src/app/api/upload/route.ts:33-69`, `upload/extract/route.ts:76-83,187-212` | `VERIFIED` |
| **Auth — JWT, Revocación y `currentPassword`** | `HS256` fijado en `signToken`/`verifyToken`; sin secreto estático hardcoded; `tokenVersion` revoca tokens en `logout` y en cambio de contraseña; `PUT /api/auth/profile` exige y verifica `currentPassword` con `comparePassword`; `DUMMY_PASSWORD_HASH` mitiga timing en login. | `src/lib/auth-jwt.ts:7-105`, `auth/logout/route.ts:11-14`, `auth/profile/route.ts:104-127`, `auth/login/route.ts:48-55` | `VERIFIED` |
| **Persistencia — Completar libro** | `POST /api/books/[id]/complete` actualiza `status: 'finished'`, `progress: 100`, `dateFinished` y `rating` **sin eliminar** el libro ni sus notas/citas/sesiones. | `src/app/api/books/[id]/complete/route.ts:52-63` | `VERIFIED` |
| **Persistencia — `lastOpenedAt`, `lastCfi`, `PUT /api/notes/[id]`** | `PUT /api/books/[id]` persiste `lastOpenedAt`, `lastCfi`, `isbn`, `publisher`, `language`; `PUT /api/notes/[id]` persiste edición y `updatedAt`; `AppContext` carga `/api/sessions` y llama a APIs reales con rollback + alerta `saveError`. | `api/books/[id]/route.ts:170-200`, `api/notes/[id]/route.ts:11-83`, `src/lib/context.tsx:108-126,480-660` | `VERIFIED` |
| **Modo invitado — Bucle de redirección** | "Sign up" (`dashboard/page.tsx`) y "Sign In" (`Navbar.tsx`) ejecutan `await logout()` antes de navegar a `/`, rompiendo el bucle infinito. | `src/app/dashboard/page.tsx:21-24,61`, `src/components/Navbar.tsx:64-69,225-232` | `VERIFIED` |
| **Compilación y análisis estático** | `npx tsc --noEmit` (0 errores), `npm run lint` (0 errores, 3 warnings preexistentes), `npm run build` (exit 0). | Ejecutados y verificados en esta auditoría | `VERIFIED` |

---

## 3. Problemas que siguen presentes

| Hallazgo | Detalle técnico | Severidad |
| :--- | :--- | :---: |
| **Migración SQL sin aplicar en Neon** | `prisma/migrations/20261225_phase1_stabilization/migration.sql` existe, pero no se ha ejecutado contra Neon PostgreSQL (sin conectividad en sandbox). Desplegar código antes de migrar romperá consultas Prisma. | `HIGH` |
| **`prisma/lithub.db` sigue rastreado en Git** | Conservado por regla de no borrar archivos históricos sin revisión, pero sigue presente en el árbol versionado. | `HIGH` |
| **Rate limiter en memoria y spoofing de `x-forwarded-for`** | `src/lib/rate-limit.ts` almacena contadores en `Map` por proceso (se reinicia en cold starts serverless / no se comparte entre instancias) y toma la primera IP de `x-forwarded-for`, que fuera de un proxy de confianza (como Vercel) puede falsificarse para evadir el límite. | `MEDIUM` |
| **Middleware solo comprueba presencia de cookie** | `src/middleware.ts:11-16` redirige `/profile` si falta la cookie `lithub_session_token`, pero no verifica firma ni expiración del JWT en el Edge (delegado a `/api/auth/me` y Route Handlers). Una cookie manipulada entra a `/profile` hasta que el cliente recibe `401`. | `LOW` |
| **Login case-sensitive frente a registro case-insensitive** | `register/route.ts:86-93` bloquea duplicados `mode: 'insensitive'`, pero `login/route.ts:43-45` sigue usando `findUnique({ where: { usuario: cleanUsername } })` exacto. | `LOW` |
| **Archivos huérfanos en `/api/upload/extract`** | Si el usuario extrae un EPUB en `AddBookModal` y cancela sin guardar, el binario y la portada ya escritos en almacenamiento privado no se eliminan. | `LOW` |

---

## 4. Vulnerabilidades encontradas (análisis de elusión)

1. **Exposición potencial de URLs en `VercelBlobStorageProvider` (`HIGH`):**
   - `src/lib/storage/vercel-blob-provider.ts:35` envía `'x-add-random-suffix': '0'`. En Vercel Blob estándar (stores públicos), cualquier archivo subido recibe una URL accesible públicamente en `*.public.blob.vercel-storage.com` sin autenticación. Reducir la entropía desactivando el sufijo aleatorio de Vercel Blob y almacenar en un store público **debilita el requisito de acceso privado** en producción.
2. **Inyección de referencia `/api/files/<otroUsuario>/...` en `coverImage`/`fileUrl` (`LOW` — contenida):**
   - `isSafeUrl()` (`src/lib/validation.ts:62-84`) permite cualquier ruta relativa `/...`, incluyendo `/api/files/userB/books/x.epub`. **Análisis de elusión:** aunque Usuario A guarde esa URL en su libro, al intentar leerla `GET /api/files/[...key]` devuelve `403 Forbidden`, y al borrar el libro `deleteOwnedPrivateFile()` (`src/lib/storage/index.ts:86`) exige `key.startsWith(usuario + '/')`, por lo que **no puede leer ni borrar archivos de Usuario B**. Aun así, conviene restringir en `POST/PUT /api/books` que cualquier URL `/api/files/...` pertenezca al usuario autenticado.
3. **Evasión de rate limiting mediante `X-Forwarded-For` en entornos no-Vercel (`MEDIUM`):**
   - `src/lib/rate-limit.ts:21-25` usa `forwarded.split(',')[0]`. En despliegues detrás de proxies que anexan la IP real al final (o en entornos sin proxy que limpie la cabecera), un atacante puede rotar `X-Forwarded-For` en cada intento de login/registro.
4. **Sin rate limiting en `PUT /api/auth/profile` (`LOW`):**
   - Ahora que `profile` verifica `currentPassword`, un atacante con cookie robada podría intentar fuerza bruta sobre `currentPassword` sin límite de tasa en ese endpoint.

---

## 5. Problemas de persistencia, concurrencia y sincronización

1. **Pérdida de progreso en cierre abrupto de pestaña (`MEDIUM`):**
   - `BookReaderModal.tsx:852-854` (`handlePageHide` / `beforeunload`) solo ejecuta `flushReadingSessionRef.current?.(false)`, **no llama a `flushPendingProgress()`** ni usa `fetch(..., { keepalive: true })`. Si el usuario pasa página y cierra la pestaña antes de los 500ms de debounce, el último `progress` y `lastCfi` se pierden.
2. **Conflicto de `lastCfi` al releer un libro terminado (`MEDIUM`):**
   - `FinishedBooks.tsx:16-24` (`handleReread`) actualiza `status: 'reading', progress: 0` pero **no limpia `lastCfi: null`** ni `localStorage.removeItem('epub_cfi_' + book.id)`. Como `BookReaderModal.tsx:1425` prioriza `currentBook.lastCfi`, al releer el libro reabre en la última página en vez de la primera.
3. **Eliminación de colección vs estado cliente y caché (`LOW`):**
   - En PostgreSQL, `Book.sagaId` tiene `onDelete: SetNull` (consistente con `context.tsx:377`, que pone `sagaId: null`). Al borrar un libro (`DELETE /api/books/[id]`), Prisma borra en cascada `Quote`, `Note` y `ReadingSession` y `context.tsx:266-271` también los filtra en memoria. **Sin inconsistencia detectada en borrados.**
4. **Concurrencia en sesiones activas del lector (`LOW`):**
   - `BookReaderModal.tsx:730-750`: si `flushReadingSession(false)` se dispara cada 15s y la primera petición `POST /api/sessions` tarda más de 15s (red lenta), `activeSessionIdRef.current` seguiría `null` en el siguiente tick, pudiendo crear dos registros `ReadingSession` duplicados para la misma sesión.
5. **Rollback optimista parcial en `AppContext` (`LOW`):**
   - Si dos mutaciones rápidas ocurren en paralelo y la primera falla llamando a `await refresh()`, el estado de la segunda puede sobreescribirse brevemente hasta la siguiente sincronización.

---

## 6. Riesgos de migración y base de datos

Análisis de `prisma/schema.prisma` y `prisma/migrations/20261225_phase1_stabilization/migration.sql`:

- **Seguridad sobre Neon existente (`VERIFIED`):** Todas las sentencias son estrictamente **aditivas e idempotentes** (`ADD COLUMN IF NOT EXISTS` con valores `DEFAULT` o `NULL`, y `CREATE INDEX IF NOT EXISTS`). No hay `DROP`, `ALTER TYPE` destructivo ni `NOT NULL` sin `DEFAULT`. **Es segura para ejecutarse sobre una base Neon con datos reales sin pérdida de registros.**
- **Compatibilidad con registros anteriores (`VERIFIED`):**
  - Usuarios previos obtienen `tokenVersion = 0`, compatible con tokens JWT emitidos antes de Phase 1 (`decoded.tokenVersion ?? 0 === user.tokenVersion`).
  - Libros previos obtienen `lastCfi = NULL` (fallback a `localStorage` o porcentaje).
  - Notas previas obtienen `updatedAt = CURRENT_TIMESTAMP`.
  - Sesiones previas obtienen `durationSeconds = 0` y `serializeSession` calcula `s.durationSeconds > 0 ? s.durationSeconds : s.durationMinutes * 60`.
- **Riesgo operativo de despliegue (`HIGH`):** Si el código de Phase 1 se despliega en Vercel **antes** de aplicar la migración en Neon, todas las rutas que leen `User.tokenVersion`, `Book.lastCfi`, `Note.updatedAt` o `ReadingSession.durationSeconds` fallarán con error de columna inexistente (`P2022`).
- **Qué falta exactamente para desplegarla:**
  1. Desde un entorno con acceso a red a Neon (o en el pipeline CI/CD), ejecutar `npx prisma migrate deploy` (usa `DIRECT_URL`).
  2. Verificar con `npx prisma migrate status` que `20261225_phase1_stabilization` figure como aplicada.
  3. Opcionalmente actualizar `vercel.json` `buildCommand` a `prisma generate && prisma migrate deploy && next build` para futuros despliegues.

---

## 7. Riesgos de almacenamiento

| Aspecto | Estado | Análisis detallado |
| :--- | :---: | :--- |
| **`LocalPrivateStorageProvider`** | `VERIFIED` | Almacena fuera de `public/` en `.lithub-storage/<usuario>/<category>/<filename>`, validando `resolved.startsWith(baseResolved + path.sep)` contra path traversal y devolviendo `null` en `ENOENT`. Ignorado en `.gitignore`. |
| **API `/api/files/[...key]`** | `VERIFIED` | Exige autenticación (`401`), 3 segmentos alfanuméricos sin `..` (`400`), ownership exacto `parsed.usuario === user.usuario` (`403`), `404` si no existe, `501` si falta storage en prod, y cabeceras `CSP: default-src 'none'` + `nosniff`. |
| **Referencias existentes (`/uploads/...`)** | `VERIFIED` | Los archivos actuales en `public/uploads/` no fueron movidos ni borrados; siguen funcionando sin pérdida de datos y `deleteOwnedPrivateFile` nunca toca rutas fuera de `/api/files/`. |
| **Falta de variables de entorno en prod** | `VERIFIED` | `getStorageProvider()` lanza `StorageNotConfiguredError`, capturado en `/api/upload`, `/api/upload/extract` y `/api/files/[...key]` devolviendo `501` limpio en lugar de `500 EROFS`. |
| **`VercelBlobStorageProvider` — Privacidad y `list?limit=1`** | `HIGH` | (1) `x-add-random-suffix: 0` en un Vercel Blob store público expone URLs públicas sin auth; (2) `get()`/`delete()` buscan el blob vía `GET ?prefix=${key}&limit=1`, que puede fallar si existiera otro blob cuyo pathname comience con el mismo prefijo (aunque improbable con timestamp+hex, es un patrón frágil comparado con guardar la URL/ID exacta o usar S3/R2 por clave directa). |

---

## 8. Cobertura real de tests (Auditoría de los 26 tests)

### Clasificación exacta de los 26 tests (`npm test`)

| Archivo | Suite / Tests | Cantidad | Tipo real | ¿Ejecuta rutas API? |
| :--- | :--- | :---: | :--- | :---: |
| `tests/validation-and-storage.test.ts` | File & XSS Validation (magic bytes, SVG/HTML, `isSafeUrl`) | 5 | **Unitario + Seguridad** | No (helpers `src/lib/validation.ts`) |
| `tests/validation-and-storage.test.ts` | Passwords, Numbers, Tags | 3 | **Unitario** | No (helpers `src/lib/validation.ts`) |
| `tests/validation-and-storage.test.ts` | Private Storage & Ownership Isolation (`LocalPrivateStorageProvider` real en `os.tmpdir()`) | 3 | **Integración ligera (FS) + Seguridad** | No (proveedor y helpers `src/lib/storage/*`) |
| `tests/validation-and-storage.test.ts` | Auth Rate Limiting (`checkRateLimit`) | 1 | **Unitario + Seguridad** | No (helper `src/lib/rate-limit.ts`) |
| `tests/security-and-persistence.test.ts` | Security Contracts (IDOR) | 7 | **Contrato estático (regex sobre código fuente)** | **NO** |
| `tests/security-and-persistence.test.ts` | Persistence Contracts | 4 | **Contrato estático (regex sobre código fuente)** | **NO** |
| `tests/security-and-persistence.test.ts` | Auth Contracts | 3 | **Contrato estático (regex sobre código fuente)** | **NO** |

- **Totales:** 9 unitarios reales, 3 de integración FS real, **14 contratos estáticos (regex)**, **0 pruebas de integración HTTP reales contra los Route Handlers**, **0 pruebas contra PostgreSQL/Prisma**.
- **Respuesta directa:** **NO se están probando realmente las rutas API en runtime**, únicamente funciones auxiliares (`validation`, `storage`, `rate-limit`) y patrones de texto en el código de las rutas.
- **Escenarios críticos NO cubiertos (`HIGH`):**
  - Llamada real a `POST /api/notes`, `POST /api/quotes`, `POST/PUT /api/books`, `GET /api/files/[...key]` con sesión de Usuario A intentando operar sobre recursos de Usuario B.
  - Flujo real `login -> logout -> reutilizar token revocado (401)` y `profile password change -> token antiguo rechazado`.
  - Flujo real `POST /api/sessions -> GET /api/sessions -> PUT -> DELETE` y `POST /api/books/[id]/complete` verificando que `Book`, `Note`, `Quote` y `ReadingSession` permanecen en BD.
  - Subida real de archivos >50 MB (`413`), extensión spoofed (`400`) y EPUB con portada SVG en `/api/upload/extract`.

---

## 9. Regresiones detectadas

| Componente / Flujo | Estado | Hallazgo | Severidad |
| :--- | :---: | :--- | :---: |
| **`AddBookModal.tsx` (Modo Invitado + EPUB/PDF)** | **REGRESIÓN** | En `AddBookModal.tsx:218-227`, si un invitado arrastra un EPUB/PDF, `/api/upload/extract` devuelve `401` (cayendo al fallback de nombre) y luego al guardar llama a `/api/upload` (`401`) y **ahora aborta el submit** con error en lugar de permitir guardar el libro en modo invitado como antes. | `MEDIUM` |
| **`src/app/page.tsx` (Registro)** | **INCONSISTENCIA** | `page.tsx:149-150` sigue validando `password.length < 4` en cliente mientras el backend `POST /api/auth/register` ahora exige mínimo `8` caracteres (genera `400` inesperado para contraseñas de 4–7 chars). | `MEDIUM` |
| **`FinishedBooks.tsx` (Releer)** | **INTERACCIÓN** | `handleReread` (`L16-24`) resetea `progress: 0` pero no limpia `lastCfi` en BD ni `epub_cfi_*` en `localStorage`; ahora que `BookReaderModal` lee `currentBook.lastCfi` desde BD, el libro reabre al final. | `MEDIUM` |
| **`context.tsx`** | `VERIFIED` | Sin regresiones funcionales en libros, notas, citas, colecciones, sesiones ni estadísticas; añade `isGuest` a `updateCollection`/`deleteCollection` y rollback + alerta `saveError`. | `VERIFIED` |
| **`BookReaderModal.tsx`** | `VERIFIED` (con caveat `pagehide`) | Lectura, auto-save y cierre por botón conservan progreso y `lastCfi`; único punto débil es cierre abrupto de pestaña (`beforeunload`/`pagehide`). | `LOW` |
| **`SessionLogger.tsx` & `Stats.tsx`** | `VERIFIED` | Compatibles con la nueva forma serializada de `/api/sessions` (`minutes`, `seconds`, `pagesRead`, `date`, `startedAt`, `endedAt`); las estadísticas ahora sobreviven a recargas (una vez aplicada la migración). | `VERIFIED` |
| **`Navbar.tsx` & `Dashboard`** | `VERIFIED` | Bucle de invitado corregido; sin regresiones de navegación. | `VERIFIED` |
| **`UserDetailsModal.tsx`** | `VERIFIED` | Manejo seguro de `user.fechaRegistro || user.createdAt || Date.now()` sin romper tipos ni renderizado. | `VERIFIED` |

---

## 10. Configuración externa pendiente

1. **Base de datos Neon PostgreSQL:** Ejecutar `npx prisma migrate deploy` contra `DIRECT_URL` antes de desplegar el código de Phase 1.
2. **Almacenamiento en producción:** Definir estrategia final de privacidad en cloud (decidir entre **Cloudflare R2 / S3 privado con URLs firmadas** vs ajustar `VercelBlobStorageProvider` para alta entropía/store privado) y configurar las variables de entorno correspondientes en Vercel.
3. **Higiene Git (`prisma/lithub.db`):** Revisar el contenido histórico de `prisma/lithub.db` y retirarlo del índice Git (`git rm --cached prisma/lithub.db`).

---

## 11. Veredicto final

### **Veredicto explícito: `APPROVED WITH CONDITIONS`**

**Justificación:**  
El trabajo de Phase 1 es técnicamente sólido en su arquitectura, cierra los vectores críticos de IDOR/XSS/borrado destructivo de libros, añade la persistencia real de sesiones y notas, y compila limpiamente (`tsc`, `eslint`, `next build`). **No es `NOT APPROVED`** porque no hay brechas IDOR activas ni rotura general del sistema; **no es `APPROVED` pleno** porque antes de dar Phase 1 por cerrada para producción o construir Phase 2 encima deben resolverse estas condiciones acotadas:

1. **Condición 1 (Regresión funcional):** Corregir `AddBookModal.tsx` para no bloquear el alta de libros en modo invitado cuando `/api/upload` responde `401`, y alinear la validación cliente de contraseña en `src/app/page.tsx:149` a 8 caracteres.
2. **Condición 2 (Tests reales de rutas API):** Sustituir o complementar los 14 tests estáticos de regex en `tests/security-and-persistence.test.ts` con pruebas de integración que invoquen realmente los Route Handlers críticos (IDOR Usuario A vs B, `complete` no destructivo, `/api/sessions` CRUD y `/api/files` ownership).
3. **Condición 3 (Producción — Storage y Migración):** Revisar `VercelBlobStorageProvider` (privacidad real / eliminar `x-add-random-suffix: 0` o adoptar R2/S3 privado) y ejecutar `npx prisma migrate deploy` en Neon antes del despliegue.
4. **Condición 4 (Menor, recomendada):** Añadir flush de `pendingProgressSaveRef` en `pagehide` (`BookReaderModal.tsx`) y limpiar `lastCfi: null` en `FinishedBooks.tsx:handleReread`.
