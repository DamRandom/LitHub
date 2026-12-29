# LITHUB — Reading Streak Fire Icon Update

**Fecha:** 2026-12-28  
**Alcance:** Sustitución exclusiva del icono de fuego en `src/components/ReadingStreakSection.tsx` por el recurso oficial **Fire (`U+1F525`)** de **Google Noto Emoji Animation**.  
**Sin cambios en:** Cálculo de Reading Streak, tipografía/colores/tamaños de texto, indicadores semanales, `LoanRecordsSection`, persistencia ni APIs.

---

## 1. Recurso oficial utilizado

Fuente oficial: `https://googlefonts.github.io/noto-emoji-animation/` (Google Fonts Noto Emoji Animation — código `1f525`, Fire).

Se descargaron e integraron localmente en `public/assets/` (sin nuevas dependencias npm y con disponibilidad completa incluso en modo PWA offline):

| Archivo local | Origen oficial | Formato y propósito | Tamaño |
| :--- | :--- | :--- | :--- |
| `public/assets/noto-fire.webp` | `https://fonts.gstatic.com/s/e/notoemoji/latest/1f525/512.webp` | **WebP animado** (`RIFF WEBP`, chunks `ANIM`/`ANMF`, 512×512) con transparencia alfa completa de 8 bits — recurso principal para Android Chrome, iOS Safari y navegadores modernos | 189.8 KB |
| `public/assets/noto-fire.gif` | `https://fonts.gstatic.com/s/e/notoemoji/latest/1f525/512.gif` | **GIF animado** (`GIF89a`, `NETSCAPE2.0`, 512×512) con fondo transparente — fallback universal en `<img>` | 475.2 KB |
| `public/assets/noto-fire-static.svg` | `https://fonts.gstatic.com/s/e/notoemoji/latest/1f525/emoji.svg` | **SVG estático oficial** de Noto Fire con fondo transparente — usado automáticamente cuando el usuario tiene activado `prefers-reduced-motion: reduce` | 2.5 KB |

---

## 2. Integración visual y accesibilidad

En `src/components/ReadingStreakSection.tsx`:
- Se empleó un elemento nativo `<picture>` dentro del contenedor fijo `w-16 h-16 shrink-0` (`64 × 64 px`, centrado verticalmente a la izquierda del bloque `Streak` + `{N} days`):
  - `<source srcSet="/assets/noto-fire-static.svg" media="(prefers-reduced-motion: reduce)" />`
  - `<source srcSet="/assets/noto-fire.webp" type="image/webp" />`
  - `<img src="/assets/noto-fire.gif" alt="" width={64} height={64} decoding="async" draggable={false} className="w-16 h-16 object-contain select-none pointer-events-none" />`
- **Cero desplazamientos de layout:** dimensiones explícitas (`64 × 64 px`) y `object-contain` preservando la relación de aspecto original (512×512 → 64×64, nítido en pantallas 3x/Retina sin deformación).
- **Transparencia:** preservada en los tres formatos (alfa suave en WebP y SVG, transparencia en GIF).
- **Compatibilidad Android Chrome:** WebP animado nativo (con fallback GIF animado) sin depender de JS ni reproductores externos.

---

## 3. Resultados de validación

| Validación | Resultado | Detalle |
| :--- | :--- | :--- |
| Verificación binaria de assets | **PASS** | `noto-fire.webp` (`RIFF WEBP` + `ANIM`/`ANMF`), `noto-fire.gif` (`GIF89a` + `NETSCAPE2.0`), `noto-fire-static.svg` (SVG válido) |
| `npx tsc --noEmit` | **PASS** | 0 errores |
| `npm run lint` | **PASS** | 0 errores y 0 warnings en `ReadingStreakSection.tsx` (solo 3 warnings preexistentes en `BookReaderModal.tsx`) |
| `npm test` | **PASS** | **49/49 tests aprobados** en 16 suites |
| `npm run build` | **PASS** | 28/28 rutas compiladas + Middleware `34.2 kB` (`/dashboard` redujo su peso a `20.3 kB` al retirar `iconimotion`) |
