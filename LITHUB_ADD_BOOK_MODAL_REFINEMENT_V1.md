# LITHUB — ADD BOOK MODAL VISUAL REFINEMENT V1 REPORT

Fecha: 2026-12-27  
Alcance: Rediseño exclusivamente visual y de presentación de `src/components/AddBookModal.tsx` para alinearlo con la identidad editorial de LitHub, sin modificar lógica de importación, extracción de metadatos, subida de archivos, creación de libros, APIs ni modelo de datos. Phase 2 no iniciada.

---

## 1. Identidad visual aplicada

Se eliminó por completo la estética genérica previa (bordes discontinuos `border-dashed`, tonos morados/azules `indigo-*`, cajas cuadradas de color para iconos y sombras pesadas) y se adoptó la paleta editorial de LitHub:
- **Fondo del modal**: `#FAF8F5` (warm ivory) con borde fino `#EAE4DE` y sombra discreta `0 14px 36px rgba(56,49,43,0.12)`.
- **Superficie beige suave**: `#F3EFE8` (hover/drag `#EFE9DF` / `#EAE3D8`).
- **Color principal / Espresso**: `#38312B`.
- **Texto secundario / Taupe**: `#81766D`.
- **Errores**: `#FDF2F2` con borde `#E8C5C5` y texto `#8A2C2C`.

---

## 2. Cabecera del modal

- **Título**: tipografía serif editorial (`font-serif text-[26px] font-semibold text-[#38312B] leading-tight tracking-tight`) con texto **`Add a book`** (y **`Book details`** en el paso de revisión).
- **Subtítulo**: `"Choose how you'd like to add a book to your library."` en `#81766D` (`13.5px`, interlineado cómodo).
- **Botón de cierre**: arriba a la derecha, icono `X` sencillo sin contenedor decorativo, área táctil `44×44px` y foco visible en `#38312B`.
- Espaciado amplio (`mb-6`) entre la cabecera y las opciones.

---

## 3. Opción principal: Importar EPUB / PDF

- Reemplazado el recuadro discontinuo con icono morado por un `<button type="button">` nativo accesible con fondo beige suave (`bg-[#F3EFE8]/85`), borde fino continuo (`border border-[#EAE4DE]`), radio moderado (`rounded-2xl`) y sin sombras flotantes.
- Icono `Upload` pequeño (`19px`) en espresso (`#38312B`) sin fondo cuadrado.
- Contenido editorial:
  - **`Import a digital book`** (serif `19px` semibold)
  - **`EPUB or PDF`** (`11.5px` uppercase discreto en taupe)
  - **`Choose a file or drag it here.`** (`13.5px` en espresso)
  - **`Book details and cover can be extracted automatically.`** (`12px` en taupe)
- Estados coherentes para `hover`, `focus-visible` (anillo espresso `#38312B`), `drag over` (borde espresso + fondo `#EAE3D8` + texto `"Drop your file to import."`), extracción/carga (spinner discreto en espresso/beige) y error.

---

## 4. Separador editorial y opción secundaria (Physical book)

- **Separador `OR`**: línea horizontal fina (`h-px bg-[#EAE4DE]`) a ambos lados con `"OR"` en taupe (`11px`, tracking amplio) y margen vertical `my-5`.
- **Opción secundaria (`Physical book`)**: fila clicable completa (`min-h-[60px]`), fondo transparente con hover beige muy suave (`hover:bg-[#F3EFE8]/60`), borde fino `#EAE4DE`, icono `BookOpen` pequeño (`18px`) en espresso sin cuadrado de fondo, título **`Physical book`** (`14.5px` semibold) y subtítulo **`Manually add a printed book you own.`** (`12.5px` taupe).

---

## 5. Adaptación responsive (360 / 390 / 430 px y desktop) y accesibilidad

- **Móvil (`360px` / `390px` / `430px`)**: centrado verticalmente en overlay con `px-4 py-5` y respeto de `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)`, ancho máximo `440px` en móvil y `max-w-lg` en desktop, `max-h-[88dvh]` con scroll natural solo si el paso de detalles excede la altura disponible.
- **Accesibilidad**: `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, todos los controles interactivos con targets táctiles `>= 44px`, foco visible en espresso y contraste adecuado.
- **Paso de detalles (`details`)**: armonizado con los mismos tokens cálidos (`#FFFFFF`, `#EAE4DE`, `#38312B`, `#81766D`) sin modificar ningún campo ni lógica.

---

## 6. Archivos modificados

| Archivo | Cambios realizados |
|---|---|
| `src/components/AddBookModal.tsx` | Rediseño visual editorial del modal (cabecera serif, zona digital EPUB/PDF continua sin morados ni bordes discontinuos, divisor `OR`, opción secundaria `Physical book`, estado de extracción y armonización del paso de detalles). Sin cambios de lógica ni APIs. |

---

## 7. Resultados de validación técnica

| Comprobación | Comando | Resultado |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | **PASS** (0 errores) |
| ESLint | `npm run lint` | **PASS** (0 errores; solo 3 warnings preexistentes en `BookReaderModal.tsx`) |
| Tests | `npm test` | **PASS** (**34/34 tests aprobados** en 13 suites) |
| Build de producción | `npm run build` | **PASS** (exit code 0, 26 rutas + Middleware `34.2 kB`) |

> *Nota:* Chrome Remote Debugging (`DevToolsActivePort`) no está habilitado en este equipo local, por lo que no se generaron capturas automáticas; se recomienda comprobación visual en 360 / 390 / 430 px y escritorio. Phase 2 no iniciada.
