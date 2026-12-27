# LITHUB — MOBILE LIBRARY SCROLL FIX V1 REPORT

Fecha: 2026-12-27  
Alcance: Corrección exclusiva del bloqueo de scroll vertical en la pantalla principal de Library en PWA móvil instalada, sin cambios visuales, de espaciado, de funcionalidades ni del lector EPUB.

---

## 1. Causa raíz identificada

En `src/styles/globals.css` confluían dos reglas CSS que, combinadas en Android Chrome en modo PWA instalada (`display-mode: standalone`), bloqueaban el scroll vertical desde cualquier zona del contenido principal:

1. **Contenedor de scroll duplicado en `body` (`src/styles/globals.css` líneas 21–29)**:
   ```css
   html,
   body {
     overflow-x: hidden;
     ...
   }
   ```
   De acuerdo con la especificación CSS Overflow, declarar `overflow-x: hidden` simultáneamente en `html` y `body` hace que `body` calcule `overflow-y: auto` y se convierta en un **contenedor de scroll anidado** independiente del viewport (`html`). Como `body` crece para contener todo `<main>`, no tiene desbordamiento propio (`scrollHeight === clientHeight`).

2. **Bloqueo de encadenamiento de scroll en PWA standalone (`src/styles/globals.css` líneas 190–194)**:
   ```css
   @media (display-mode: standalone) {
     body {
       overscroll-behavior-y: contain;
     }
   }
   ```
   Al aplicarse `overscroll-behavior-y: contain` sobre `body` (que actuaba como contenedor de scroll anidado), Android Chrome impedía que los gestos táctiles iniciados sobre cualquier hijo en flujo normal (`<main>`: portada de `Continue Reading`, huecos entre secciones, `Want to Read`, `Finished`) se encadenaran hacia el viewport raíz (`html`).
   Por el contrario, `MobileBottomNav` usa `position: fixed` (anclado directamente al viewport fuera del flujo de scroll de `body`), motivo exacto por el cual deslizar desde la barra inferior sí desplazaba la página.

Adicionalmente se auditó `layout.tsx`, `dashboard/page.tsx`, `Navbar.tsx`, `MobileBottomNav.tsx`, `Footer.tsx` y los listeners globales (`touchstart`/`touchmove`/`pointermove`/`wheel`): no existía ningún overlay transparente ni listener global bloqueando el scroll en `/dashboard`.

---

## 2. Archivos modificados

| Archivo | Cambio realizado |
|---|---|
| `src/styles/globals.css` | Sustituido `overflow-x: hidden` en `html, body` por `overflow-x: clip`, añadido `overflow-y: visible` en `body` y movido `overscroll-behavior-y: contain` de `body` a `html` dentro de `@media (display-mode: standalone)`. |

---

## 3. Solución aplicada

- **`overflow-x: clip` en `html, body` + `overflow-y: visible` en `body`**: previene cualquier desbordamiento horizontal **sin** convertir `body` en un contenedor de scroll secundario, dejando a `html` (el viewport del documento) como único contenedor de scroll vertical.
- **`overscroll-behavior-y: contain` en `html` (standalone)**: conserva el control de overscroll/pull-to-refresh en la PWA instalada sin bloquear el encadenamiento táctil desde el contenido principal.
- **Cero impacto visual ni funcional**: no se modificaron dimensiones, márgenes, espaciados, navegación fija (`MobileBottomNav`), desktop ni los gestos del lector EPUB.

---

## 4. Resultados de las validaciones

| Comprobación | Comando | Resultado |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | **PASS** (0 errores) |
| ESLint | `npm run lint` | **PASS** (0 errores; solo 3 warnings preexistentes en `BookReaderModal.tsx`) |
| Tests | `npm test` | **PASS** (**39/39 tests aprobados** en 14 suites) |
| Build de producción | `npm run build` | **PASS** (exit code 0, 26 rutas + Middleware `34.2 kB`) |

---

## 5. Limitaciones de las pruebas realizadas

- Al no haber un dispositivo físico Android PWA conectado ni Chrome Remote Debugging habilitado en este entorno local, la verificación táctil directa (deslizar desde la portada de `Continue Reading`, espacios entre secciones, `Want to Read`, `Finished` y barra inferior fija) debe confirmarse en el dispositivo Android tras desplegar el cambio.
