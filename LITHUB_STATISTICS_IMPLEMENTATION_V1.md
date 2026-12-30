# LITHUB — Statistics System Redesign & Feature Implementation V1

**Fecha:** 2026-12-29  
**Alcance:** Rediseño integral del sistema de estadísticas de LitHub conservando todas las métricas existentes y añadiendo **Book Calendar**, **Daily Statistics**, **Monthly Statistics**, **Annual Statistics**, objetivos persistentes diarios/mensuales y libros planificados por mes.

---

## 1. Auditoría inicial
Documentada en `LITHUB_STATISTICS_PHASE_0_AUDIT.md`. Se reutilizó la infraestructura existente de `ReadingSession` + `/api/sessions` + `src/lib/reading-streak.ts` y se corrigieron:
- El desplazamiento por UTC en `Stats.tsx` (`new Date("YYYY-MM-DD")` en zonas horarias negativas).
- La ausencia de bloqueo de años futuros en el selector de año.
- La ausencia de filtros temporales en `GET /api/sessions` (`date`, `month`, `year`, `limit`).
- La falta de persistencia en PostgreSQL para objetivos y libros planificados.

---

## 2. Arquitectura y cambios en Prisma (migración desplegada en Neon)

- **Nuevos modelos aditivos en `prisma/schema.prisma`:**
  - `ReadingGoal` (`usuario`, `scope: "daily" | "monthly"`, `periodKey: "default" | "YYYY-MM"`, `targetPages`, `targetBooks`, `@@unique([usuario, scope, periodKey])`).
  - `MonthlyPlannedBook` (`usuario`, `bookId`, `monthKey: "YYYY-MM"`, `@@unique([usuario, bookId, monthKey])`, independiente de `Book.status`).
- **Migración aditiva:** `prisma/migrations/20261229_statistics_goals_and_planned_books/migration.sql` — **aplicada en Neon PostgreSQL** (`All migrations have been successfully applied`) con cero impacto sobre registros históricos.

---

## 3. Motor centralizado de cálculos y APIs

- **`src/lib/statistics.ts`:** Fuente única de verdad para todas las páginas de estadísticas:
  - Respeto estricto de la zona horaria local (`getSessionLocalDateKey`, `getBookFinishedLocalDateKey`, `formatLocalDateKey`).
  - Deduplicación de sesiones por `id` (`deduplicateSessions`).
  - Un libro solo cuenta como terminado cuando `status === 'finished'` y dispone de `dateFinished` válido (nunca por `progress === 100` ni `createdAt`).
  - Funciones centralizadas: `getAvailableYears` (sin años futuros), `computeDailyStats`, `computeMonthCalendar`, `computeMonthlyStats`, `computeAnnualStats` (con comparación interanual real únicamente cuando existen datos en el año anterior).
- **APIs creadas / ampliadas (todas autenticadas y aisladas por ownership `usuario`):**
  - `GET /api/sessions` (`src/app/api/sessions/route.ts`): ampliado con `?date=YYYY-MM-DD`, `?month=YYYY-MM`, `?year=YYYY` y `?limit=1..2000`.
  - `GET / PUT / DELETE /api/stats/goals` (`src/app/api/stats/goals/route.ts`): CRUD persistente de objetivos diarios y mensuales con validación de enteros acotados.
  - `GET / POST / DELETE /api/stats/planned-books` (`src/app/api/stats/planned-books/route.ts`): gestión de libros planificados por mes con verificación IDOR sobre el libro (`403` si pertenece a otro usuario) y sin alterar `Book.status`.
- **Hook compartido (`src/lib/use-reading-goals.ts`):** Sincronización de objetivos y libros planificados con soporte `loading`/`error` y fallback en modo invitado.

---

## 4. Rediseño de Statistics y nuevas páginas dedicadas

1. **Statistics principal (`src/components/Stats.tsx`):**
   - Conserva encabezado, selector de año (sin años futuros), los 4 KPIs (`Books read`, `Pages read`, `Total time`, `Active months`) y la gráfica `Monthly reading time`.
   - Añade 4 tarjetas editoriales clicables de acceso rápido: **Book Calendar**, **Daily Statistics**, **Monthly Statistics** y **Annual Statistics** (sin duplicar el Reading Streak de Library).
2. **Book Calendar (`src/app/stats/calendar/page.tsx`):**
   - Navegación mensual sin meses futuros, filtro real (**All activity**, **Reading activity**, **Finish dates**), cuadrícula semanal real con miniaturas de portadas proporcionadas (`+N` si hay varios libros el mismo día) y panel contextual del día con sesiones, libros leídos/terminados y apertura de `BookDetailModal`.
3. **Daily Statistics (`src/app/stats/daily/page.tsx`):**
   - Navegación por fecha + selector de calendario + botón *Today*, indicador circular SVG de objetivo diario (`X / Y pages`, restante, creación/edición/borrado persistente), resumen de 5 métricas y listado de sesiones del día abriendo `BookDetailModal`.
4. **Monthly Statistics (`src/app/stats/monthly/page.tsx`):**
   - Navegación mensual, gráfica diaria (`Daily Reading Chart`) con conmutador **Pages / Time**, resumen mensual, tarjeta de **Monthly Goal** (páginas y/o libros terminados), sección **Planned Books** (añadir/quitar libros sin alterar su estado global) y listado de libros terminados en el mes.
5. **Annual Statistics (`src/app/stats/annual/page.tsx`):**
   - Selector de año + filtro por formato (`All formats`, `EPUB`, `PDF`, `Physical`), 6 indicadores anuales (incluidos *Most Active Month* y *Best Streak*), gráfica de libros terminados por mes, gráfica secundaria de páginas/tiempo por mes, comparación interanual con diferencias absolutas y porcentuales (solo si el año anterior tiene datos reales) y listado de libros terminados del año.

---

## 5. Limitaciones conocidas de datos históricos

- Libros marcados como terminados históricamente antes de registrar `dateFinished` no inventan una fecha de finalización (no se usa `createdAt`).
- En sesiones antiguas sin `endedAt`/`startedAt`, la agrupación utiliza el campo `date` (`YYYY-MM-DD`) en calendario local.
- Cuando no existen datos del año anterior, no se muestra comparación interanual ficticia.

---

## 6. Pruebas y resultados de validación

| Validación | Resultado | Detalle |
| :--- | :--- | :--- |
| `npx prisma migrate deploy` | **PASS** | Migración `20261229_statistics_goals_and_planned_books` aplicada en Neon PostgreSQL |
| `npx prisma validate` | **PASS** | `The schema at prisma\schema.prisma is valid` |
| `npx tsc --noEmit` | **PASS** | 0 errores |
| `npm run lint` | **PASS** | 0 errores (solo 3 warnings preexistentes en `BookReaderModal.tsx`) |
| `npm test` | **PASS** | **75/75 tests aprobados** en 27 suites (`tests/statistics-system.test.ts` cubre los 18 escenarios: sesiones, filtros temporales, páginas/tiempo, deduplicación, zonas horarias cerca de medianoche, fechas de finalización, calendario multi-libro y filtros, objetivos diarios/mensuales, libros planificados sin alterar `Book.status`, comparaciones anuales, ownership y persistencia HTTP) |
| `npm run build` | **PASS** | **39/39 rutas** compiladas (incluidas `/stats/calendar`, `/stats/daily`, `/stats/monthly`, `/stats/annual`, `/api/stats/goals`, `/api/stats/planned-books`) + Middleware `34.2 kB` |
