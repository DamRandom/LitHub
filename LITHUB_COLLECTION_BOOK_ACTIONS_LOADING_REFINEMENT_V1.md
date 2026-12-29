# LITHUB — Collection Book Actions & Loading States Refinement V1

**Fecha:** 2026-12-29  
**Alcance:** Eliminación de botones de acción en filas de libros dentro de una colección, corrección del texto `Continue` / `Read` según el estado persistido del libro y auditoría/corrección global de estados de carga (`loading`, `success`, `empty`, `error`) en toda la aplicación.  
**Sin cambios en:** Base de datos, migraciones ni arquitectura innecesaria.

---

## 1. Vista individual de colección (`src/components/Collections.tsx`)

- **Eliminado el botón `Continue` / `Read`** a la derecha de cada libro dentro de la vista dedicada de una colección.
- Cada fila ahora es un botón único a ancho completo (`w-full flex items-center gap-4`) que mantiene la portada `2:3` a la izquierda (`w-14 h-[84px]`) y dedica todo el ancho restante al bloque textual:
  - **Título** en una sola línea (`truncate`) con tipografía serif editorial (`#38312B`), aprovechando todo el espacio recuperado.
  - **Autor** debajo en sans-serif secundario (`#81766D`).
  - **Estado de lectura y progreso** debajo (`Reading · N%`, `Finished`, `Want to read`).
- Pulsar en cualquier punto de la fila abre **`BookDetailModal`** mediante el flujo existente.

---

## 2. Texto del botón de lectura según estado real (`src/lib/ui-state.ts` + `src/components/BookDetailModal.tsx`)

Se implementó el helper puro `getBookReadActionLabel(status)` en `src/lib/ui-state.ts`:

| Estado persistido del libro (`book.status`) | Texto mostrado |
| :--- | :--- |
| `reading` (Reading) | **`Continue`** |
| `unread` (Want to Read) | **`Read`** |
| `finished` (Finished) | **`Read`** |
| `abandoned` / cualquier otro estado | **`Read`** |

- Aplicado tanto en la cabecera **móvil** (donde antes estaba fijo como `Continue`) como en la cabecera **desktop** (donde antes dependía de `currentBook.progress > 0 ? 'Continue' : 'Read book'`).
- Se conserva intacta la acción `onClose(); openReader(currentBook)` y no se alteran los estados ni el cálculo de progreso.

---

## 3. Auditoría y corrección global de Loading States

### Problemas encontrados
1. **Desincronización entre `useAuth().isLoading` y `useApp().isLoadingData`:**
   - En `src/lib/context.tsx`, `AppProvider` no esperaba a que `useAuth().isLoading` terminara; mientras la sesión se comprobaba, ejecutaba `refresh()`, veía `!isAuthenticated`, guardaba arrays vacíos y marcaba `isLoadingData = false`.
   - Además, `collections/page.tsx`, `quotes/page.tsx` y `stats/page.tsx` solo esperaban a `useAuth().isLoading`, desmontando el spinner antes de que `AppProvider` recibiera `/api/collections`, `/api/quotes`, `/api/books`, etc., lo que provocaba el parpadeo momentáneo de `"No collections created"`.
2. **Respuestas fallidas tratadas como vacías:** `refresh()` sustituía cualquier respuesta `!res.ok` por `{ collections: [] }` sin distinguir `error` de `empty`.
3. **Ausencia de protección contra carreras (race conditions):** Una respuesta lenta anterior podía sobrescribir una petición más reciente tanto en `AppProvider` como al abrir colecciones consecutivas en `Collections.tsx`.

### Soluciones aplicadas
- **`src/lib/ui-state.ts`:** Helpers puros `resolveAsyncViewState` (`'loading' | 'success' | 'empty' | 'error'`) y `combineLoadingFlags(...flags)`.
- **`src/lib/context.tsx`:**
  - Espera a `isAuthLoading` antes de resolver estado vacío/no autenticado.
  - Añade `hasLoadedData` (solo `true` tras completar la primera carga real), `loadError` (cuando falla alguna petición HTTP o red, sin sobrescribir datos previos con `[]`) y `requestSeqRef` para descartar respuestas obsoletas.
  - Mantiene los datos existentes durante refrescos en segundo plano para evitar parpadeos.
- **Secciones auditadas y protegidas:**
  - **Collections & vista individual de colección** (`src/app/collections/page.tsx`, `src/components/Collections.tsx`): spinner hasta completar `auth + data`; vista de detalle con `detailReqSeqRef`, `loading`, `error` con botón **`Try again`**, y `empty` solo tras confirmar 0 libros.
  - **Library / Dashboard** (`src/app/dashboard/page.tsx`, `src/components/BooksToReadLater.tsx`, `src/components/FinishedBooks.tsx`, `src/components/LoanRecordsSection.tsx`, `src/components/ReadingStreakSection.tsx`): espera combinada `auth + data` y estados `loading` / `error` (con reintento) / `empty` / `success`.
  - **Quotes** (`src/app/quotes/page.tsx`, `src/components/Quotes.tsx`): espera combinada `auth + data` + manejo explícito de `loading`, `error` con reintento y `empty`.
  - **Statistics** (`src/app/stats/page.tsx`, `src/components/Stats.tsx`): espera combinada `auth + data` + manejo explícito de `loading` y `error` con reintento.
  - **Book details** (`src/components/BookDetailModal.tsx`): opera sobre el libro ya cargado y sincronizado en contexto, sin estados vacíos prematuros.
  - **Settings** (`src/app/settings/page.tsx`): ya protegido por `useAuth().isLoading` antes de renderizar formulario o estado de no autenticado.

---

## 4. Archivos creados / modificados

- `src/lib/ui-state.ts` (nuevo)
- `src/lib/context.tsx`
- `src/components/Collections.tsx`
- `src/components/BookDetailModal.tsx`
- `src/components/Quotes.tsx`
- `src/components/Stats.tsx`
- `src/components/BooksToReadLater.tsx`
- `src/components/FinishedBooks.tsx`
- `src/components/LoanRecordsSection.tsx`
- `src/app/collections/page.tsx`
- `src/app/quotes/page.tsx`
- `src/app/stats/page.tsx`
- `src/app/dashboard/page.tsx`
- `tests/ui-state-and-actions.test.ts` (nuevo)

---

## 5. Pruebas y validaciones

| Validación | Resultado | Detalle |
| :--- | :--- | :--- |
| `npx tsc --noEmit` | **PASS** | 0 errores |
| `npm run lint` | **PASS** | 0 errores (solo 3 warnings preexistentes en `BookReaderModal.tsx`) |
| `npm test` | **PASS** | **62/62 tests aprobados** en 20 suites (9 nuevos tests en `tests/ui-state-and-actions.test.ts` cubriendo acciones de libros, estados `loading`/`success`/`empty`/`error`, multi-dependencia y contratos de rutas) |
| `npm run build` | **PASS** | 28/28 rutas compiladas + Middleware `34.2 kB` |

> *Nota visual:* Al no estar habilitado Chrome Remote Debugging (`DevToolsActivePort`) en este entorno local, la revisión responsive móvil/desktop se validó sobre el marcado, breakpoints y compilación de producción.
