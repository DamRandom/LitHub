# LITHUB — MOBILE UI REFINEMENT V3
## Reduce Container Density & Integrate Section Navigation

> **Fecha:** 2026-12-27  
> **Alcance:** Reducción de contenedores redundantes e integración de pestañas como encabezados editoriales exclusivamente en móvil (`< 768px`).  
> **Restricciones cumplidas:** Diseño de escritorio (`>= 768px`) y tarjeta `ContinueReading` intactos; sin cambios en datos, APIs ni navegación; sin iniciar Phase 2.

---

## 1. Cambios estructurales aplicados (móvil `< 768px`)

### 1.1 Eliminación de contenedores externos redundantes
- **`TabsSection.tsx`:** Eliminado el contenedor exterior `.lithub-card` en móvil (`max-md:bg-transparent max-md:border-0 max-md:shadow-none max-md:p-0`), preservando `.lithub-card` en `md:`.
- **Páginas dedicadas (`/collections`, `/quotes`, `/stats`):** Eliminado el contenedor exterior `.lithub-card` en móvil para evitar doble encajonado; conservado en `md:`.

### 1.2 Pestañas integradas como encabezados de sección (`TabsSection.tsx`)
- Eliminada la cápsula contenedora y las sub-tarjetas de cada pestaña en móvil.
- Implementada una navegación editorial plana con línea base `#EAE4DE`, pestaña activa en `font-serif text-[16px] font-semibold text-[#38312B]` con subrayado espresso de `2px`, inactivas en taupe `#81766D`, iconos Lucide discretos y `min-h-[44px]` con desplazamiento horizontal discreto si hace falta en `360px`.
- Añadida la prop opcional `embeddedInTabs?: boolean` en `Collections`, `FinishedBooks`, `Quotes` y `Stats`: cuando están dentro de `TabsSection`, **se suprime en móvil el `<h2>` duplicado** porque la pestaña activa actúa directamente como encabezado de sección.

### 1.3 Simplificación de Colecciones, Búsqueda y Ordenación (`Collections.tsx` + `ui/*`)
- **Cabecera compacta:** En móvil debajo de las pestañas solo aparece `1 colección · 2 libros` a la izquierda y una acción ligera `+ Nueva` a la derecha (sin caja pesada ni título duplicado).
- **Búsqueda y ordenación ligeras:** `SearchInput`, `SortSelect` y `SortDirectionButton` adoptan superficie suave `#F4EFEA/70` con borde sutil `#EAE4DE/80` y sin sombras en móvil (`md:` conserva el estilo blanco de escritorio), agrupados con etiqueta `"Ordenar:"` compacta.
- **Filas editoriales de colecciones:** Reemplazadas las tarjetas con borde/sombra por filas limpias separadas por divisores finos (`divide-y divide-[#EAE4DE]`) con portadas a la izquierda y nombre serif + autor + descripción + contador discreto a la derecha.

### 1.4 Aplicación coherente a Terminados, Citas y Estadísticas
- **`FinishedBooks.tsx`:** Eliminado el título duplicado y las tarjetas elevadas en móvil; filas editoriales limpias con `divide-y divide-[#EAE4DE]`, punto salvia discreto y acciones ligeras `Detalles` / `Releer`.
- **`Quotes.tsx`:** Eliminado el título duplicado y las tarjetas anidadas en móvil; el texto de la cita (`font-serif text-[16px] italic`) es el protagonista separado por divisores finos `#EAE4DE`, con atribución compacta y acciones táctiles discretas.
- **`Stats.tsx`:** Eliminado el título duplicado y los halos decorativos en móvil; se conservan las agrupaciones funcionales de KPIs (2 columnas, superficie limpia `bg-white/80 border-[#EAE4DE]`, sin cajas de iconos decorativas) y el gráfico mensual.

---

## 2. Comparación antes / después (móvil)

| Elemento | Antes (V2) | Después (V3) |
| :--- | :--- | :--- |
| **Capas visuales en Colecciones** | 6 capas anidadas (card exterior → cápsula tabs → pill tab → header `Collections` → cajas search/sort → card colección) | **2 capas limpias** (pestañas subrayadas como título → barra compacta + filas editoriales con divisores) |
| **Títulos de sección** | Duplicados (pestaña `Colecciones` + `<h2>Collections</h2>`) | **Único** (la pestaña activa es el encabezado en móvil) |
| **Búsqueda y ordenación** | Controles blancos con sombra pareciendo tarjetas | Superficie plana `#F4EFEA/70`, compacta y ligera |
| **Colecciones / Terminados / Citas** | Tarjetas individuales dentro de tarjeta exterior | Filas/bloques editoriales planos con `divide-y divide-[#EAE4DE]` |
| **Escritorio (`>= 768px`) & `ContinueReading`** | Diseño original / V2 | **100% intactos** |

---

## 3. Componentes modificados

- `src/components/TabsSection.tsx`
- `src/components/Collections.tsx`
- `src/components/FinishedBooks.tsx`
- `src/components/Quotes.tsx`
- `src/components/Stats.tsx`
- `src/components/ui/SearchInput.tsx`, `src/components/ui/SortSelect.tsx`, `src/components/ui/SortDirectionButton.tsx`
- `src/app/collections/page.tsx`, `src/app/quotes/page.tsx`, `src/app/stats/page.tsx`

---

## 4. Verificación responsive (360 px, 390 px, 430 px) y resultados técnicos

- **360 px / 390 px / 430 px:** Sin cajas anidadas ni overflow horizontal; pestañas de sección con `overflow-x-auto no-scrollbar` y `min-h-[44px]`; controles de ordenación (`Ordenar:` + `SortSelect` + `SortDirectionButton`) distribuidos en una sola fila sin scroll horizontal; filas editoriales con `min-w-0` y truncamiento limpio.
- **Nota sobre capturas:** Chrome Remote Debugging (`DevToolsActivePort`) no está habilitado en este equipo, por lo que no fue posible generar capturas automáticas desde Chrome; pendiente revisión visual con capturas en dispositivo o DevTools tras desplegar.

| Comprobación | Comando | Resultado real |
| :--- | :--- | :--- |
| **TypeScript** | `npx tsc --noEmit` | **PASS (Exit 0)** — 0 errores. |
| **ESLint** | `npm run lint` | **PASS (Exit 0)** — 0 errores (3 warnings preexistentes en `BookReaderModal.tsx`). |
| **Tests** | `npm test` | **PASS (Exit 0)** — **33/33 tests aprobados** en 12 suites. |
| **Build Producción** | `npm run build` | **PASS (Exit 0)** — 26 rutas compiladas, Middleware `34.2 kB`. |
