# LITHUB — Quotes & Visual Reading Notes Redesign V1

**Fecha:** 2026-12-29  
**Alcance:** Rediseño editorial visual completo de **Your Quotes**, soporte de imágenes opcionales seguras en citas (sin base64 en PostgreSQL), contador atómico de relecturas (`readCount`), nuevas acciones contextuales y eliminación de buscador/filtros intermedios.

---

## 1. Modelo de datos y migración aditiva aplicada en Neon PostgreSQL

- **`prisma/schema.prisma` (`model Quote`):**
  - `imageUrl String? @default("")` — URL privada de la imagen opcional almacenada en el proveedor de almacenamiento.
  - `readCount Int @default(0)` — contador entero de relecturas.
- **Migración aditiva:** `prisma/migrations/20261229_quotes_image_and_read_count/migration.sql`
  - `ALTER TABLE "Quote" ADD COLUMN IF NOT EXISTS "imageUrl" TEXT DEFAULT '';`
  - `ALTER TABLE "Quote" ADD COLUMN IF NOT EXISTS "readCount" INTEGER NOT NULL DEFAULT 0;`
  - **Aplicada en Neon PostgreSQL** mediante `npx prisma migrate deploy` sin pérdida de datos; todas las citas existentes conservan compatibilidad plena (`imageUrl = ''`, `readCount = 0`).

---

## 2. Gestión segura de imágenes y endpoints

- **Categoría privada `quotes` (`src/lib/storage/types.ts`, `src/lib/storage/index.ts`):**
  - Almacena cada imagen bajo `{usuario}/quotes/{filename}` y la sirve mediante `/api/files/{usuario}/quotes/{filename}` con verificación estricta de ownership.
- **Nuevo endpoint `POST /api/quotes/upload` (`src/app/api/quotes/upload/route.ts`):**
  - Autenticación obligatoria (`401` si no hay sesión).
  - Límite de tamaño de 5 MB (`MAX_COVER_FILE_BYTES`, `413` si se supera).
  - Validación de MIME real mediante **magic bytes** (`detectSafeCoverImage`: acepta JPEG, PNG, WebP y GIF; rechaza SVG, HTML y ejecutables con `400`).
  - Almacenamiento persistente en `getStorageProvider()` (nunca base64 en PostgreSQL).
- **`POST /api/quotes` y `PUT / DELETE /api/quotes/[id]`:**
  - Validan `isSafeUrl`, `isOwnedPrivateOrPublicUrl` y rechazan explícitamente `data:` base64.
  - `PUT /api/quotes/[id]` con `{ action: 'increment_read' }` ejecuta incremento atómico (`readCount: { increment: 1 }`).
  - `PUT /api/quotes/[id]` con `{ action: 'reset_read' }` reinicia `readCount = 0` sin tocar texto, imagen, libro ni fecha.
  - Al sustituir/quitar una imagen en edición o al eliminar una cita, se elimina el archivo privado anterior con `deleteOwnedPrivateFile` sin afectar al libro asociado.

---

## 3. Rediseño de Your Quotes (`src/components/Quotes.tsx`) y formularios (`src/components/QuotesList.tsx`)

- **Eliminados buscador y filtros:** Retirados completamente el buscador, los filtros *All* / *Favorites* y cualquier control intermedio o botón flotante. Debajo de **`Your Quotes`** + **`Collection of your favorite excerpts & reflections`** comienza directamente el feed editorial.
- **Orden visual de cada entrada:**
  1. **Información del libro + fecha:** Portada pequeña (`2:3`), título, autor (y página si existe) y fecha de creación (`MMM d, yyyy`).
  2. **Imagen opcional:** Renderizada a ancho completo de la entrada con esquinas redondeadas discretas y proporción natural (`object-contain`), únicamente cuando existe imagen (sin caja vacía cuando no la hay).
  3. **Texto completo:** Tipografía serif editorial (`18–19 px`, interlineado `1.68`, `whitespace-pre-wrap`), sin truncamiento ni puntos suspensivos.
  4. **Barra de acciones discreta debajo del texto:**
     - **Mark as Read** (`Check` + contador discreto `readCount` + feedback visual)
     - **Favorite** (`Heart` toggle)
     - **Copy** (`Copy` → copia exclusivamente `quote.text` al portapapeles con confirmación temporal *Copied*)
     - **Menú de tres puntos (`MoreHorizontal`)**:
       1. **`Edit quote`** (edición de texto e imagen opcional con vista previa, reemplazo y eliminación)
       2. **`Reset read count`** (con confirmación previa)
       3. **`Delete quote`** (con confirmación previa y limpieza de imagen)
- **`QuotesList.tsx` (detalles del libro):** Ampliados los formularios de creación y edición con selector opcional de imagen, vista previa, reemplazo y borrado mediante `src/lib/quote-image-upload.ts`.
- **Responsive:** En móvil el feed ocupa el ancho limpio con divisores finos sin desbordamiento horizontal; en escritorio se centra en una columna editorial `max-w-2xl` para mantener lectura cómoda y proporciones equilibradas de las imágenes.

---

## 4. Archivos creados / modificados

- `prisma/schema.prisma`
- `prisma/migrations/20261229_quotes_image_and_read_count/migration.sql` (nuevo)
- `src/lib/store.ts`
- `src/lib/storage/types.ts`
- `src/lib/storage/index.ts`
- `src/lib/quote-image-upload.ts` (nuevo)
- `src/lib/context.tsx`
- `src/app/api/quotes/upload/route.ts` (nuevo)
- `src/app/api/quotes/route.ts`
- `src/app/api/quotes/[id]/route.ts`
- `src/components/Quotes.tsx`
- `src/components/QuotesList.tsx`
- `tests/mocks/prisma-mock.ts`
- `tests/quotes-visual-notes.test.ts` (nuevo)

---

## 5. Resultados de pruebas y validaciones

| Validación | Resultado | Detalle |
| :--- | :--- | :--- |
| `npx prisma migrate deploy` | **PASS** | Migración `20261229_quotes_image_and_read_count` aplicada en Neon PostgreSQL |
| `npx prisma validate` | **PASS** | `The schema at prisma\schema.prisma is valid` |
| `npx tsc --noEmit` | **PASS** | 0 errores |
| `npm run lint` | **PASS** | 0 errores (solo 3 warnings preexistentes en `BookReaderModal.tsx`) |
| `npm test` | **PASS** | **70/70 tests aprobados** en 25 suites (incluye subida segura de imágenes, rechazo SVG/base64, `increment_read` atómico, `reset_read`, aislamiento entre usuarios, limpieza de archivos al editar/borrar y contratos UI) |
| `npm run build` | **PASS** | **30/30 rutas** compiladas (incluida `/api/quotes/upload`) + Middleware `34.2 kB` |
