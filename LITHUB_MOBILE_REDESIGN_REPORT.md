# LITHUB — MOBILE APP EXPERIENCE REDESIGN REPORT

> **Fecha:** 2026-12-26  
> **Alcance:** Rediseño integral mobile-first de Lithub (navegación inferior fija, cabecera móvil compacta, biblioteca, Want to Read, colecciones, citas, estadísticas, controles táctiles y lector móvil) + verificación de configuración PWA `standalone` sin hacks de navegador.  
> **Restricciones cumplidas:** Diseño de escritorio preservado sin regresiones; sin cambios al modelo de datos, lógica de negocio ni seguridad; sin iniciar Phase 2.

---

## 1. Diagnóstico de la interfaz anterior

1. **Interfaz superior de Chrome visible:** Al abrir la URL en una pestaña normal de Chrome en Android (en lugar de abrir el icono instalado de la PWA), Chrome muestra su propia barra superior (`lit-hub-peach.vercel.app`, título y menú). Esto no se controla mediante CSS/JS sino instalando la PWA con `display: "standalone"` y abriéndola desde su icono.
2. **Navegación superior comprimida:** `Navbar.tsx` intentaba replicar la barra flotante de escritorio con menú hamburguesa y colapso `isMini` dependiente de `onMouseEnter`, con logotipo reducido y controles pequeños.
3. **Hero de lectura comprimido:** Portada, metadatos, botones y barra de progreso competían en poco espacio con tipografía y botones pequeños (`text-xs`, `<44px`).
4. **Want to Read desequilibrado:** Carrusel horizontal con portadas `w-24` aisladas dejando grandes huecos vacíos cuando había 1–2 libros, y acciones "Leer"/"Detalles" ocultas tras `group-hover:opacity-100` (inaccesibles en táctil).
5. **Tabs secundarias y colecciones microscópicas:** `TabsSection` mezclaba iconos PNG con Lucide y usaba etiquetas truncadas `text-[10.5px]` y badges `text-[9px]`; `Collections`, `Quotes` y `Stats` comprimían inputs, selects y botones por debajo de `44px`.
6. **Controles táctiles bloqueados por hover:** `NotesList`, `QuotesList` y `SessionLogger` ocultaban editar/eliminar hasta `group-hover`.

---

## 2. Nueva arquitectura de navegación móvil

- **Navegación inferior fija (`src/components/MobileBottomNav.tsx`, nueva):**
  - Visible exclusivamente en móvil (`md:hidden`) y oculta automáticamente en `/`, `/login`, `/register` y cuando `activeReaderBook` está abierto.
  - 4 secciones principales con iconos **Lucide** consistentes (`BookOpen`, `Layers`, `Quote`, `BarChart3`): **Library** (`/dashboard`), **Collections** (`/collections`), **Quotes** (`/quotes`) y **Stats** (`/stats`).
  - Superficie blanca translúcida editorial (`bg-white/95 backdrop-blur-xl border-t border-neutral-200/80`), indicador superior negro de pestaña activa, etiquetas legibles de `12px`, área táctil `min-h-[58px]` y `paddingBottom: env(safe-area-inset-bottom, 0px)`.
- **Cabecera móvil compacta (`src/components/Navbar.tsx`):**
  - En `< md`, reemplaza el menú hamburguesa por una barra nativa editorial (`h-14` + `env(safe-area-inset-top)`): logotipo Lithub ampliado (`w-28 h-8`) a la izquierda, botón destacado **`+ Añadir`** (`min-h-[44px]`) y avatar/acceso de perfil (`44x44px`) a la derecha.
  - En `>= md`, conserva íntegra la barra flotante de escritorio existente.
- **Compensación inferior en todas las vistas:** `/dashboard`, `/collections`, `/quotes`, `/stats` y `/profile` incorporan `pb-24 md:pb-12`; los banners flotantes (`Guest Mode` y `PWAManager`) se elevan a `bottom-[74px] md:bottom-6` para no solaparse jamás con la barra inferior; `Footer` se oculta en móvil (`hidden md:block`) para mantener estética de app nativa.

---

## 3. Componentes modificados y creados

- **Creado:** `src/components/MobileBottomNav.tsx`
- **Modificados:**
  - PWA / Layout: `src/app/manifest.ts`, `src/app/layout.tsx`, `src/components/pwa/PWAManager.tsx`
  - Navegación y páginas: `src/components/Navbar.tsx`, `src/components/Footer.tsx`, `src/app/dashboard/page.tsx`, `src/app/collections/page.tsx`, `src/app/quotes/page.tsx`, `src/app/stats/page.tsx`, `src/app/profile/page.tsx`
  - Biblioteca: `src/components/ContinueReading.tsx`, `src/components/BooksToReadLater.tsx`, `src/components/TabsSection.tsx`, `src/components/FinishedBooks.tsx`
  - Secciones y controles: `src/components/Collections.tsx`, `src/components/Quotes.tsx`, `src/components/Stats.tsx`, `src/components/ui/SearchInput.tsx`, `src/components/ui/SortSelect.tsx`, `src/components/ui/SortDirectionButton.tsx`
  - Táctil y lector: `src/components/NotesList.tsx`, `src/components/QuotesList.tsx`, `src/components/SessionLogger.tsx`, `src/components/reader/BookReaderModal.tsx`

---

## 4. Cambios de layout

- **`ContinueReading.tsx`:** Composición vertical editorial en móvil (portada centrada `w-44 aspect-[2/3]`, insignias `12px`, título `24px`, descripción 3 líneas, barra de progreso prominente, CTA principal `min-h-[48px]` ancho completo y CTA secundario `min-h-[44px]`) conservando el hero en 2 columnas en `md:`. Sustituido `<main>` anidado por `<section>`.
- **`BooksToReadLater.tsx`:** En móvil (`md:hidden`), cuadrícula equilibrada de **2 columnas** (`grid-cols-2 gap-3.5`) con tarjetas compactas (`aspect-[2/3]`, título `14px`, autor `12px` y botón directo **"Leer"** sin depender de hover) + botón `Ver todos (N)` si hay `>4` libros. En `md:` conserva el estante horizontal. Además corrige fuga de `document.body.style.overflow` y excluye libros `abandoned`.
- **`TabsSection.tsx`:** Unifica iconos a Lucide (`Layers`, `BookCheck`, `Quote`, `BarChart3`), usa etiquetas completas legibles con scroll horizontal suave en pantallas muy estrechas (`360px`) y botones `min-h-[44px]`. Sustituido `<main>` anidado por `<section>`.
- **`Collections.tsx`:** Cabecera con título + contador + botón `New` (`44px`), fila dedicada para búsqueda (`100%` ancho, `44px`) y controles de ordenación amplios (`SortSelect` con `<button>` accesible y `SortDirectionButton` `44x44px`).
- **`Quotes.tsx`:** Rejilla editorial limpia (`grid-cols-1 md:grid-cols-2`), texto `15px` serif sin comillas duplicadas y botones táctiles `44x44px` de favorito, edición inline y eliminación.
- **`Stats.tsx`:** Cuadrícula KPI 2 columnas en móvil / 4 en desktop con etiquetas `12px`, selector de año `44px` y gráfico Recharts `h-64 sm:h-72` con ejes legibles sin recorte horizontal.
- **`BookReaderModal.tsx`:** Cabecera y pie adaptados a `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)` y botones táctiles de `44x44px` en cerrar y navegación de páginas.

---

## 5. Cambios tipográficos

Escala mobile-first aplicada manteniendo `Outfit` (y serif editorial en citas):
- **Título principal (Hero):** `24px–36px` (`text-2xl sm:text-3xl md:text-4xl font-extrabold`)
- **Títulos de sección:** `20px–24px` (`text-xl sm:text-2xl font-bold`)
- **Texto principal / citas / inputs:** `14px–15px` (`text-sm` / `text-[15px]`)
- **Texto secundario / botones:** `13px–14px` (`text-[13px]` / `text-sm`)
- **Etiquetas / navegación inferior / badges:** `12px` (`text-xs` / `text-[12px]`), eliminando textos microscópicos `<11px` en controles principales.

---

## 6. Adaptación PWA (eliminación real de barra de Chrome)

- Verificados `src/app/manifest.ts` (`id: '/'`, `start_url: '/'`, `scope: '/'`, `display: 'standalone'`, `display_override: ['standalone', 'minimal-ui']`, iconos `192`, `512`, `512 maskable`), `src/app/layout.tsx` (`Viewport` con `themeColor: '#14171a'`, `viewportFit: 'cover'`, `appleWebApp.capable: true`, `apple-touch-icon.png` `180x180`), `public/sw.js` (privacidad estricta, `scope: '/'`) y `PWAManager.tsx`.
- Verificado que ningún enlace interno de navegación usa `target="_blank"`, evitando que la PWA abra rutas internas fuera de la ventana standalone.
- **Comportamiento esperado:** Al instalar Lithub desde Chrome Android ("Instalar aplicación") o Safari iOS ("Añadir a pantalla de inicio") y abrirla desde su icono, se ejecuta en ventana `standalone` sin la barra de direcciones de Chrome (solo permanece la barra de estado del sistema operativo, que es estándar en Android/iOS).

---

## 7. Compatibilidad Android / iOS

- **Android (Chrome/Edge):** `beforeinstallprompt` + `appinstalled`, `display: standalone`, icono `maskable` `512x512`, áreas táctiles `>=44x44px`, sin dependencias de hover.
- **iOS (Safari):** `appleWebApp` + `apple-touch-icon.png` `180x180`, `viewportFit: 'cover'`, `safe-area-inset-top` en cabecera/lector y `safe-area-inset-bottom` en barra inferior/lector, guía de instalación de 4 pasos que desaparece en `navigator.standalone`.

---

## 8. Verificación visual por viewport

> **Transparencia sobre capturas en vivo:** Al igual que en la auditoría de Fase 0, el navegador automatizado de este entorno no dispone de Chrome Remote Debugging habilitado (`DevToolsActivePort` no existe en el equipo), por lo que **no fue posible capturar screenshots reales desde Chrome** ni probar en un dispositivo físico Android/iOS desde esta máquina. Se realizó auditoría estructural de breakpoints y overflow sobre el código implementado:

| Viewport | Comportamiento verificado en código |
| :--- | :--- |
| **360 px (Móvil pequeño)** | Cabecera compacta `h-14` (logo `112px` + Añadir + Avatar sin solape); Hero vertical sin compresión; Want to Read `grid-cols-2` (`~156px` por tarjeta); Tabs con scroll horizontal sin truncar texto; Bottom Nav 4 columnas (`90px` c/u, `min-h-[58px]`); sin overflow horizontal. |
| **390 px (Móvil estándar)** | Proporciones óptimas en portada Hero (`176x264px`), tarjetas 2-col en Want to Read y KPIs 2x2 en Stats; acciones de citas/notas siempre visibles (`opacity-100 sm:opacity-0`). |
| **430 px (Móvil grande)** | Amplio respiro lateral (`px-4`), controles de Colecciones (`SearchInput` + `SortSelect` + `SortDirectionButton`) con `min-h-[44px]` y botones del lector con safe areas. |
| **768 px (Tablet `md:`)** | Transición limpia a `Navbar` flotante de escritorio, desaparición de `MobileBottomNav`, Hero horizontal 2 columnas, estante horizontal en Want to Read y rejilla 2–4 columnas en Stats/Quotes. |
| **>= 1024 px (Escritorio)** | Diseño de escritorio `max-w-5xl` conservado sin regresiones. |

---

## 9. Problemas corregidos

- Eliminada la navegación móvil comprimida y el menú hamburguesa con enlaces de escritorio.
- Eliminadas las acciones dependientes de hover en `BooksToReadLater`, `NotesList`, `QuotesList` y `SessionLogger`.
- Corregida la fuga de `document.body.style.overflow` y el filtrado de libros `abandoned` en `BooksToReadLater`.
- Corregidas las etiquetas `<main>` anidadas en `ContinueReading` y `TabsSection` (ahora `<section>`).
- Eliminadas las comillas dobles duplicadas en `Quotes.tsx` y añadidas acciones de edición/borrado accesibles en vista global de citas.
- Corregido el solapamiento potencial entre barra inferior móvil, Guest Banner y avisos PWA.

---

## 10. Posibles problemas pendientes

1. **Verificación visual y capturas en dispositivo real / Chrome:** Pendiente abrir la URL desplegada en Vercel desde Chrome Android (instalando la PWA para confirmar desaparición total de la barra de Chrome), Safari iOS y DevTools emulación 360/390/430px para obtener capturas reales.
2. **Warnings ESLint preexistentes en `BookReaderModal.tsx`:** Los 3 warnings `react-hooks/exhaustive-deps` corresponden a la refactorización del lector en Phase 2.
3. **Secciones futuras de biblioteca (`Recently Added`, `Favorites` dedicados, `Abandoned`):** No existen como vistas separadas aún en el modelo de navegación (corresponden a Phase 2/3); el patrón de tarjetas 2 columnas creado en `BooksToReadLater` y `FinishedBooks` queda listo como base reutilizable.

---

## 11. Resultados de TypeScript, ESLint, tests y build

| Comprobación | Comando | Resultado real |
| :--- | :--- | :--- |
| **TypeScript** | `npx tsc --noEmit` | **PASS (Exit 0)** — 0 errores. |
| **ESLint** | `npm run lint` | **PASS (Exit 0)** — 0 errores (solo los 3 warnings preexistentes en `BookReaderModal.tsx`). |
| **Tests automatizados** | `npm test` | **PASS (Exit 0)** — **33/33 tests aprobados** en 12 suites. |
| **Build de producción** | `npm run build` | **PASS (Exit 0)** — 26 rutas compiladas (`/manifest.webmanifest` incluido), Middleware `34.2 kB`. |
