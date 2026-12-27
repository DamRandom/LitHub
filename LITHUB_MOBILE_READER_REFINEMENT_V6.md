# LITHUB — MOBILE READER REFINEMENT V6 REPORT
**Single-Page Reading Layout & Bottom Controls**

Fecha: 2026-12-27  
Alcance: Refinamiento exclusivamente móvil (`< 768px`) del lector digital (`src/components/reader/BookReaderModal.tsx` y ajuste de posición flotante de `src/components/reader/tts/TTSPlayer.tsx`), conservando intacta la experiencia desktop (`>= 768px`). Phase 2 no iniciada.

---

## 1. Problema original

En la captura del lector EPUB en Android se identificaron dos defectos principales:
1. **Doble columna / recorte lateral del EPUB en móvil**:
   - `epubBook.renderTo(...)` inicializaba con `spread: 'auto'` sin forzar `'none'` en viewports móviles (`< 768px`) y sin reconfigurar `spread` al cruzar el breakpoint.
   - `applyDocStyles` inyectaba `html { width: 100% !important; overflow: hidden !important; }` y `body { width: 100% !important; overflow: hidden !important; }`, interfiriendo con el motor de paginación multi-columna de EPUB.js y provocando columnas partidas y recorte horizontal.
   - El contenedor `viewerRef` tenía padding horizontal (`px-1 sm:px-4`) que entraba en `clientWidth`, haciendo que el iframe superase el ancho útil interior.
2. **Cabecera superior sobrecargada**: acumulaba cerrar, título, autora, TTS (`Listen`), tipografía (`Aa`), citas (`Notes`) y pantalla completa (`Maximize2`), restando espacio al título y dificultando el uso con una mano.

---

## 2. Configuración EPUB modificada

Archivo: `src/components/reader/BookReaderModal.tsx`
- **Rendition single-page real en móvil (`< 768px`)**:
  - `flow: 'paginated'`, `manager: 'default'`, `spread: initialIsMobile ? 'none' : 'auto'`, `minSpreadWidth: 860`.
  - Llamada explícita `rendition.spread(initialIsMobile ? 'none' : 'auto', 860)` en la inicialización.
  - En `handleResize(w, h)`: al cruzar el breakpoint de `768px` (entre móvil y desktop o al rotar pantalla), actualiza dinámicamente `rendition.spread(nowIsMobile ? 'none' : 'auto', 860)`, ejecuta `rendition.resize(w, h)` y reaplica estilos del tema.
- **Limpieza CSS del documento EPUB en móvil**:
  - En móvil (`window.innerWidth < 768`), se eliminaron las sobreescrituras `width: 100% !important` y `overflow: hidden !important` de `html`/`body` para que EPUB.js calcule exactamente 1 sola página/columna.
  - Se añadieron márgenes internos cómodos (`padding-left: 20px !important; padding-right: 20px !important; padding-top: 16px; padding-bottom: 16px`), tipografía serif (`Georgia, "Times New Roman", serif`), interlineado `1.68`, espaciado entre párrafos (`margin-bottom: 0.9em`) y `max-width: 100% !important` para evitar desbordamientos.
  - En `viewerRef`: cambiado `px-1 sm:px-4 md:px-8` a `px-0 md:px-8` para que `clientWidth` coincida 1:1 con el ancho de pantalla en móvil.

---

## 3. Nueva cabecera móvil

Archivo: `src/components/reader/BookReaderModal.tsx` (`md:hidden`)
- **Izquierda**: título del libro en serif editorial (`font-serif text-[16px] font-semibold truncate`) y nombre de la autora debajo (`text-[12.5px] truncate`, taupe en modo claro).
- **Derecha**: exclusivamente el botón de cierre (`X`, `min-w-[44px] min-h-[44px]`) en la esquina superior derecha.
- Respeta `env(safe-area-inset-top, 0px)`, utiliza fondo cálido `#FBF9F7/95` en modo claro (adaptado también a `sepia` y `dark`), altura compacta y cero superposición sobre el título.

---

## 4. Nueva distribución inferior móvil

Archivo: `src/components/reader/BookReaderModal.tsx` (`md:hidden`) y `src/components/reader/tts/TTSPlayer.tsx`
- Respetando `env(safe-area-inset-bottom, 0px)`, el pie móvil se divide en dos filas limpias:
  1. **Fila 1 — Progreso y navegación**: botón página anterior (`ChevronLeft`, `44×44px`), indicador de página clickeable (`currentPage/totalPages`), barra deslizadora en estética espresso/beige (`accent-[#38312B]`), porcentaje tabular (`progress%`) y botón página siguiente (`ChevronRight`, `44×44px`).
  2. **Fila 2 — Controles de lectura (`grid grid-cols-4`)**:
     - **Font settings (`Aa`)**: abre el popover de tema (`Light`/`Sepia`/`Dark`), tamaño de letra (`A-` / `Reset` / `A+`), temporizador y estado de guardado anclado inmediatamente sobre la barra inferior (`bottom-full mb-2`).
     - **Read aloud (`Volume2`)**: activa/desactiva el reproductor TTS (ajustado a `bottom-[112px] md:bottom-16` en `TTSPlayer.tsx` para no solaparse con la nueva barra inferior de 2 filas).
     - **Quotes (`QuoteIcon`)**: abre el panel de citas y notas, con punto indicador discreto cuando existen anotaciones.
     - **Fullscreen (`Maximize2`)**: activa el modo inmersivo a pantalla completa.
- Todos los controles tienen áreas táctiles mínimas de `44×44px`, fondo cálido, bordes sutiles y sin sombras pesadas.

---

## 5. Cambios responsive y desktop

- **360 px / 390 px / 430 px**:
  - `BookReaderModal` ocupa `100dvh` en flex vertical (`header` + `main flex-1 min-h-0` + `footer`), garantizando que la barra inferior nunca cubra el área de lectura y evitando doble scroll.
  - EPUB.js renderiza una única columna con `20px` de margen lateral a cada lado.
- **Desktop (`>= 768px`)**:
  - Se conservan intactos la cabecera completa (`hidden md:flex`), el pie de página (`hidden md:flex`), el padding `md:px-8` y la configuración `spread: 'auto'` con `minSpreadWidth: 860`.

---

## 6. Comportamiento PDF

- El visor PDF (`<iframe>` con `src="${activeFileUrl}#page=${currentPage}&toolbar=1"`) dentro de `main flex-1 min-h-0` se beneficia automáticamente de la cabecera más limpia y de la separación de altura sin solapamientos con la barra inferior, sin regresiones en navegación ni persistencia de página.

---

## 7. Resultados de pruebas y validaciones técnicas

| Comprobación | Comando | Resultado |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | **PASS** (0 errores) |
| ESLint | `npm run lint` | **PASS** (0 errores; solo 3 warnings preexistentes `react-hooks/exhaustive-deps` en `BookReaderModal.tsx`) |
| Tests | `npm test` | **PASS** (**33/33 tests aprobados** en 12 suites) |
| Build de producción | `npm run build` | **PASS** (exit code 0, 26 rutas + Middleware `34.2 kB`) |

---

## 8. Capturas y pendientes

- **Capturas automáticas**: Chrome Remote Debugging (`DevToolsActivePort`) no está habilitado en este equipo local, por lo que no se generaron capturas automáticas desde navegador. Se recomienda desplegar/probar en el dispositivo Android real con el EPUB de referencia para confirmar visualmente la página única y los controles inferiores.
- **Phase 2**: no iniciada; a la espera de revisión y aprobación.
