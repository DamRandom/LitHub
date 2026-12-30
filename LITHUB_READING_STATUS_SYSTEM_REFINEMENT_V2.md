# LITHUB — Reading Status System & Book Details Navigation V2

**Fecha:** 2026-12-29  
**Alcance:** Navegación desde **Other Books in Progress** hacia el modal completo de detalles del libro y unificación del sistema definitivo de cuatro estados de lectura (**To Be Read**, **Reading**, **Finished**, **Gave Up**) con clasificación estricta por sección y preservación total del historial.

---

## 1. Sistema definitivo de cuatro estados y compatibilidad PostgreSQL

### Auditoría de `prisma/schema.prisma` y datos reales en Neon PostgreSQL
Al inspeccionar `prisma/schema.prisma` (`Book.status String @default("unread")`) y ejecutar una consulta `groupBy` de solo lectura sobre la base de datos Neon PostgreSQL:
- `finished`: **2 libros**
- `reading`: **4 libros**
- Cero registros con estados obsoletos o inconsistentes.

### Mapeo unificado sin romper compatibilidad
El esquema, los índices (`@@index([status])`, `@@index([usuario, status])`) y la validación (`VALID_BOOK_STATUSES` en `src/lib/validation.ts`) ya soportan los cuatro estados exactos, por lo que **no fue necesaria ninguna migración destructiva ni alteración de columnas**:

| Estado interno en PostgreSQL | Equivalente conceptual | Etiqueta visible en UI | Significado |
| :--- | :--- | :--- | :--- |
| `unread` | `TO_BE_READ` | **To Be Read** | Libro pendiente de comenzar |
| `reading` | `READING` | **Reading** | Libro actualmente en lectura |
| `finished` | `FINISHED` | **Finished** | Libro terminado (`progress = 100%`) |
| `abandoned` | `GAVE_UP` | **Gave Up** | Libro abandonado (conservado en biblioteca e historial, excluido de secciones activas/terminados) |

- Definidos de forma centralizada en `src/lib/reading-list.ts` (`BOOK_STATUS_LABELS`, `EDITABLE_BOOK_STATUS_OPTIONS`, `getBookStatusLabel`, `classifyLibraryBooks`).
- Expuestos los cuatro estados en el selector **`Reading Status`** de `BookDetailModal.tsx` (formulario Edit) y en las etiquetas visibles de `BookDetailModal.tsx` y `Collections.tsx`.

---

## 2. Clasificación estricta de secciones de Library y Statistics

El campo `book.status` es la única fuente de verdad (no se usa el porcentaje de progreso para inferir estado):

| Sección | Componente / Ruta | Estados admitidos |
| :--- | :--- | :--- |
| **Want to Read** | `BooksToReadLater.tsx` | Exclusivamente `unread` (**To Be Read**) |
| **Other Books in Progress** | `ContinueReading.tsx` | Exclusivamente `reading` (**Reading**), máx. 3 |
| **Currently Reading** | `src/app/reading/page.tsx` | Exclusivamente `reading` (**Reading**), sin límite |
| **Finished** | `FinishedBooks.tsx` | Exclusivamente `finished` (**Finished**) |
| **Statistics — Books Read** | `Stats.tsx` | Exclusivamente `finished` (**Finished**) con `dateFinished` en el año seleccionado |
| **Reading Streak** | `src/lib/reading-streak.ts` | Exclusivamente sesiones de lectura válidas (`>= 60s` o `>= 1` página) |

- Los libros en **`Gave Up`** (`abandoned`) no aparecen en *Want to Read*, *Other Books in Progress*, *Currently Reading* ni *Finished*, no incrementan *Books Read* ni *Finished Books*, y permanecen guardados en la biblioteca con sus notas, citas y sesiones accesibles desde colecciones o detalles.

---

## 3. Navegación desde Other Books in Progress y acciones de lectura

- **Other Books in Progress (`src/components/ContinueReading.tsx`):**
  - Pulsar la fila o la flecha derecha (`ChevronRight`) ahora ejecuta `setSelectedBook(other)` y abre el modal completo existente **`BookDetailModal`** (portada, título, saga, autor, sinopsis, progreso, estado, metadatos, pestañas *Info / Notes / Quotes / Sessions*, *Edit*, *Delete* y botón principal de lectura), sin abrir directamente `BookReaderModal`.
  - El botón **`Continue`** de la tarjeta principal hero permanece intacto.
- **Botón principal de lectura dentro de `BookDetailModal.tsx`:**
  - `Reading` → **`Continue`**
  - `To Be Read` / `Finished` / `Gave Up` → **`Read`**
  - Al pulsar **`Read`** sobre un libro que no estaba en `reading`, `handleStartOrContinueReading()` persiste la transición a `reading` (`buildStatusTransitionUpdates`) conservando intactas todas las notas, citas y sesiones previas, y abre el lector.

---

## 4. Archivos modificados

- `src/lib/reading-list.ts`
- `src/components/ContinueReading.tsx`
- `src/components/BookDetailModal.tsx`
- `src/components/Collections.tsx`
- `tests/book-status-and-reading-list.test.ts`
- `tests/ui-state-and-actions.test.ts`

---

## 5. Validaciones técnicas y pruebas

| Validación | Resultado | Detalle |
| :--- | :--- | :--- |
| Auditoría PostgreSQL (Neon) | **PASS** | 2 `finished`, 4 `reading`, 0 estados inconsistentes; sin migración requerida |
| `npx prisma validate` | **PASS** | `The schema at prisma\schema.prisma is valid` |
| `npx tsc --noEmit` | **PASS** | 0 errores |
| `npm run lint` | **PASS** | 0 errores (solo 3 warnings preexistentes en `BookReaderModal.tsx`) |
| `npm test` | **PASS** | **68/68 tests aprobados** en 23 suites (incluye navegación `Other Books → BookDetailModal`, transición completa HTTP por los 4 estados `unread → reading → finished → abandoned → reading` conservando notas/citas/sesiones y separación estricta de secciones) |
| `npm run build` | **PASS** | **29/29 rutas** compiladas + Middleware `34.2 kB` |
