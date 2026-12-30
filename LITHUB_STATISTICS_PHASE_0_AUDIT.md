# LITHUB — Statistics System Phase 0 Audit

**Fecha:** 2026-12-29  
**Alcance:** Auditoría técnica previa al rediseño e implementación del sistema completo de estadísticas de lectura (`Statistics`, `Book Calendar`, `Daily`, `Monthly`, `Annual`, objetivos y libros planificados).

---

## 1. Estado actual del sistema

| Área | Estado actual | Archivo(s) |
| :--- | :--- | :--- |
| Página principal de Statistics | 4 KPIs (`Books read`, `Pages read`, `Total time`, `Active months`) + 1 gráfica `Monthly reading time` (`Recharts`) + selector de año | `src/app/stats/page.tsx`, `src/components/Stats.tsx` |
| Modelo `ReadingSession` | Implementado en PostgreSQL con `bookId`, `pagesRead`, `durationMinutes`, `durationSeconds`, `date`, `startedAt`, `endedAt`, `usuario` e índices `[usuario]`, `[bookId]`, `[usuario, date]` | `prisma/schema.prisma` |
| API `/api/sessions` y `/api/sessions/[id]` | **Ya implementada en Phase 1** (CRUD completo con ownership, validación de rangos y serialización). Falta filtrado por `date`, `month`, `year` y `limit` | `src/app/api/sessions/route.ts`, `src/app/api/sessions/[id]/route.ts` |
| Guardado de sesiones en lector | `BookReaderModal.tsx` guarda sesiones in-place cada 15s, en `visibilitychange`, `pagehide`, `beforeunload` y al cerrar (sin duplicar; umbral `>= 60s` o `>= 1` página avanzada) | `src/components/reader/BookReaderModal.tsx` |
| Cálculo de rachas | Implementado con fechas locales (`formatLocalDateKey`, `getSessionLocalDateKey`, `computeReadingStreak`) y consumido en Library | `src/lib/reading-streak.ts`, `src/components/ReadingStreakSection.tsx` |
| Objetivos diarios/mensuales | **No existe** modelo Prisma ni API | — |
| Libros planificados por mes | **No existe** modelo Prisma ni API | — |
| Páginas dedicadas (`Calendar`, `Daily`, `Monthly`, `Annual`) | **No existen** | — |

---

## 2. Problemas detectados en la implementación actual

1. **Bug de zona horaria (UTC vs. fecha local) en `Stats.tsx`:**
   - `new Date(s.date).getFullYear()` y `new Date(s.date).getMonth()` interpretan strings `"YYYY-MM-DD"` como medianoche UTC, desplazando el día/mes/año en zonas horarias negativas (por ejemplo, `"2026-01-01"` se asignaba a diciembre de `2025` en UTC-5).
   - El mismo problema afecta a `b.dateFinished`.
2. **Años futuros no bloqueados:** El selector de año no filtraba años posteriores al año actual.
3. **Sin motor centralizado de métricas:** Los cálculos vivían embebidos en `Stats.tsx`, sin reutilización entre vistas diaria, mensual, anual y calendario.
4. **Sin persistencia de objetivos ni planificación mensual:** No existía tabla para objetivo diario de páginas, objetivos mensuales (páginas / libros terminados) ni libros planificados para un mes sin alterar `Book.status`.
5. **Consultas de sesiones sin filtros temporales:** `GET /api/sessions` solo filtraba por `bookId`; faltaban filtros `date`, `month`, `year` y `limit` para evitar descargas excesivas en historiales grandes.

---

## 3. Funcionalidades reutilizables (sin duplicar)

- `ReadingSession` y `/api/sessions` + `/api/sessions/[id]` (ampliados con filtros temporales).
- `formatLocalDateKey`, `parseLocalDateKey`, `shiftLocalDateKey`, `getSessionLocalDateKey`, `computeReadingStreak` en `src/lib/reading-streak.ts`.
- `BookDetailModal.tsx` para abrir detalles de libros desde calendario, libros terminados y libros planificados.
- `Recharts` (`BarChart`, `ResponsiveContainer`, `Tooltip`) ya instalado.
- `resolveAsyncViewState` y `combineLoadingFlags` en `src/lib/ui-state.ts`.

---

## 4. Cambios necesarios y evaluación de riesgos de migración

### Modelos aditivos en Prisma
1. **`ReadingGoal`:**
   - `id`, `usuario`, `scope` (`"daily"` | `"monthly"`), `periodKey` (`"default"` para diario o `"YYYY-MM"` para mensual), `targetPages` (`Int?`), `targetBooks` (`Int?`), `createdAt`, `updatedAt`.
   - Restricción única `@@unique([usuario, scope, periodKey])` e índice `@@index([usuario, scope])`.
2. **`MonthlyPlannedBook`:**
   - `id`, `usuario`, `bookId`, `monthKey` (`"YYYY-MM"`), `createdAt`.
   - Restricción única `@@unique([usuario, bookId, monthKey])` e índice `@@index([usuario, monthKey])`.
   - Independiente de `Book.status`: planificar un libro no altera su estado global.

### Riesgo de migración: **BAJO (100% aditiva)**
- Solo crea dos tablas nuevas (`ReadingGoal`, `MonthlyPlannedBook`) con llaves foráneas a `User` y `Book` (`ON DELETE CASCADE`).
- No modifica ni elimina ninguna columna ni registro existente en `User`, `Book`, `Collection`, `Quote`, `Note`, `ReadingSession` ni `LoanRecord`.
