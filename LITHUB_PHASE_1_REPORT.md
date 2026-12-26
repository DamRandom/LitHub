# LITHUB — PHASE 1: REPORTE DE ESTABILIZACIÓN, SEGURIDAD Y PERSISTENCIA

> **Fecha:** 2026-12-25  
> **Base de referencia:** `LITHUB_PHASE_0_AUDIT.md`  
> **Alcance cumplido:** Estabilización crítica de seguridad (IDOR, XSS, Auth, Middleware), persistencia real en PostgreSQL (sesiones de lectura, progreso, `lastOpenedAt`, `lastCfi`, edición de notas, finalización no destructiva), arquitectura de almacenamiento desacoplada y privada, estabilidad del frontend y suite de pruebas automatizadas. Sin rediseño visual ni ampliación de funcionalidades de Phase 2.

---

## 1. Resumen ejecutivo

Se han resuelto los bloqueadores críticos de seguridad y pérdida de datos identificados en la auditoría de Fase 0 manteniendo total compatibilidad con los datos, cuentas y archivos existentes:

- **Seguridad y aislamiento de usuarios:** Se cerraron las vulnerabilidades IDOR en notas, citas, colecciones (`sagaId`), sesiones y archivos privados; se eliminó el vector de Stored XSS en portadas EPUB validando magic bytes (bloqueo de `.svg`/HTML); se endureció la autenticación (rate limiting en login/registro, contraseña mínima de 8 caracteres para nuevas cuentas/cambios, verificación de contraseña actual al cambiarla, algoritmo `HS256` fijado en JWT, revocación server-side mediante `tokenVersion`, eliminación del secreto estático inseguro) y se añadió `src/middleware.ts` con cabeceras de seguridad HTTP.
- **Persistencia real en PostgreSQL:** Se implementaron los endpoints `/api/sessions` y `/api/sessions/[id]`, `PUT /api/notes/[id]`, persistencia de `lastOpenedAt` y `lastCfi` en `PUT /api/books/[id]`, y se corrigió `POST /api/books/[id]/complete` para que **no elimine el libro ni sus notas/citas/sesiones**.
- **Almacenamiento desacoplado:** Se creó `src/lib/storage/` con proveedor privado local (`.lithub-storage/` fuera de `public/`) servido únicamente vía `GET /api/files/[...key]` con autenticación y verificación de ownership, más proveedor listo para **Vercel Blob** (`BLOB_READ_WRITE_TOKEN`).
- **Estabilidad frontend:** Se corrigió el bucle de redirección del modo invitado, el flush del progreso pendiente al cerrar el lector, el guardado de sesiones/notas/colecciones en `AppContext` y el feedback de error global (`saveError`).
- **Verificación real:** `npx tsc --noEmit` (0 errores), `npm run lint` (0 errores, 3 warnings preexistentes en `BookReaderModal.tsx`), `npm test` (**26/26 tests aprobados**) y `npm run build` (**compilación de producción exitosa**).

---

## 2. Problemas corregidos

| Área | Problema de Phase 0 | Corrección aplicada |
| :--- | :--- | :--- |
| **Seguridad (IDOR)** | `POST /api/notes` y `POST /api/quotes` no validaban propiedad de `bookId`; `GET /api/books/[id]` no filtraba relaciones por `usuario`. | Validación de ownership en `prisma.book.findFirst({ id, usuario })` (`403`) y filtrado `where: { usuario }` en relaciones anidadas. |
| **Seguridad (IDOR)** | `POST /api/books` y `PUT /api/books/[id]` permitían asociar `sagaId` de otro usuario. | Validación de ownership en `prisma.collection.findFirst({ id: sagaId, usuario })` (`403`). |
| **Seguridad (XSS / Upload)** | `/api/upload/extract` usaba `mimeType.split('/')[1]` permitiendo escribir `.svg` ejecutables en `public/uploads/covers/`; sin límites de tamaño ni validación de magic bytes. | Validación estricta de magic bytes para EPUB (ZIP), PDF (`%PDF-`) e imágenes ráster (`JPEG/PNG/WebP/GIF`), bloqueo de SVG/HTML, límites 50 MB (libros) / 5 MB (portadas), y compatibilidad `pdf-parse` v2. |
| **Seguridad (Auth)** | Sin rate limiting, password mín. 4 chars, cambio de contraseña sin contraseña actual, sin revocación de JWT en logout, secreto estático fallback en dev, sin `algorithms: ['HS256']`. | Rate limiter deslizante en login/register (`429` + `Retry-After`), mín. 8 chars, `currentPassword` obligatorio en perfil, `tokenVersion` para revocación real en logout/cambio de password, secreto efímero en dev, `HS256` fijado y `DUMMY_PASSWORD_HASH` anti-timing. |
| **Persistencia (Sesiones)** | Sin `/api/sessions`; `AppContext` reiniciaba `sessions: []` y escribía en `localStorage('lithub_data')` (borrado en carga). | Nuevos endpoints `/api/sessions` y `/api/sessions/[id]` + campos `durationSeconds`, `startedAt`, `endedAt` en Prisma + sincronización en `AppContext`. |
| **Persistencia (Progreso)** | `PUT /api/books/[id]` descartaba `lastOpenedAt`; sin `lastCfi` en BD; debounce de 500ms cancelado al cerrar lector. | `lastOpenedAt` y `lastCfi` validados y persistidos en BD; `flushPendingProgress()` al cerrar o desmontar `BookReaderModal`. |
| **Persistencia (Completar)** | `POST /api/books/[id]/complete` borraba el libro en cascada (destruyendo notas, citas y sesiones). | Actualiza `status: 'finished'`, `progress: 100`, `dateFinished` y `rating` **sin eliminar ningún registro**. |
| **Persistencia (Notas)** | `updateNote` solo mutaba memoria; faltaba `PUT /api/notes/[id]` y `Note.updatedAt`. | Añadido `Note.updatedAt`, `PUT /api/notes/[id]` y conexión real desde `AppContext` (auth e invitado). |
| **Almacenamiento** | Archivos en `public/uploads/` accesibles públicamente y rotos en Vercel (`501`/`500 EROFS`). | Servicio `src/lib/storage/` (`.lithub-storage/` privado en local + `VercelBlobStorageProvider` para Vercel) y endpoint autenticado `GET /api/files/[...key]`. |
| **Estabilidad Frontend** | Bucle de redirección de invitados al pulsar "Sign up"/"Sign In"; `updateCollection`/`deleteCollection` sin rama `isGuest`; mutaciones sin verificar `res.ok` ni feedback de error. | `await logout()` antes de navegar a `/`; ramas `isGuest` completas; comprobación de `res.ok` con rollback y alerta global `saveError`; reemplazo de `alert()` en `AddBookModal`. |

---

## 3. Archivos modificados y creados

### Archivos creados
- `prisma/migrations/20261225_phase1_stabilization/migration.sql` — Migración SQL aditiva segura.
- `src/lib/validation.ts` — Validadores de tipos, URLs seguras, contraseñas, magic bytes y portadas.
- `src/lib/rate-limit.ts` — Limitador de tasa en ventana deslizante para endpoints de autenticación.
- `src/lib/storage/types.ts` — Contratos `StorageProvider` y tipos MIME seguros.
- `src/lib/storage/local-provider.ts` — Almacenamiento privado local fuera de `public/`.
- `src/lib/storage/vercel-blob-provider.ts` — Integración con Vercel Blob vía REST API oficial.
- `src/lib/storage/index.ts` — Fábrica de almacenamiento, sanitización de nombres y helpers de ownership.
- `src/middleware.ts` — Cabeceras de seguridad HTTP y protección de `/profile`.
- `src/app/api/files/[...key]/route.ts` — Servicio autenticado de archivos privados con control de ownership.
- `src/app/api/sessions/route.ts` — `GET` y `POST` de sesiones de lectura.
- `src/app/api/sessions/[id]/route.ts` — `PUT` y `DELETE` de sesiones de lectura.
- `tests/ts-loader.mjs` — Hook ligero de resolución TS/`@/` para `node --test`.
- `tests/validation-and-storage.test.ts` — Pruebas unitarias de archivos, XSS, URLs, passwords, storage privado y rate limit.
- `tests/security-and-persistence.test.ts` — Pruebas de contratos de seguridad IDOR, persistencia y autenticación.

### Archivos modificados
- `prisma/schema.prisma`, `.env.example`, `.gitignore`, `package.json`
- `src/lib/auth-jwt.ts`, `src/lib/context.tsx`, `src/lib/store.ts`, `src/types/user.ts`
- `src/app/api/auth/{login,register,logout,me,profile}/route.ts`
- `src/app/api/books/route.ts`, `src/app/api/books/[id]/route.ts`, `src/app/api/books/[id]/complete/route.ts`
- `src/app/api/collections/route.ts`, `src/app/api/collections/[id]/route.ts`
- `src/app/api/notes/route.ts`, `src/app/api/notes/[id]/route.ts`
- `src/app/api/quotes/route.ts`, `src/app/api/quotes/[id]/route.ts`
- `src/app/api/upload/route.ts`, `src/app/api/upload/extract/route.ts`
- `src/app/dashboard/page.tsx`, `src/app/profile/page.tsx`
- `src/components/Navbar.tsx`, `src/components/AddBookModal.tsx`, `src/components/reader/BookReaderModal.tsx`, `src/components/users/UserDetailsModal.tsx`

---

## 4. Cambios en arquitectura

- **Capa de validación compartida (`src/lib/validation.ts`):** Centraliza validación de payloads, rangos numéricos, URLs permitidas y verificación de magic bytes antes de llegar a Prisma o al almacenamiento.
- **Capa de almacenamiento desacoplada (`src/lib/storage/`):** Separa la lógica de negocio de la persistencia de binarios mediante `StorageProvider`, permitiendo alternar entre `LocalPrivateStorageProvider` (desarrollo) y `VercelBlobStorageProvider` (producción) sin tocar los Route Handlers.
- **Revocación de sesiones stateless-friendly (`tokenVersion`):** Permite invalidar tokens JWT emitidos previamente al cerrar sesión o cambiar contraseña sin requerir infraestructura externa adicional en esta fase.
- **Middleware global (`src/middleware.ts`):** Aplica cabeceras de seguridad estándar (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`) y protege rutas exclusivas de usuarios autenticados (`/profile`).

---

## 5. Cambios en base de datos

En `prisma/schema.prisma` (todos aditivos y compatibles con registros existentes):
- `User`: +`tokenVersion Int @default(0)`
- `Collection`: +`@@index([usuario])`
- `Book`: +`lastCfi String?` y +`@@index([sagaId])`
- `Note`: +`updatedAt DateTime @default(now()) @updatedAt`
- `ReadingSession`: +`durationSeconds Int @default(0)`, +`startedAt DateTime?`, +`endedAt DateTime?`, +`@@index([usuario, date])`

No se eliminó `prisma/lithub.db` ni `prisma/lithub.db.backup` ni ningún dato existente.

---

## 6. Migraciones realizadas

- **Archivo generado:** `prisma/migrations/20261225_phase1_stabilization/migration.sql` (utiliza `ADD COLUMN IF NOT EXISTS` y `CREATE INDEX IF NOT EXISTS`, 100% no destructiva).
- **Cliente Prisma:** `npx prisma generate` ejecutado con éxito (`Prisma Client v6.19.3`).
- **Aplicación contra Neon PostgreSQL:** En el entorno sandbox sin salida de red a Neon (`P1001`), la migración **no pudo aplicarse automáticamente a la base remota**. **Acción pendiente obligatoria antes de usar en producción/dev contra Neon:** ejecutar `npm run migrate:deploy` (o `npx prisma migrate deploy`) desde un entorno con conectividad a `DIRECT_URL`.

---

## 7. Nuevos endpoints

| Endpoint | Métodos | Propósito | Seguridad |
| :--- | :---: | :--- | :--- |
| `/api/sessions` | `GET`, `POST` | Listar sesiones del usuario (opcional `?bookId=`) y registrar sesiones con `minutes`/`seconds`, `pagesRead`, `date`, `startedAt`, `endedAt`. | `getSessionUser()` + ownership de `bookId` (`403`). |
| `/api/sessions/[id]` | `PUT`, `DELETE` | Actualizar duración/páginas/`endedAt` y eliminar una sesión. | `getSessionUser()` + ownership de sesión (`404`). |
| `/api/notes/[id]` | `PUT` (añadido) | Editar texto, página o capítulo de una nota existente persistiendo `updatedAt`. | `getSessionUser()` + ownership de nota (`404`). |
| `/api/files/[...key]` | `GET` | Servir archivos privados (`<usuario>/<books|covers>/<filename>`) con `Content-Security-Policy: default-src 'none'` y `X-Content-Type-Options: nosniff`. | `getSessionUser()` + verificación estricta `parsed.usuario === user.usuario` (`403`). |

---

## 8. Cambios de seguridad

1. **Aislamiento multi-tenant (anti-IDOR):** Verificación explícita en servidor de `bookId` en `/api/notes`, `/api/quotes`, `/api/sessions`, `/api/upload`; verificación de `sagaId` en `POST/PUT /api/books`; filtrado `where: { usuario }` en `GET /api/books/[id]`; y aislamiento de namespace en `GET /api/files/[...key]`.
2. **Protección anti-XSS en uploads y URLs:** Detección de imágenes de portada únicamente por magic bytes (`JPEG`, `PNG`, `WebP`, `GIF`), rechazando `SVG` y HTML; `isSafeUrl()` bloquea `javascript:`, `data:image/svg+xml`, `data:text/html` y URLs relativas de protocolo `//`.
3. **Autenticación reforzada:** Rate limiting en login (10/15min) y registro (5/15min); `HS256` explícito en `signToken`/`verifyToken`; `tokenVersion` para revocación real en logout y cambio de contraseña; verificación de `currentPassword` en `PUT /api/auth/profile`; contraseña mínima de 8 caracteres para nuevas cuentas/cambios (sin romper logins de cuentas existentes); comparación dummy para mitigar enumeración temporal de usuarios; y eliminación del secreto estático hardcoded.

---

## 9. Implementación del almacenamiento

- **Comparativa evaluada:**
  - **Vercel Blob (seleccionado como proveedor cloud primario):** Integración nativa con Vercel, API REST sencilla (implementada sin añadir dependencias externas), cero configuración IAM compleja y compatible con acceso privado vía proxy `/api/files/[...key]`.
  - **Cloudflare R2 / S3:** Excelente opción de bajo costo para gran volumen futuro, pero requiere firma AWS SigV4 y configuración adicional de buckets/políticas; puede añadirse fácilmente implementando `StorageProvider` en `src/lib/storage/`.
- **Cómo funciona hoy:**
  - **Desarrollo local (`STORAGE_PROVIDER=local` o por defecto en dev):** Guarda en `.lithub-storage/<usuario>/<books|covers>/<timestamp>-<hex>-<name>.<ext>` (fuera de `public/`, añadido a `.gitignore`). Solo accesible con sesión válida del propietario mediante `/api/files/<key>`.
  - **Producción (`NODE_ENV=production`):** Usa `VercelBlobStorageProvider` si `BLOB_READ_WRITE_TOKEN` está definido; si falta, devuelve `501` claro explicando la configuración pendiente en lugar de fallar con `500 EROFS`.
  - **Compatibilidad y limpieza:** Los archivos existentes en `public/uploads/` (incluidos los libros de muestra) no fueron eliminados y siguen funcionando. Al borrar un libro (`DELETE /api/books/[id]`) o reemplazar su archivo (`POST /api/upload`), se eliminan automáticamente los archivos privados anteriores del usuario.

---

## 10. Tests ejecutados y resultados

| Comprobación | Comando | Resultado real |
| :--- | :--- | :--- |
| **TypeScript** | `npx tsc --noEmit` | **PASS (Exit code 0)** — 0 errores. |
| **ESLint** | `npm run lint` | **PASS (Exit code 0)** — 0 errores, 3 warnings preexistentes (`react-hooks/exhaustive-deps` en `BookReaderModal.tsx`). |
| **Tests automatizados** | `npm test` (`node --experimental-strip-types --import ./tests/ts-loader.mjs --test tests/*.test.ts`) | **PASS (Exit code 0)** — **26/26 tests aprobados** en 7 suites (`715ms`). |
| **Build de producción** | `npm run build` | **PASS (Exit code 0)** — 25 rutas compiladas y validadas, Middleware `34.2 kB`. |
| **Prisma Migrate Status** | `npx prisma migrate status` | **BLOQUEADO EN SANDBOX** — `P1001` sin acceso de red al host Neon PostgreSQL. |

---

## 11. Variables de entorno nuevas o modificadas (solo nombres y propósito)

Documentadas en `.env.example`:
- `STORAGE_PROVIDER` *(nueva, opcional)*: Selecciona el proveedor de almacenamiento (`local` o `vercel-blob`). En producción requiere almacenamiento externo configurado.
- `BLOB_READ_WRITE_TOKEN` *(nueva, requerida en producción con Vercel Blob)*: Token de acceso de Vercel Blob Store para lectura, escritura y borrado de archivos privados de usuarios.
- `JWT_SECRET` *(existente, requisito reforzado)*: En producción debe estar definida y tener al menos 32 caracteres.

---

## 12. Configuración externa pendiente

La migración a almacenamiento en producción **no debe declararse terminada** hasta completar estos 3 pasos externos:
1. **Aplicar migración Prisma en Neon:** Ejecutar `npx prisma migrate deploy` con acceso a `DIRECT_URL` para añadir las columnas e índices de Phase 1 en PostgreSQL.
2. **Configurar Vercel Blob Store:** Crear/conectar un Blob Store en el proyecto Vercel y definir `STORAGE_PROVIDER=vercel-blob` y `BLOB_READ_WRITE_TOKEN` en las variables de entorno de Vercel.
3. **Purgar `prisma/lithub.db` del historial Git (decisión del propietario):** Verificar su contenido local y, cuando se confirme que no es necesario, des-trackearlo con `git rm --cached prisma/lithub.db` (y rotar credenciales si contuvo datos sensibles).

---

## 13. Problemas que siguen sin resolverse (fuera del alcance de Phase 1)

- **Bugs específicos del lector digital y TTS (corresponden a Phase 2):**
  - Condición de carrera en auto-avance de página TTS (`BookReaderModal.tsx:508`).
  - Bloqueo de navegación en bordes de página EPUB (`currentPage <= 1 / >= totalPages`).
  - Triple registro de eventos táctiles en `BookReaderModal.tsx`.
  - Falta de Tabla de Contenidos (TOC), marcadores, resaltados persistentes (`annotations`), persistencia de tema/fuente y motor `pdfjs-dist` para PDFs en móvil.
- **UX / Biblioteca / Deuda técnica (Phase 3–4):**
  - Catálogo global de búsqueda/filtros, vista de detalle/edición/borrado de colecciones, edición de metadatos de libros, unificación de idioma EN/ES, acciones táctiles (hover-only), código muerto (`auth-store.ts`, `AuthForm.tsx`, `components/users/*`, `bcrypt`, `@react-oauth/google`) y deprecación de `next lint` para Next.js 16.
- **Rate limiting distribuido:** El rate limiter actual es en memoria por instancia; en producción serverless multi-región conviene migrar su almacén a Upstash Redis / Vercel KV.
- **Orfandad temporal en `/api/upload/extract`:** Si un usuario extrae un EPUB en `AddBookModal` y cancela antes de guardar el libro, el archivo queda en su almacenamiento privado hasta limpieza periódica (se recomienda un job de limpieza o extracción sin escritura definitiva hasta confirmar).

---

## 14. Riesgos detectados

- **Despliegue sin ejecutar `prisma migrate deploy`:** Si se despliega el código de Phase 1 antes de aplicar la migración SQL en Neon, las consultas que seleccionan `User.tokenVersion`, `Book.lastCfi`, `Note.updatedAt` o `ReadingSession.durationSeconds` fallarán hasta ejecutar la migración.
- **Advertencia de webpack en `epub2/zipfile.js`:** Dependencia opcional heredada de `epub2` que emite un warning durante `next build` (no bloquea el build ni la extracción en Node).
- **Cambios previos sin commitear en `BookReaderModal.tsx`:** Existían modificaciones locales en `BookReaderModal.tsx` antes de iniciar Phase 1; se preservaron íntegras aplicando solo cambios quirúrgicos adicionales.

---

## 15. Recomendaciones para Phase 2

1. Ejecutar los 2 pasos de despliegue pendientes de Phase 1 (`prisma migrate deploy` en Neon y configurar `BLOB_READ_WRITE_TOKEN` en Vercel) y verificar flujos E2E con dos cuentas reales (Usuario A y Usuario B).
2. Refactorizar `BookReaderModal.tsx` en módulos más pequeños y corregir en bloque los 3 bugs críticos del lector (auto-avance TTS, guardas de borde EPUB y triple listener táctil) + los 3 warnings `exhaustive-deps`.
3. Incorporar Tabla de Contenidos (TOC), marcadores, resaltados persistentes con CFI y persistencia de preferencias de lectura, seguido de `pdfjs-dist` para PDFs móviles.
