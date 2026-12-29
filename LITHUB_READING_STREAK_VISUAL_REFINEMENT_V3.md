# LITHUB — Reading Streak Visual Refinement V3

**Fecha:** 2026-12-28  
**Alcance:** Refinamiento visual exclusivo de `src/components/ReadingStreakSection.tsx` (encabezado en dos columnas + icono animado `FlameIcon`).  
**Sin cambios en:** Lógica de Reading Streak (`src/lib/reading-streak.ts`), `LoanRecordsSection`, persistencia, APIs ni otras secciones.

---

## 1. Librería seleccionada: `iconimotion` (`v2.5.0`)

Se evaluó e integró directamente **`iconimotion@2.5.0`** (`iconimotion/general` + `iconimotion/styles.css`):

- **Compatibilidad verificada:** `peerDependencies: { "react": ">=18" }` — plenamente compatible con **React 19** y **Next.js 15** (SSR y build estático sin errores).
- **Dependencias:** **0 dependencias transitivas** (`added 1 package`) y animaciones en **CSS puro** sin runtime JS de animación.
- **Componente utilizado:** `FlameIcon` importado desde el subpath tree-shakable `iconimotion/general`.
- **Configuración visual y de accesibilidad:**
  - `size={64}` dentro de un contenedor fijo `w-16 h-16 shrink-0` (evita cualquier desplazamiento de layout o cambio de tamaño).
  - `variant="duotone"` con color terracota/coral apagado (`color="#C86D4B"`, `secondaryColor="#DF9270"`, `secondaryOpacity={0.36}`, `strokeWidth={1.55}`), en armonía con la paleta espresso/crema/taupe de LitHub.
  - `accent="sway"` con `accentDuration={1800}` y `trigger={['loop', 'hover']}`: balanceo orgánico suave anclado a la base de la llama (`transform-origin: 50% 100%`), sin sonido.
  - `reducedMotion="user"`: respeta automáticamente `@media (prefers-reduced-motion: reduce)`.

---

## 2. Composición del encabezado en dos columnas

En `src/components/ReadingStreakSection.tsx`:
- **Columna izquierda:** `FlameIcon` de `64 px` centrado verticalmente respecto a las dos líneas de texto, abarcando visualmente tanto el título como el contador.
- **Columna derecha:**
  - Línea 1: **`Streak`** en tipografía serif editorial (`font-serif text-[30px] sm:text-[32px] font-semibold text-[#38312B] leading-[1.08]`).
  - Línea 2: **`{N} day` / `{N} days`** en sans-serif (`text-[16px] text-[#81766D] tabular-nums`).
- **Calendario semanal intacto:** Se mantienen debajo los 7 círculos en una sola fila (`Mon`–`Sun`), relleno espresso `#38312B` para días leídos, crema `#F3EFE8` con borde sutil `#EAE4DE` para días sin lectura y borde destacado para hoy, sin checks ni símbolos interiores.

---

## 3. Archivos modificados

- `package.json` / `package-lock.json` (añadida `iconimotion@^2.5.0`)
- `src/components/ReadingStreakSection.tsx`

---

## 4. Resultados de validación

| Validación | Resultado | Detalle |
| :--- | :--- | :--- |
| `npx tsc --noEmit` | **PASS** | 0 errores |
| `npm run lint` | **PASS** | 0 errores (3 warnings preexistentes en `BookReaderModal.tsx`) |
| `npm test` | **PASS** | **49/49 tests aprobados** en 16 suites |
| `npm run build` | **PASS** | 28/28 rutas compiladas + Middleware `34.2 kB` |
