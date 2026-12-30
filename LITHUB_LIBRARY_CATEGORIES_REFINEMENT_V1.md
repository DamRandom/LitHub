# LITHUB — Library Dashboard Sections Refinement V1

**Fecha:** 2026-12-29  
**Alcance:** Nuevo estado **`paused`**, rediseño horizontal de **Finished** con **`View all`**, nuevas tarjetas contiguas **Paused Books** y **Books I've Given Up Reading** debajo de Finished en `/dashboard`, y tres páginas completas independientes (`/finished`, `/paused`, `/abandoned`).

---

## 1. Nuevo estado `paused` y compatibilidad con `abandoned`

- **Persistencia sin migración destructiva:** En `prisma/schema.prisma`, `Book.status` es `String @default("unread")` con índices `@@index([status])` y `@@index([usuario, status])`, por lo que incorporar `paused` no requiere alteración de tablas ni migración destructiva, conservando íntegramente todos los registros existentes (`finished`, `reading`, `unread` y `abandoned`).
- **Sistema unificado de 5 estados (`src/lib/validation.ts`, `src/lib/store.ts`, `src/lib/reading-list.ts`):**
  - `unread` (**To Be Read**) → exclusivamente *Want to Read*
  - `reading` (**Reading**) → exclusivamente *Continue Reading* / *Other Books in Progress* / *Currently Reading*
  - `finished` (**Finished**) → exclusivamente *Finished* / `/finished` / *Statistics (Books Read)*
  - `paused` (**Paused**) → exclusivamente *Paused Books* / `/paused`
  - `abandoned` (**Gave Up**) → exclusivamente *Books I've Given Up Reading* / `/abandoned` (conservado sin duplicar ni reinterpretar)
- **Preservación de progreso e historial:** Pasar un libro de `reading → paused` o `reading → abandoned` y luego retomarlo a `reading` conserva intactos `progress`, notas, citas y sesiones históricas (`buildStatusTransitionUpdates`).
- **Selector de edición (`BookDetailModal.tsx`):** `Reading Status` incluye los 5 estados con etiquetas coherentes y guarda mediante `PUT /api/books/[id]`.

---

## 2. Rediseño horizontal de Finished (`src/components/FinishedBooks.tsx`)

- En móvil (`< md`), los libros terminados se presentan en una **fila horizontal deslizable** (`flex gap-3.5 overflow-x-auto no-scrollbar`) mostrando hasta los primeros 8 libros con portadas proporcionadas `2:3` (`106 px`), título en serif y autor debajo.
- En la cabecera aparece la acción discreta **`View all`** enlazando a **`/finished`** siempre que existan libros terminados.
- Pulsar cualquier libro abre **`BookDetailModal`** sin crear fuentes de datos duplicadas.

---

## 3. Tarjetas Paused Books y Books I've Given Up Reading (`src/components/PausedAndAbandonedCards.tsx`)

- Ubicadas directamente debajo de *Finished* en `src/app/dashboard/page.tsx`.
- **Distribución 50/50 en una sola fila en móvil (`grid grid-cols-2 gap-3 sm:gap-4`):**
  - **Primera tarjeta (`Paused Books` → `/paused`):** icono lineal `PauseCircle`, contador real de libros `paused`, marca de agua decorativa de muy baja opacidad en la esquina inferior derecha y superficie completa clicable.
  - **Segunda tarjeta (`Books I've Given Up Reading` → `/abandoned`):** icono lineal `Flag`, contador real de libros `abandoned`, marca de agua sutil y superficie completa clicable.
- Estética editorial cálida de LitHub (`#FFFFFF`, borde `#EAE4DE`, tipografía serif/sans-serif) respetando `hasLoadedData` para no mostrar ceros falsos durante la carga inicial.

---

## 4. Nuevas páginas de listas completas

Implementadas reutilizando un único componente compartido `src/components/StatusBookListPage.tsx` con estados `loading`, `error` (con reintento), `empty` y `loaded`, enlace **`← Library`** (`/dashboard`), contador dinámico, lista completa con portada/título/autor/estado y apertura directa de **`BookDetailModal`** (no el lector):

- **`/finished`** (`src/app/finished/page.tsx`) — *Finished Books*
- **`/paused`** (`src/app/paused/page.tsx`) — *Paused Books*
- **`/abandoned`** (`src/app/abandoned/page.tsx`) — *Books I've Given Up Reading*

---

## 5. Archivos creados / modificados

- `prisma/schema.prisma` (comentario actualizado)
- `src/lib/validation.ts`
- `src/lib/store.ts`
- `src/lib/reading-list.ts`
- `src/components/BookDetailModal.tsx`
- `src/components/FinishedBooks.tsx`
- `src/components/PausedAndAbandonedCards.tsx` (nuevo)
- `src/components/StatusBookListPage.tsx` (nuevo)
- `src/app/dashboard/page.tsx`
- `src/app/finished/page.tsx` (nuevo)
- `src/app/paused/page.tsx` (nuevo)
- `src/app/abandoned/page.tsx` (nuevo)
- `tests/book-status-and-reading-list.test.ts`

---

## 6. Pruebas y validaciones técnicas

| Validación | Resultado | Detalle |
| :--- | :--- | :--- |
| `npx prisma validate` | **PASS** | `The schema at prisma\schema.prisma is valid` |
| `npx tsc --noEmit` | **PASS** | 0 errores |
| `npm run lint` | **PASS** | 0 errores (solo 3 warnings preexistentes en `BookReaderModal.tsx`) |
| `npm test` | **PASS** | **70/70 tests aprobados** en 25 suites (incluye clasificación exclusiva de los 5 estados, `reading → paused → reading` conservando progreso 42% e historial, ownership 404 cross-tenant, contratos de Finished horizontal, tarjetas Paused/Abandoned y páginas `/finished`, `/paused`, `/abandoned`) |
| `npm run build` | **PASS** | **33/33 rutas** compiladas (incluidas `/finished`, `/paused`, `/abandoned`) + Middleware `34.2 kB` |
