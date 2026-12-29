# LITHUB — Mobile App Navigation & Header Redesign V1

**Fecha:** 2026-12-28  
**Alcance:** Eliminación de la Navbar superior global en móvil y adopción de cabeceras editoriales independientes por sección (`/dashboard`, `/collections`, `/quotes`, `/stats`), manteniendo intactas `MobileBottomNav`, la Navbar flotante de escritorio (`md+`) y el sistema de scroll/safe areas.

---

## 1. Eliminación de la Navbar global superior en móvil

- **`src/components/Navbar.tsx`:**
  - Se eliminó por completo el bloque `<header className="md:hidden fixed top-0 ...">` (logotipo LitHub, avatar/menú de perfil, borde y espacio fijo superior).
  - Se conservó intacta la barra flotante de escritorio (`hidden md:flex`) mediante layout responsive.
  - `MobileBottomNav` (`src/components/MobileBottomNav.tsx`) permanece fija en la parte inferior como navegación principal móvil.
- **Safe areas y scroll:** `body` conserva `.pwa-safe-area` (`padding-top: env(safe-area-inset-top, 0px)`), `overflow-x: clip` y `overflow-y: visible`, sin introducir scroll horizontal ni modificar el comportamiento de scroll.

---

## 2. Cabeceras editoriales independientes por sección

Todas las rutas móviles retiraron el padding superior reservado para la Navbar (`pt-16` / `pt-18` → `pt-5`, manteniendo `md:pt-20` / `md:pt-24` en escritorio) y adoptaron una jerarquía tipográfica editorial uniforme (`font-serif text-[28px] font-semibold text-[#38312B] leading-[1.15]` + subtítulo sans-serif en taupe `#81766D`):

1. **Library / Home (`src/app/dashboard/page.tsx`):**
   - Nueva cabecera editorial exclusiva móvil (`md:hidden`) integrada sobre `ContinueReading`:
     - **`Welcome back.`** (serif editorial `28px`, espresso `#38312B`)
     - **`What will you read next?`** (sans-serif `14.5px`, taupe `#81766D`)
   - Sin botones ni iconos decorativos innecesarios.
2. **Collections (`src/app/collections/page.tsx` + `src/components/Collections.tsx`):**
   - El encabezado sube al inicio real de la pantalla sin doble cabecera ni espacio vacío superior.
   - Conserva **`Collections`**, contador dinámico de colecciones `({collections.length})`, contador dinámico `{organizedCount} book(s) organized` y la acción funcional **`+ New`**.
3. **Quotes (`src/app/quotes/page.tsx` + `src/components/Quotes.tsx`):**
   - El encabezado sube al inicio de la pantalla: **`Your Quotes`** + **`Collection of your favorite excerpts & reflections`**, sin duplicar título ni descripción, seguido directamente del buscador, filtros y listado.
4. **Stats (`src/app/stats/page.tsx` + `src/components/Stats.tsx`):**
   - El encabezado sube al inicio de la pantalla: **`Statistics`** + **`Your reading progress & milestones`**, manteniendo selector de año, tarjetas KPI y gráficas debajo sin modificar ningún cálculo ni lógica estadística.
5. **Coherencia en Settings (`src/app/settings/page.tsx`):**
   - Se ajustó el espaciado superior móvil (`pt-18` → `pt-5` y posición del toast `top-18` → `top-4`) para evitar espacio vacío tras eliminar la Navbar móvil global.

---

## 3. Archivos modificados

- `src/components/Navbar.tsx`
- `src/app/dashboard/page.tsx`
- `src/app/collections/page.tsx`
- `src/app/quotes/page.tsx`
- `src/app/stats/page.tsx`
- `src/app/settings/page.tsx`
- `src/components/Collections.tsx`
- `src/components/Quotes.tsx`
- `src/components/Stats.tsx`

---

## 4. Resultados de validación

| Validación | Resultado | Detalle |
| :--- | :--- | :--- |
| `npx tsc --noEmit` | **PASS** | 0 errores |
| `npm run lint` | **PASS** | 0 errores (solo 3 warnings preexistentes en `BookReaderModal.tsx`) |
| `npm test` | **PASS** | **49/49 tests aprobados** en 16 suites |
| `npm run build` | **PASS** | 28/28 rutas compiladas + Middleware `34.2 kB` |
