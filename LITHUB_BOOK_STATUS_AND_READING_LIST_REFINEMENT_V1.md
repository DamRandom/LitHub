# LITHUB — Book Status Editing & Other Books in Progress Refinement V1

**Fecha:** 2026-12-29  
**Alcance:** Selector de estado de lectura en el formulario de edición de libros, rediseño editorial sin tarjetas de **Other Books in Progress** (con límite de 3 libros en Dashboard) y nueva pantalla dedicada **Currently Reading** (`/reading`).  
**Sin cambios en:** Esquema de base de datos ni migraciones (el modelo existente ya soporta todos los estados y campos necesarios).

---

## 1. Edición de Reading Status en `BookDetailModal.tsx`

- **Campo añadido:** Selector **`Reading Status`** (`id="edit-book-status"`) dentro de la sección *Organization* del formulario de edición, precargado con el estado actual del libro (`currentBook.status`) y utilizando exclusivamente los valores persistidos existentes:
  - `unread` → **Want to Read**
  - `reading` → **Reading**
  - `finished` → **Finished**
  - *(Si un libro histórico estuviese en `abandoned`, se conserva visible para no perder el valor).*
- **Reglas de consistencia (`src/lib/reading-list.ts` — `buildStatusTransitionUpdates` y `src/app/api/books/[id]/route.ts`):**
  - **Cambios diff-only:** Si solo se modifica el estado de lectura, no se sobrescriben título, autor, sinopsis, colección, etiquetas, páginas, editorial, ISBN, idioma ni portada.
  - **Al pasar a `Finished` (`finished`):** Se actualiza `status = 'finished'`, `progress = 100` y `dateFinished` (fecha local si no existía), tanto en cliente como respaldado en el servidor (`PUT /api/books/[id]`), sin eliminar el libro ni sus citas, notas o sesiones. Aparece automáticamente en *Finished* y se contabiliza en *Statistics*.
  - **Al pasar a `Want to Read` (`unread`):** Se actualiza `status = 'unread'`, retirándolo de los listados de libros en progreso y mostrándolo en *Want to Read*.
  - **Al pasar a `Reading` (`reading`):** Se actualiza `status = 'reading'`, se establece `dateStarted` / `lastOpenedAt` si faltaban para reflejarlo de inmediato en progreso y se conserva el progreso existente válido.

---

## 2. Rediseño de Other Books in Progress (`src/components/ContinueReading.tsx`)

- **Eliminadas las tarjetas individuales con bordes** y el contenedor `.lithub-card` exterior: los libros se muestran directamente sobre el fondo editorial de la sección separados mediante divisores horizontales sutiles (`divide-y divide-[#EAE4DE]`).
- **Encabezado conservado:** **`Other Books in Progress`** + subtítulo **`Tap any book to resume reading`**.
- **Cada fila presenta:** Portada pequeña `2:3` a la izquierda (`44×66 px`), título en tipografía serif editorial, autor debajo, barra de progreso espresso + porcentaje y chevron discreto a la derecha. Tocar la fila abre el lector (`openReader`).
- **Límite determinista de 3 libros (`getOtherBooksInProgress` en `src/lib/reading-list.ts`):**
  - Filtra estrictamente `status === 'reading'`, excluye el libro destacado y ordena determinísticamente por `lastOpenedAt` / `updatedAt` / `dateStarted` más reciente (con desempate por título e `id`).
  - `0` libros → no se renderiza la sección.
  - `1–3` libros → se muestran todos sin mostrar *View all*.
  - `> 3` libros → se muestran los 3 más recientes y debajo aparece la acción **`View all books`** enlazando a `/reading`.
- Se ajustó además `BooksToReadLater.tsx` para filtrar estrictamente `b.status === 'unread'`, evitando duplicar libros en estado `reading` entre *Currently Reading* y *Want to Read*.

---

## 3. Nueva pantalla dedicada: Currently Reading (`src/app/reading/page.tsx`)

- Ruta independiente **`/reading`** accesible desde **`View all books`**, coherente con la identidad visual editorial de LitHub (sin Navbar superior móvil, `MobileBottomNav` fija abajo, Navbar desktop conservada).
- Incluye enlace **`← Library`** (`/dashboard`), encabezado **`Currently Reading`** con contador dinámico y gestión completa de estados `loading` / `error` / `empty` / `success`.
- Muestra **todos** los libros actualmente en estado `reading` sin límite de 3, usando el mismo listado editorial limpio con divisores sutiles (`divide-y divide-[#EAE4DE]`), permitiendo abrir cualquier libro directamente en el lector.

---

## 4. Archivos creados / modificados

- `src/lib/reading-list.ts` (nuevo)
- `src/app/reading/page.tsx` (nuevo)
- `src/components/BookDetailModal.tsx`
- `src/app/api/books/[id]/route.ts`
- `src/components/ContinueReading.tsx`
- `src/components/BooksToReadLater.tsx`
- `tests/book-status-and-reading-list.test.ts` (nuevo)

---

## 5. Resultados de pruebas y validaciones

| Validación | Resultado | Detalle |
| :--- | :--- | :--- |
| `npx tsc --noEmit` | **PASS** | 0 errores |
| `npm run lint` | **PASS** | 0 errores (solo 3 warnings preexistentes en `BookReaderModal.tsx`) |
| `npm test` | **PASS** | **67/67 tests aprobados** en 23 suites (5 nuevos tests en `tests/book-status-and-reading-list.test.ts`: transiciones diff-only, persistencia HTTP `Want to Read → Reading → Finished` con 100% y preservación de notas/citas/sesiones, límite de 3 libros, `View all` solo con >3 y contratos UI) |
| `npm run build` | **PASS** | **29/29 rutas** compiladas (incluida `/reading` `3.16 kB`) + Middleware `34.2 kB` |

> *Nota visual:* Al no estar habilitado Chrome Remote Debugging (`DevToolsActivePort`) en este entorno local, la revisión responsive móvil/desktop se realizó sobre el marcado, breakpoints y compilación de producción.
