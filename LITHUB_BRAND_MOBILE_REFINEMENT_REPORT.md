# LITHUB — MOBILE VISUAL REFINEMENT REPORT

> **Fecha:** 2026-12-26  
> **Alcance:** Segunda iteración exclusivamente móvil (`< 768px`) enfocada en alinear la interfaz móvil con la identidad cálida, literaria y editorial del logotipo oficial de Lithub y rediseñar por completo la tarjeta `Continue Reading`.  
> **Restricciones cumplidas:** Diseño de escritorio (`>= 768px`) 100% preservado; sin nuevas fuentes externas cargadas; sin cambios en lógica de negocio, persistencia, autenticación ni base de datos; sin iniciar Phase 2.

---

## 1. Diagnóstico visual (antes del refinamiento)

1. **Estética fría y pesada en móvil:** Uso predominante de negro puro (`#171717` / `neutral-900`), verde esmeralda saturado y sombras fuertes que chocaban con la calidez artesanal del logotipo oficial de Lithub.
2. **Cabecera móvil descompensada:** El botón negro sólido "Añadir" y el círculo negro del avatar robaban protagonismo al nombre de la marca.
3. **Tarjeta `Continue Reading` sobredimensionada:** La portada vertical centrada (`w-44`) empujaba título, descripción, progreso y botones demasiado abajo; las dos cápsulas grandes ("Leyendo ahora" + "EPUB") y el título extra-bold parecían un panel administrativo en lugar de una ficha literaria.

---

## 2. Paleta implementada (exclusivamente móvil `< 768px`)

Definida en `src/styles/globals.css` dentro de `@media (max-width: 767px)` y aplicada en componentes con prefijos móviles (preservando `md:` para desktop):

| Token | Código HEX | Uso en móvil |
| :--- | :---: | :--- |
| **Background** | `#FBF9F7` | Fondo general ivory cálido (sin halos radiales fríos) |
| **Surface** | `#FFFFFF` | Tarjetas editoriales con sombra casi imperceptible (`rgba(56,49,43,0.04)`) |
| **Surface Soft** | `#F6F2EE` | Fondos secundarios, botones suaves, pistas inactivas y placeholders |
| **Primary (Espresso)** | `#38312B` | Títulos, acciones principales, barra de progreso e icono activo |
| **Secondary (Taupe)** | `#81766D` | Autores, descripciones, subtítulos y acciones secundarias |
| **Muted** | `#A49A91` | Metadatos secundarios, páginas, formatos e iconos inactivos |
| **Border** | `#EAE4DE` | Bordes finos cálidos (`1px`) y divisores `#F0EAE4` |
| **Accent (Sage)** | `#DDE9DF` / `#4F6B56` / `#87A88E` | Indicador discreto "Leyendo ahora", insignia "Completado" y acento de tiempo |

---

## 3. Decisiones tipográficas

- **Sin fuentes externas adicionales:** Se reutilizó la pila `font-serif` existente junto a `Outfit` (`font-sans`), evitando nuevas descargas de Google Fonts.
- **Jerarquía editorial móvil:**
  - Marca en cabecera móvil: `font-serif text-[23px] font-semibold text-[#38312B]`.
  - Títulos de libros y secciones principales: `font-serif` con peso moderado (`font-semibold`), `20px` en `ContinueReading` (`leading-[1.25]`, hasta 2 líneas) y `20px` en encabezados de sección.
  - Autor y metadatos: `Outfit` (`13.5px` en taupe `#81766D`, nombre del autor en `#38312B/90 font-medium`).
  - Descripciones: `Outfit` `13px`, interlineado `1.5`, máximo 3 líneas en la tarjeta.

---

## 4. Rediseño de cabecera móvil (`src/components/Navbar.tsx`)

- **Marca:** `LitHub` en serif espresso (`23px`) a la izquierda con presencia limpia y equilibrada.
- **Botón Añadir:** Reemplazado el bloque negro por un botón editorial ligero (`min-h-[42px]`, fondo `#F6F2EE/80`, borde fino `#EAE4DE`, texto `#38312B`, icono `Plus` en taupe `#81766D`, sin sombra pesada).
- **Perfil:** Avatar reducido a `40x40px` en tono parchment (`#F3EDE7`) con borde `#E2D9D0` e iniciales en espresso `#38312B` (visualmente secundario frente al logotipo).
- **Escritorio (`>= md`):** Barra flotante original intacta.

---

## 5. Rediseño de la tarjeta `Continue Reading` (`src/components/ContinueReading.tsx`)

Implementada una variante móvil dedicada (`md:hidden`) dejando intacta la composición de escritorio (`hidden md:flex`):

- **Composición horizontal:** Portada a la izquierda (`w-[114px] aspect-[2/3]`, `rounded-lg`, sombra muy suave `rgba(56,49,43,0.12)`) + bloque editorial a la derecha.
- **Estado y formato discretos:** Pequeño punto verde salvia (`#87A88E`) + `"Leyendo ahora"` (`12px`, `#4F6B56`) + separador `·` + formato secundario (`11px` uppercase en `#A49A91`), eliminando las dos cápsulas grandes.
- **Título, autor y descripción:** Título `font-serif` `20px` `#38312B`, autor `por Erin Beaty` (`13.5px`), descripción complementaria `13px` con `leading-[1.5]` y `line-clamp-3`.
- **Progreso separado:** Divisor cálido `#F0EAE4`, etiqueta `"Progreso de lectura"` + porcentaje alineado a la derecha, barra fina (`h-1.5`, track `#EAE4DE`, indicador `#38312B`) y páginas debajo en `#A49A91`.
- **Acciones:** Botón principal `"Continuar leyendo"` en espresso `#38312B` (`min-h-[46px]`, `rounded-xl`, sin sombra pesada) y acción secundaria discreta `"Ver detalles"` sin borde debajo (`text-[#81766D]`).

---

## 6. Ajustes de navegación inferior (`src/components/MobileBottomNav.tsx`)

- Fondo blanco cálido `#FBF9F7/95`, borde superior fino `#EAE4DE`, sin sombra pesada.
- Elemento activo indicado por línea superior fina (`2px`) e icono/etiqueta en espresso `#38312B`; inactivos en `#A49A91` / `#81766D`.
- Respeto total de `env(safe-area-inset-bottom, 0px)` y áreas táctiles `min-h-[58px]`.

---

## 7. Componentes modificados

- `src/styles/globals.css` (bloque `@media (max-width: 767px)` exclusivamente móvil)
- `src/components/Navbar.tsx` (solo cabecera móvil `< md`)
- `src/components/MobileBottomNav.tsx`
- `src/components/ContinueReading.tsx` (nueva tarjeta móvil + escritorio preservado)
- `src/components/BooksToReadLater.tsx`
- `src/components/TabsSection.tsx`
- `src/components/FinishedBooks.tsx`
- `src/components/Collections.tsx`
- `src/components/Quotes.tsx`
- `src/components/Stats.tsx`
- `src/components/NotesList.tsx`, `src/components/QuotesList.tsx`, `src/components/SessionLogger.tsx`

---

## 8. Comparación antes / después (móvil)

| Elemento | Antes | Después |
| :--- | :--- | :--- |
| **Fondo general** | Blanco puro + halos radiales fríos | Ivory cálido `#FBF9F7` limpio y editorial |
| **Cabecera móvil** | Botón negro sólido + avatar circular negro dominante | Marca `LitHub` serif + botón suave `#F6F2EE` con borde fino + avatar beige discreto |
| **Tarjeta Continue Reading** | Portada vertical gigante (`176px`), 2 cápsulas grandes, título extra-bold, botón negro con sombra fuerte | Composición horizontal equilibrada (portada `114px` 2:3), punto verde salvia + texto discreto, título serif `20px`, barra fina `1.5`, botón espresso `#38312B` + "Ver detalles" discreto |
| **Navegación inferior** | Blanco frío + negro puro | Blanco cálido `#FBF9F7` + espresso `#38312B` + taupe `#81766D` + borde `#EAE4DE` |
| **Secciones secundarias** | Contrastes negros y colores saturados en KPIs/badges | Coherencia cálida (serif en títulos, espresso en acciones, salvia en estados, bordes `#EAE4DE`) |

---

## 9. Verificación por viewport

> **Nota transparente sobre capturas comparativas:** Chrome Remote Debugging (`DevToolsActivePort`) no está habilitado en este equipo, por lo que no se pudieron capturar imágenes automáticas antes/después desde Chrome. La comprobación estructural sobre el código confirma:

- **360 px:** Cabecera (`LitHub` + `Añadir` + Avatar `40px`) con margen holgado; `ContinueReading` horizontal (`114px` portada + `16px` gap + `~166px` columna derecha para título 2 líneas, autor y descripción sin desbordamiento); barra inferior 4 columnas (`90px` c/u).
- **390 px:** Proporción editorial óptima en `ContinueReading` (altura compacta, sin saturar la pantalla) y cuadrícula 2 columnas equilibrada en `Want to Read` y `Stats`.
- **430 px:** Amplio espacio en blanco lateral (`px-4`), lectura fluida y jerarquía clara entre portada, título serif y progreso.
- **>= 768 px (Escritorio):** Todas las clases `md:` y estilos fuera de `@media (max-width: 767px)` mantienen intacto el diseño de escritorio.

---

## 10. Resultados técnicos

| Comprobación | Comando | Resultado real |
| :--- | :--- | :--- |
| **TypeScript** | `npx tsc --noEmit` | **PASS (Exit 0)** — 0 errores. |
| **ESLint** | `npm run lint` | **PASS (Exit 0)** — 0 errores (solo los 3 warnings preexistentes en `BookReaderModal.tsx`). |
| **Tests** | `npm test` | **PASS (Exit 0)** — **33/33 tests aprobados** en 12 suites. |
| **Build Producción** | `npm run build` | **PASS (Exit 0)** — 26 rutas compiladas (`/manifest.webmanifest` incluido), Middleware `34.2 kB`. |
