# LITHUB — MOBILE READER INTERACTION REFINEMENT V1 REPORT

Fecha: 2026-12-27  
Alcance: Rediseño de las interacciones táctiles del lector móvil (estilo Kindle) en `BookReaderModal.tsx` con un módulo puro de clasificación de gestos (`readerGestures.ts`) y pruebas unitarias dedicadas (`tests/reader-gestures.test.ts`), manteniendo intacto el comportamiento desktop y sin modificar almacenamiento, progreso, APIs ni otras secciones de la aplicación.

---

## 1. Archivos modificados y creados

| Archivo | Rol |
|---|---|
| `src/components/reader/readerGestures.ts` (nuevo) | Lógica pura y testeable de cálculo de zonas laterales, detección de eje (horizontal vs vertical), clasificación mutuamente excluyente de swipe/tap/toggle y expansión de límites de palabra para selección por pulsación prolongada. |
| `src/components/reader/BookReaderModal.tsx` | Eliminación de listeners duplicados en EPUB.js, centralización y limpieza de eventos del iframe, zonas laterales estrechas, swipe horizontal, toque central para mostrar/ocultar controles overlay sin reflow, y selección controlada por pulsación prolongada de 500 ms. |
| `tests/reader-gestures.test.ts` (nuevo) | 5 pruebas unitarias automatizadas para zonas laterales, edge taps, toque central, swipes horizontales, bloqueo vertical, bloqueo durante selección/pulsación prolongada y expansión de límites de palabra. |

---

## 2. Estrategia de eventos y compatibilidad con EPUB.js

### Problema detectado en la auditoría previa
Existían **3 fuentes simultáneas** escuchando los mismos eventos táctiles:
1. `rendition.on('touchstart' / 'touchmove' / 'touchend' / 'touchcancel')`
2. `doc.addEventListener('touchstart' / ...)` dentro de `rendition.hooks.content.register`
3. `mainContainerRef` `onTouchStart / onTouchMove / onTouchEnd / onTouchCancel`

Esto provocaba disparos duplicados y riesgo de dobles pasos de página.

### Nueva arquitectura centralizada
- **Eliminados** los 4 listeners `rendition.on('touch*')`.
- **Para EPUB**: los eventos táctiles, `contextmenu`, `selectionchange` y ratón desktop se registran **únicamente** en `contents.document` dentro de `rendition.hooks.content.register`, con:
  - Control de duplicados por documento mediante `WeakSet<Document>` (`boundDocs`).
  - Traducción exacta de coordenadas internas del iframe al contenedor principal (`iframeRect + rawX - containerRect`).
  - Registro de todas las funciones de limpieza en `docCleanups[]`, ejecutadas automáticamente al cambiar de libro, destruir la rendition o cerrar el lector.
- **Para vistas no-EPUB (PDF / libro físico)**: `mainContainerRef` atiende los eventos táctiles solo cuando `!isEpub`, evitando cualquier colisión con el iframe EPUB.
- **Debounce de cambio de página**: `lastPageTurnAtRef` (`240 ms`) garantiza que ningún gesto pueda disparar dos llamadas a `rendition.next()` / `rendition.prev()`.
- **Desktop (`>= 768px`)**: conserva intactos `mouseup`, `mousedown`, selección libre de texto, atajos de teclado y barras fijas.

---

## 3. Zonas táctiles y umbrales utilizados

Definidos en `DEFAULT_GESTURE_THRESHOLDS` (`src/components/reader/readerGestures.ts`):

| Parámetro | Valor | Comportamiento |
|---|---|---|
| **Zonas laterales (izquierda/derecha)** | `16%` del ancho, acotado entre **`44 px` y `68 px`** | Pegadas a los márgenes reales (`~57.6px` en 360px, `~62.4px` en 390px, `68px` en 430px). Tocar el borde izquierdo retrocede (`rendition.prev()`); tocar el borde derecho avanza (`rendition.next()`). |
| **Zona central** | Todo el área entre `edgeW` y `width - edgeW` (~68% central) | Tocar el centro alterna `mobileControlsVisible` (`Visible ↔ Oculto`) sin cambiar de página ni provocar saltos de layout. |
| **Bloqueo de eje (`swipeLockPx`)** | `10 px` | Si `|dy| > |dx| * 1.15` bloquea vertical y no navega; si `|dx| > |dy| * 1.25` bloquea horizontal y cancela la pulsación prolongada. |
| **Umbral de swipe horizontal** | `>= 42 px` (o `>= 24 px` con velocidad `>= 0.28 px/ms`) | Deslizar derecha→izquierda avanza una página; izquierda→derecha retrocede una página. Mutuamente excluyente con el tap. |
| **Umbral de toque limpio** | `<= 12 px` de movimiento y `<= 350 ms` | Clasificado en borde izquierdo, borde derecho o centro. |
| **Pulsación prolongada (`longPressMs`)** | **`500 ms`** | Dentro del rango 450–600 ms; se cancela de inmediato si el dedo se desplaza > 10 px o se levanta antes. |
| **Debounce de paso de página** | `240 ms` | Evita dobles saltos por un mismo gesto. |

---

## 4. Mostrar y ocultar controles sin saltos de layout

- En móvil (`< md`), el lienzo de lectura ocupa el 100% de la pantalla en todo momento (`main flex-1 min-h-0`).
- La cabecera superior (título, autora, cerrar) y la barra inferior (progreso + 4 controles: `Aa`, TTS, Quotes, Fullscreen) se renderizan como capas **overlay** (`absolute top-0 inset-x-0` y `absolute bottom-0 inset-x-0`) con transición rápida (`duration-200 ease-out`, `translate-y` + `opacity` + `pointer-events-none` al ocultarse).
- Al ocultarse, la página ocupa toda la pantalla sin barras flotantes, sin reflow de EPUB.js y sin alterar el progreso ni la posición de lectura (`lastCfi`).

---

## 5. Comportamiento de selección prolongada y prevención de comportamientos nativos

- **Por defecto en móvil (`< 768px`)**: los estilos inyectados en el documento EPUB aplican `-webkit-touch-callout: none !important`, `-webkit-user-select: none !important`, `user-select: none !important` y `-webkit-tap-highlight-color: transparent !important`, además de `e.preventDefault()` en `contextmenu`.
- **Toque simple**: no selecciona palabras, no dispara Google Search ni el menú contextual nativo de Android Chrome, y no abre la barra de citas/notas (los handlers `mouseup` y `rendition.on('selected')` quedan restringidos a desktop o a selección móvil explícita).
- **Pulsación prolongada (500 ms)**:
  1. Activa temporalmente la clase `html.lithub-selecting` (`user-select: text !important`).
  2. Localiza el punto exacto con `doc.caretRangeFromPoint` (Chrome/Safari) o `doc.caretPositionFromPoint` (fallback), expande a límites de palabra con `findWordBoundaries` y aplica la selección programática.
  3. Abre la barra personalizada de LitHub (**Quote** / **Note** / **Close**).
  4. Al guardar cita/nota, pulsar cerrar o realizar un toque simple fuera de la selección, `clearMobileSelection()` limpia la selección y retira `html.lithub-selecting`.

---

## 6. Pruebas realizadas y validación técnica

| Comprobación | Comando | Resultado |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | **PASS** (0 errores) |
| ESLint | `npm run lint` | **PASS** (0 errores; solo 3 warnings preexistentes en `BookReaderModal.tsx`) |
| Tests automatizados | `npm test` | **PASS** (**39/39 tests aprobados** en 14 suites, incluyendo 5 pruebas nuevas de gestos en `tests/reader-gestures.test.ts`) |
| Build de producción | `npm run build` | **PASS** (exit code 0, 26 rutas + Middleware `34.2 kB`) |

---

## 7. Posibles limitaciones de Android / iOS y pruebas pendientes en dispositivo físico

- **Validación en dispositivo físico pendiente**: no se dispone de dispositivo Android Chrome / iOS Safari conectado ni de Chrome Remote Debugging activo en este entorno, por lo que **no se declara validación táctil real en dispositivo físico** en este informe. Es necesario comprobar en Android Chrome e iOS Safari tras desplegar:
  1. Que el toque simple sobre palabras no invoca Google Search / Touch to Search.
  2. Que la pulsación prolongada de 500 ms selecciona la palabra y abre la barra Quote/Note de forma cómoda.
  3. Que en iOS Safari los gestos de swipe cerca del borde extremo izquierdo no compitan con el gesto nativo de "volver atrás" del sistema (el área de swipe central funciona en todo el ancho).
  4. Comportamiento en límite de primera y última página del EPUB y junto al reproductor TTS.
