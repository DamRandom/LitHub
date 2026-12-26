# LITHUB — PHASE 0: AUDITORÍA TÉCNICA, FUNCIONAL Y VISUAL COMPLETA

> **Fecha de auditoría:** 2026-12-25  
> **Alcance:** Inspección integral de solo lectura del repositorio `d:\AI\Projects\lithub` (frontend, backend, base de datos, lector digital + TTS, sistema visual, UX, seguridad, rendimiento y calidad).  
> **Restricción cumplida:** No se modificó ningún archivo de código fuente, no se instalaron dependencias ni se realizaron commits/pushes.  
> **Nota de transparencia sobre comprobaciones en entorno:**  
> - `npx tsc --noEmit` ejecutado: **0 errores**.  
> - `npm run lint` ejecutado: **0 errores, 3 warnings** (`react-hooks/exhaustive-deps` en `BookReaderModal.tsx`).  
> - `npm run build` ejecutado en sandbox sin red: **falló al descargar la fuente `Outfit` desde Google Fonts (`next/font/google`)**.  
> - `npm audit --omit=dev` ejecutado en sandbox sin red: **bloqueado por política de red (`403 Forbidden` al registro npm)**.  
> - Inspección visual en navegador vivo (`http://localhost:3000`): **no pudo conectarse a Chrome** porque Chrome DevTools Remote Debugging no estaba habilitado en el equipo (`DevToolsActivePort` no encontrado). Por tanto, el análisis visual y responsive se basa en auditoría exhaustiva del código fuente (`globals.css`, layouts, clases Tailwind, componentes y hooks); los Core Web Vitals reales se marcan como `[UNKNOWN]`.

### Leyenda de clasificación
- **`[OK]`**: Implementado y funcionando.
- **`[PARTIAL]`**: Implementado parcialmente.
- **`[BROKEN]`**: Implementado, pero presenta errores funcionales graves.
- **`[MISSING]`**: No existe.
- **`[IMPROVEMENT]`**: Funciona, pero necesita mejoras.
- **`[UNKNOWN]`**: No se pudo verificar en tiempo de ejecución.
- **Prioridades:** `CRITICAL` | `HIGH` | `MEDIUM` | `LOW`

---

## 1. Resumen ejecutivo

**LitHub** es una aplicación web full-stack construida con **Next.js 15 (App Router)**, **React 19**, **TypeScript 5**, **Tailwind CSS 4** y **Prisma + PostgreSQL (Neon)** orientada a la gestión de biblioteca personal y lectura digital integrada (EPUB, PDF y seguimiento de libros físicos), con un modo invitado local y un lector EPUB propio que incluye Text-to-Speech (TTS).

El proyecto tiene una **base funcional sólida para un MVP temprano** y una estética cuidada (minimalismo editorial claro con sombras multicapa, efecto 3D de lomo en portadas y transiciones con Framer Motion), además de un esfuerzo técnico notable en el subsistema de lectura y TTS (resaltado de frases con CSS Custom Highlight API, Wake Lock y temporizador de sesiones con detección de inactividad).

Sin embargo, la auditoría reveló **bloqueadores críticos para producción y seguridad** que deben resolverse antes de añadir nuevas funcionalidades:

1. **Seguridad (IDOR y XSS almacenado):** `POST /api/notes` y `POST /api/quotes` no validan que `bookId` pertenezca al usuario autenticado, permitiendo inyectar notas/citas en libros de otros usuarios (que además se exponen en `GET /api/books/[id]`). Lo mismo ocurre con `sagaId` en `POST/PUT /api/books`. Además, `POST /api/upload/extract` deriva la extensión de portada directamente del MIME del EPUB, permitiendo escribir archivos `.svg` ejecutables en `public/uploads/covers/` (Stored XSS), y `prisma/lithub.db` sigue rastreado en Git.
2. **Incompatibilidad de subida de archivos en producción (Vercel):** `/api/upload` devuelve `501` en producción y `/api/upload/extract` carece de esa guarda y falla con `500 (EROFS)` al intentar escribir en `public/uploads/`. No existe almacenamiento en la nube (Vercel Blob / S3 / R2).
3. **Persistencia rota en sesiones de lectura y estadísticas:** Aunque existe el modelo `ReadingSession` en Prisma, **no existe ningún endpoint `/api/sessions`**. `AppContext` inicializa `sessions: []` al recargar y guarda en `localStorage('lithub_data')`, clave que `AuthProvider` borra en cada carga. Como resultado, las sesiones y 3 de los 4 KPIs + gráfico de `/stats` se resetean a `0` al recargar para usuarios autenticados.
4. **Bugs críticos en el lector digital:** El auto-avance de página en TTS está roto por una condición de carrera (`status` pasa a `'loading'` antes de validarse `!== 'playing'`); los eventos táctiles están registrados 3 veces (doble paso de página en móvil); el límite `currentPage <= 1 / >= totalPages` bloquea páginas válidas de EPUB; `lastOpenedAt` se envía pero `PUT /api/books/[id]` lo ignora; faltan Tabla de Contenidos (TOC), marcadores, resaltados persistentes y guardado de preferencias de lectura.
5. **UX fragmentada e idioma inconsistente:** Bucle de redirección para invitados al hacer clic en "Sign up" / "Sign In" (no limpia `isGuest`), mezcla severa de inglés y español incluso dentro del mismo componente, y edición de notas solo en memoria (se pierde al recargar).

---

## 2. Stack tecnológico

### 2.1 Core y versiones (`package.json`)

| Categoría | Tecnología | Versión (`package.json`) | Propósito / Estado |
| :--- | :--- | :--- | :--- |
| Framework Full-Stack | `next` | `^15.5.24` | App Router, API Routes, SSR/CSR, `next/font`, `next/image` `[OK]` |
| UI Runtime | `react`, `react-dom` | `^19.0.0` | Interfaz de usuario (Client Components predominantes) `[OK]` |
| Lenguaje | `typescript` | `^5` | Tipado estricto (`strict: true` en `tsconfig.json`) `[OK]` |
| Estilos | `tailwindcss`, `@tailwindcss/postcss` | `^4` | Utilidades CSS v4 vía PostCSS `[OK]` |
| ORM y Base de Datos | `prisma`, `@prisma/client` | `^6.19.3` | ORM conectado a PostgreSQL (Neon) `[OK]` |
| Autenticación | `jsonwebtoken`, `bcryptjs` | `^9.0.2`, `^3.0.2` | JWT en cookie HttpOnly y hash de contraseñas `[OK]` |
| Lector EPUB | `epubjs` | `^0.3.93` | Renderizado EPUB cliente en `BookReaderModal.tsx` `[OK]` |
| Extracción metadatos | `epub2`, `pdf-parse` | `^3.0.2`, `^2.4.5` | Parsing de EPUB (funciona) y PDF (API v2 incompatible en código) `[PARTIAL]` |
| Animaciones | `framer-motion` | `^12.12.1` | Transiciones, `AnimatePresence`, `layoutId` `[IMPROVEMENT]` |
| Gráficos | `recharts` | `^3.10.0` | Gráfico de barras mensual en `Stats.tsx` `[OK]` |
| Iconografía | `lucide-react`, `react-icons` | `^0.487.0`, `^5.5.0` | Iconos vectoriales (mezclados con PNGs, SVG inline y emojis) `[IMPROVEMENT]` |
| Linting | `eslint`, `eslint-config-next`, `@eslint/eslintrc` | `^9`, `^15.5.24`, `^3` | Flat config (`eslint.config.mjs`) `[OK]` |

### 2.2 Dependencias sin uso o redundantes (`package.json`)
- `bcrypt` (`^5.1.1`) y `@types/bcrypt` (`^5.0.2`): **Sin uso** en `src/` (duplica `bcryptjs`). `[IMPROVEMENT]` (`LOW`)
- `@react-oauth/google` (`^0.12.1`): **Sin uso** en todo el proyecto. `[IMPROVEMENT]` (`LOW`)
- `better-sqlite3` (`^13.0.3`) y `@types/better-sqlite3` (`^9.6.0`): Solo usados en el script puntual `prisma/migrate-data.mjs`. `[IMPROVEMENT]` (`LOW`)
- `@types/pdf-parse` (`^1.1.5`): Instalado en `dependencies` (en lugar de `devDependencies`) y corresponde a v1, mientras `pdf-parse` está en `^2.4.5`. `[BROKEN]` (`MEDIUM`)

### 2.3 Configuración de desarrollo y producción
- **`next.config.ts`**: Vacío (`const nextConfig = {};`). Sin configuración de `images.remotePatterns`, cabeceras de seguridad ni límites de body.
- **`tsconfig.json`**: `strict: true`, alias `@/* -> ./src/*`. Contiene una entrada anómala en `include`: `".next/node generateHash.js"`.
- **`vercel.json`**: `buildCommand: "prisma generate && next build"`, `installCommand: "npm install"`, `framework: "nextjs"`. No ejecuta `prisma migrate deploy` automáticamente en despliegue.
- **`.gitignore`**: Ignora `.env*`, `*.db*`, `/public/uploads/`. **Inconsistencia:** `prisma/lithub.db` ya estaba trackeado en Git antes de añadirse la regla, y `sample-books.ts` depende de `/public/uploads/` que está ignorado.
- **Estado Git actual:** Existe 1 archivo con cambios sin commitear en el workspace (`M src/components/reader/BookReaderModal.tsx`, +66/-18 líneas).

---

## 3. Arquitectura y estructura

### 3.1 Estructura de carpetas y archivos

```text
d:\AI\Projects\lithub/
├── prisma/
│   ├── schema.prisma                         # Esquema PostgreSQL (6 modelos)
│   ├── migrations/20261021_init_postgresql/  # Migración inicial PostgreSQL
│   ├── migrate-data.mjs                      # Script puntual SQLite -> PostgreSQL
│   ├── lithub.db                             # [!] SQLite legado aún trackeado en Git (660 KB)
│   └── lithub.db.backup                      # Respaldo local sin trackear (660 KB)
├── public/
│   ├── data/                                 # authors.json, books.json, sagas.json (vacíos: [])
│   ├── images/                               # Portadas legacy, iconos PNG, empty states sin uso
│   ├── logo/                                 # 5 variantes de logo (solo lithub.png en uso)
│   ├── sample_books/                         # EPUBs duplicados con nombres Z-Library
│   └── uploads/{books,covers}/               # Almacenamiento local (ignorado por Git, falla en Vercel)
└── src/
    ├── app/
    │   ├── layout.tsx                        # RootLayout: AuthProvider -> AppProvider, fuente Outfit
    │   ├── page.tsx                          # Auth unificado (Sign In / Register / Guest)
    │   ├── dashboard/page.tsx                # Hub principal de biblioteca
    │   ├── collections/page.tsx              # Vista independiente de Colecciones
    │   ├── quotes/page.tsx                   # Vista independiente de Citas
    │   ├── stats/page.tsx                    # Vista independiente de Estadísticas
    │   ├── profile/page.tsx                  # Edición de perfil de usuario
    │   ├── login/page.tsx                    # Stub de redirección a / o /dashboard
    │   ├── register/page.tsx                 # Stub de redirección a / o /dashboard
    │   ├── users/page.tsx                    # Stub de redirección incondicional a /dashboard
    │   └── api/                              # 16 Route Handlers (auth, books, collections, notes, quotes, upload)
    ├── components/
    │   ├── *.tsx                             # 15 componentes de dominio (AddBookModal, BookDetailModal, etc.)
    │   ├── reader/                           # BookReaderModal.tsx + tts/ (4 archivos)
    │   ├── ui/                               # Input, SearchInput, SortDirectionButton, SortSelect
    │   └── users/                            # 3 modales huérfanos (sin uso)
    ├── lib/
    │   ├── auth-context.tsx                  # Estado global de autenticación y modo invitado
    │   ├── auth-jwt.ts                       # Firma/verificación JWT + bcryptjs + getSessionUser()
    │   ├── context.tsx                       # Estado global de datos (books, collections, quotes, notes, sessions) + lector
    │   ├── prisma.ts                         # Singleton PrismaClient
    │   ├── sample-books.ts                   # Datos semilla del modo invitado
    │   ├── store.ts                          # Interfaces TS (L1-79) + 220 líneas de código muerto localStorage
    │   └── auth-store.ts                     # [MUERTO] Store localStorage legacy con contraseñas en texto plano
    ├── styles/globals.css                    # Variables CSS, gradientes, .lithub-card, .book-spine-effect
    └── types/
        ├── user.ts                           # Tipos de usuario (con drift respecto a Prisma/API)
        └── book.ts                           # [MUERTO] Interfaz Book legacy sin importar
```

### 3.2 Arquitectura general y patrones
- **Monolito Full-Stack Next.js App Router:** Frontend 100% Client Components (`'use client'` en todas las páginas y componentes; solo `src/app/layout.tsx` es Server Component) comunicándose vía `fetch` con API Route Handlers (`src/app/api/**`) que consultan directamente a Prisma (sin capa de servicios ni repositorios).
- **Gestión de estado:** React Context dual en `src/app/layout.tsx`:
  1. `AuthProvider` (`src/lib/auth-context.tsx`): maneja `currentUser`, `isAuthenticated`, `isGuest`, `isLoading`, y operaciones `/api/auth/*`.
  2. `AppProvider` (`src/lib/context.tsx`): almacena `data` (`books`, `collections`, `quotes`, `notes`, `sessions`), `activeReaderBook` y monta globalmente `<BookReaderModal />` (`lines 581-587`).
- **Actualizaciones optimistas sin rollback fiable:** En `src/lib/context.tsx`, `updateBook`, `deleteBook`, `updateCollection`, `deleteCollection`, `updateQuote`, `deleteQuote` y `deleteNote` actualizan estado local y disparan `fetch` sin verificar `res.ok`. Si el servidor responde `4xx/5xx`, `fetch` no lanza excepción y el estado visual queda desincronizado de la BD.
- **Hooks personalizados:** Únicamente `useAuth()` (`auth-context.tsx`), `useApp()` (`context.tsx`) y `useSpeechSynthesis()` (`src/components/reader/tts/useSpeechSynthesis.ts`).
- **Separación Frontend / Backend:** Débil en validación y tipado. No existe esquema compartido (ej. Zod), ni `src/middleware.ts` para protección centralizada de rutas, ni capa de servicios/repositorios en backend.

---

## 4. Inventario de funcionalidades

| Funcionalidad | Ubicación | Cómo funciona / Componentes y servicios | Fuente de datos | Estado | Prioridad | Problemas detectados |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| **Autenticación (Login / Registro / Logout)** | `src/app/page.tsx`, `src/lib/auth-context.tsx`, `src/app/api/auth/*` | Formulario unificado en `/`; cookie HttpOnly JWT (30 días) con `bcryptjs`. | Real (PostgreSQL + JWT) | `[PARTIAL]` | `HIGH` | Sin rate-limit; password mín. 4 chars; `usuario` case-sensitive; `logout()` sin `await` en `Navbar.tsx:64-68`. |
| **Modo Invitado (Guest Mode)** | `src/app/page.tsx`, `src/lib/auth-context.tsx`, `src/lib/sample-books.ts` | Bandera `sessionStorage('lithub_guest')` + datos en `localStorage('lithub_guest_data')` precargados con 2 EPUBs de Erin Beaty. | Simulado / `localStorage` | `[BROKEN]` | `HIGH` | Bucle de redirección al pulsar "Sign up" (`dashboard/page.tsx:56`) o "Sign In" (`Navbar.tsx:223`) sin salir de invitado; `updateCollection`/`deleteCollection` disparan API 401; portadas/EPUBs en `/public/uploads/` ignorados por Git. |
| **Biblioteca — Continuar Leyendo** | `src/components/ContinueReading.tsx` | Muestra el libro activo más reciente (`status === 'reading'` y `lastOpenedAt || progress > 0`), barra de progreso y selector de otros libros activos. | Real API / `localStorage` invitado | `[IMPROVEMENT]` | `MEDIUM` | `lastOpenedAt` no persiste en BD (`PUT /api/books/[id]` lo ignora), alterando el orden de libros recientes tras recargar. |
| **Biblioteca — Por Leer (Want to Read)** | `src/components/BooksToReadLater.tsx` | Estantería horizontal + modal "All books to read" cuando hay `> 4` libros. | Real API / `localStorage` invitado | `[PARTIAL]` | `MEDIUM` | Filtra excluyendo solo `finished` y `reading` activos, por lo que **libros `abandoned` aparecen aquí** (`L19-23`); acciones hover-only inaccesibles en móvil; `document.body.style.overflow = 'hidden'` sin cleanup (`L25-27`). |
| **Biblioteca — Libros Terminados** | `src/components/FinishedBooks.tsx` | Lista libros con `status === 'finished'`, valoración en estrellas, fecha y botón "Releer". | Real API / `localStorage` invitado | `[PARTIAL]` | `MEDIUM` | `handleReread` (`L16-24`) no hace `await` ni limpia `epub_cfi_${book.id}` y pasa el `book` obsoleto al lector; off-by-one en fechas UTC (`L103`); sin búsqueda/filtros. |
| **Alta de Libros y Extracción de Metadatos** | `src/components/AddBookModal.tsx`, `/api/upload/extract`, `/api/upload`, `POST /api/books` | Drag & drop de `.epub`/`.pdf` que extrae metadatos y portada, o alta manual de libro físico. | Real API + disco local / `localStorage` | `[BROKEN]` | `CRITICAL` | Falla en Vercel (FS solo lectura); doble subida del archivo (duplica archivos en disco); `pdf-parse` v2 incompatible; XSS en extensión de portada EPUB; asigna `rating: 5` automático a libros terminados (`L224`); usa `alert()` (`L94`); cierra sin aviso si `addBook` falla. |
| **Ficha y Detalle de Libro** | `src/components/BookDetailModal.tsx`, `/api/books/[id]` | Modal con portada, estado, slider de progreso, rating 1-5, favorito, sinopsis, pestañas (`Info`, `Notes`, `Quotes`, `Sessions`) y borrado con confirmación. | Real API / `localStorage` invitado | `[PARTIAL]` | `MEDIUM` | **No permite editar metadatos** (título, autor, portada, páginas, descripción, tags, colección, ISBN) tras crear el libro; mezcla inglés/español; `deleteBook` deja `notes` y `sessions` huérfanos en estado cliente. |
| **Lector Digital Integrado + TTS** | `src/components/reader/BookReaderModal.tsx`, `src/components/reader/tts/*` | Visor EPUB (`epubjs`), visor PDF (`<iframe>`), seguimiento físico, temas, tamaño de fuente, citas/notas por selección, temporizador de sesión y TTS. | Híbrido (BD para progreso/citas/notas; `localStorage` para CFI y prefs TTS) | `[PARTIAL]` | `CRITICAL` | Ver Sección 5 completa: auto-avance TTS roto, triple listener táctil, bloqueo en bordes de páginas EPUB, sin TOC/marcadores/resaltados/persistencia de tema y fuente, PDF inutilizable en móvil. |
| **Progreso de Lectura** | `BookReaderModal.tsx`, `BookDetailModal.tsx`, `PUT /api/books/[id]` | Porcentaje entero `0..100` en BD; posición exacta CFI solo en `localStorage`. | Real API (solo `%`) + `localStorage` (CFI) | `[PARTIAL]` | `HIGH` | Sin columna `lastCfi` en BD (no sincroniza posición exacta entre dispositivos); auto-save con debounce de 500ms se cancela al cerrar el modal (`L1528`). |
| **Notas de Libro** | `src/components/NotesList.tsx`, `BookReaderModal.tsx`, `/api/notes/*` | Crear y eliminar notas por libro y página/capítulo. | Real API (crear/borrar) / **Memoria (editar)** | `[BROKEN]` | `HIGH` | `updateNote` (`context.tsx:397-402`) solo muta memoria (no existe `PUT /api/notes/[id]` y ni siquiera guarda en invitado); IDOR en `POST /api/notes`; sin confirmación al borrar. |
| **Citas (Quotes)** | `src/components/Quotes.tsx`, `QuotesList.tsx`, `src/app/quotes/page.tsx`, `/api/quotes/*` | CRUD completo dentro del libro (`QuotesList`) y vista masonry global (`Quotes`) con búsqueda y filtro de favoritos. | Real API / `localStorage` invitado | `[PARTIAL]` | `HIGH` | IDOR en `POST /api/quotes`; vista global sin alta/edición/borrado; dobles comillas renderizadas (`Quotes.tsx:85-86`); sin confirmación al borrar. |
| **Colecciones / Listas Personales** | `src/components/Collections.tsx`, `src/app/collections/page.tsx`, `/api/collections/*` | Muestra tarjetas con portadas apiladas, búsqueda (nombre/autor/tags), ordenación y creación rápida por nombre. | Real API / `localStorage` invitado | `[PARTIAL]` | `HIGH` | **No se puede abrir una colección para ver/gestionar sus libros**, ni editar ni eliminar colecciones desde UI (pese a existir `PUT/DELETE /api/collections/[id]`); ignora `description` y `coverColor`. |
| **Historial / Sesiones de Lectura** | `src/components/SessionLogger.tsx`, `BookReaderModal.tsx`, `src/lib/context.tsx` | Registro manual en `BookDetailModal` y automático con temporizador + detección de inactividad (5 min) en el lector. | **Solo `localStorage` volátil** (modelo Prisma sin usar) | `[BROKEN]` | `CRITICAL` | No existe `/api/sessions`; `context.tsx:95` resetea `sessions: []` al recargar; `auth-context.tsx:30` borra `lithub_data` al iniciar. **Pérdida total de sesiones al recargar en usuarios autenticados.** |
| **Estadísticas de Lectura** | `src/components/Stats.tsx`, `src/app/stats/page.tsx` | Selector de año, 4 KPIs (libros, páginas, tiempo, meses activos) y gráfico mensual Recharts. | Derivado de `AppContext` | `[BROKEN]` | `CRITICAL` | 3 de 4 KPIs y todo el gráfico dependen de `data.sessions` (siempre `0` tras recargar para usuarios autenticados); sin estado vacío en gráfico. |
| **Perfil de Usuario** | `src/app/profile/page.tsx`, `PUT /api/auth/profile` | Edita nombre, apellido, edad, sexo, bio y contraseña. | Real (PostgreSQL) | `[IMPROVEMENT]` | `MEDIUM` | Cambio de contraseña sin verificar contraseña actual; sin subida de avatar; sin eliminación de cuenta; muestra texto técnico `"Primary Key"`. |
| **Marcadores y Favoritos** | `BookDetailModal.tsx`, `Quotes.tsx`, `QuotesList.tsx` | Booleano `favorite` en `Book` y `Quote`. | Real API / `localStorage` invitado | `[PARTIAL]` | `MEDIUM` | No existen marcadores de página/CFI en el lector; los libros marcados como favoritos **no tienen filtro ni vista dedicada** para consultarlos. |
| **Catálogo Global, Búsqueda y Filtros de Libros** | — | Solo existen búsquedas locales en `Collections` y `Quotes`. | N/A | `[MISSING]` | `HIGH` | No hay buscador global de libros en `/dashboard`, ni vista de catálogo completo, ni filtros por estado/formato/favoritos/etiquetas/autor, ni vista de `abandoned`. |
| **Categorías y Géneros** | `Book.tags` (`AddBookModal.tsx`), `Book.genres` (solo tipo en `store.ts:13`) | Tags libres separados por coma en alta de libro; `genres` no implementado. | Real (`tags` como JSON string) | `[MISSING]` | `MEDIUM` | Sin taxonomía de géneros ni navegación/filtrado por género o etiqueta. |
| **Reseñas y Valoraciones** | `BookDetailModal.tsx:167-180`, `FinishedBooks.tsx:89-99` | Estrellas 1-5 en libros terminados. | Real API | `[PARTIAL]` | `LOW` | Solo calificación numérica; no existen reseñas escritas. |
| **Recomendaciones** | — | No implementado. | N/A | `[MISSING]` | `LOW` | Sin motor ni UI de recomendaciones. |
| **Panel Administrativo (`/users`)** | `src/app/users/page.tsx`, `src/components/users/*` | `/users` redirige incondicionalmente a `/dashboard`; 3 modales huérfanos en `components/users/`. | N/A | `[MISSING]` | `LOW` | Funcionalidad desactivada dejando código muerto y sin RBAC real en API. |

---

## 5. Auditoría del lector digital (Prioritario)

Archivos auditados: `src/components/reader/BookReaderModal.tsx` (~2,700 líneas), `src/components/reader/tts/epubTextExtractor.ts` (346 líneas), `src/components/reader/tts/useSpeechSynthesis.ts` (806 líneas), `src/components/reader/tts/TTSPlayer.tsx` (496 líneas), `src/components/reader/tts/types.ts` (63 líneas), y rutas `/api/upload/*`.

### 5.1 Formatos soportados (declarados vs reales)
- **Declarados (`src/lib/store.ts:9`):** `'physical' | 'pdf' | 'epub'`. No soporta TXT, MOBI, AZW3, CBZ/CBR ni FB2.
- **EPUB (`BookReaderModal.tsx:306, 1939-1980`):** `[PARTIAL]` Renderizado con `epubjs` (`^0.3.93`). Soporta temas, tamaño de fuente, selección para citas/notas y TTS.
- **PDF (`BookReaderModal.tsx:307, 1981-1989`):** `[PARTIAL]` Usa un `<iframe src="${activeFileUrl}#page=${currentPage}&toolbar=1" />` nativo del navegador.
  - **Limitaciones críticas de PDF:** Sin `pdfjs-dist`; falla o descarga en iOS Safari y muchos navegadores Android; cambiar `#page=N` en un iframe ya cargado no navega de forma fiable; el scroll interno no actualiza `currentPage` ni `progress`; temas, tamaño de fuente, barra de selección y TTS **no funcionan** (aunque el botón "Escuchar" sigue visible).
- **Libro físico / sin archivo (`L1906-1938`):** `[OK]` Permite seguimiento manual de progreso/sesiones y adjuntar un `.epub`/`.pdf` en caliente.

### 5.2 Motor de renderizado (`epubjs`), redimensionado y memoria
- Carga por `fetch(activeFileUrl).then(r => r.arrayBuffer())` (`L1170-1180`) con fallback a URL directa.
- Configuración fija (`L1188-1194`): `flow: 'paginated'`, `spread: 'auto'`, `minSpreadWidth: 860`.
- **Iframe:** Sin endurecimiento explícito de sandbox; inyecta `<style id="lithub-epub-theme-fix">` directamente en `iframe.contentDocument` (`L247-293`).
- **Resize (`L1197-1231`):** `ResizeObserver` + `resize` + `orientationchange` llaman a `rendition.resize(w, h)` **sin debounce**, provocando recálculos costosos al redimensionar la ventana. `[IMPROVEMENT]` (`MEDIUM`)
- **Limpieza (`L1519-1542`):** Correcta destrucción de `rendition`, `book` y `ResizeObserver`. Fuga menor en `setTimeout` no limpiados de `showToast`, `triggerAutoSave` y `triggerPageTurn`.

### 5.3 Gestión de capítulos, páginas y navegación interna
- **Tabla de Contenidos (TOC) y capítulos:** `[MISSING]` (`CRITICAL`). Nunca se lee `epubBook.navigation` ni `toc`. El lector no muestra el capítulo actual ni permite saltar entre capítulos.
- **Generación de ubicaciones (`L1408-1435`):** `epubBook.locations.generate(600)` bloquea el render inicial cuando falta `savedCfi` y `0 < progress < 100` (`L1411`). **No se cachea** (`locations.save()`), recalculándose en cada apertura (2-8s de bloqueo CPU en libros de 500+ páginas). `[IMPROVEMENT]` (`HIGH`)
- **Bug de bloqueo en bordes de página EPUB (`L454-463, 2274, 2283, 2306, 2401`):** `[BROKEN]` (`CRITICAL`). `currentPage` es un aproximado redondeado desde `progress` (`0..100`). `triggerPageTurn` bloquea `prev` si `currentPage <= 1` y `next` si `currentPage >= totalPages`. En libros extensos, varias pantallas iniciales mapean a `currentPage === 1` y varias finales a `totalPages`, **impidiendo volver atrás o llegar al final real del libro**.
- **Bug de triple listener táctil (`L849-957, 1246-1275, 1307-1349, 1877-1895`):** `[BROKEN]` (`CRITICAL`). Los eventos `touchstart/move/end/cancel` están registrados simultáneamente en `rendition.on(...)`, `doc.addEventListener(...)` y `<main onTouch...>`, provocando **doble paso de página** por cada gesto en EPUB. Además, existe desfase de coordenadas entre `clientX` del iframe y `mainContainerRef.offsetWidth`, y no hay toque central para mostrar/ocultar la barra en móvil.
- **Atajos de teclado (`L1554-1616`):** `[PARTIAL]` (`MEDIUM`). `ArrowLeft`, `ArrowRight`, `F` y `Escape` solo se escuchan en `window`, no en `contents.document` del iframe; al hacer clic dentro del libro se pierden los atajos hasta hacer clic fuera. Faltan `Space`, `PageUp`, `PageDown`.
- **Slider de progreso (`L2359-2394`):** Dispara `jumpToPercentage` y `triggerAutoSave` en cada tick de `onChange` mientras se arrastra (sin commit al soltar). `[IMPROVEMENT]` (`MEDIUM`)

### 5.4 Continuación desde última posición y guardado de progreso
- **CFI solo local (`L1396-1399, 1447-1450`):** Guardado en `localStorage('epub_cfi_' + book.id)`. Prisma `Book` no tiene columna `lastCfi`, por lo que en otro dispositivo solo se recupera el porcentaje entero aproximado. `[PARTIAL]` (`HIGH`)
- **`lastOpenedAt` descartado por API:** `BookReaderModal.tsx:333` y `context.tsx:512` lo envían, pero `PUT /api/books/[id]` (`route.ts:65-82`) no lo persiste. `[BROKEN]` (`HIGH`)
- **Pérdida del último guardado al cerrar:** `triggerAutoSave` tiene debounce de 500ms y el cleanup (`L1528`) cancela el timer al desmontar el modal; cerrar rápido tras pasar página pierde el progreso. `[BROKEN]` (`HIGH`)
- **Conflicto al releer:** `FinishedBooks.tsx:16-24` pone `progress: 0` pero no borra `epub_cfi_${book.id}`, reabriendo el libro al final. `[BROKEN]` (`MEDIUM`)

### 5.5 Marcadores, selección de texto, citas y notas
- **Marcadores (Bookmarks):** `[MISSING]` (`HIGH`). No existe modelo, botón ni lista de marcadores.
- **Resaltados persistentes (Highlights):** `[MISSING]` (`HIGH`). Guardar una cita o nota desde texto seleccionado **no resalta el texto** en el EPUB (sin `rendition.annotations.add('highlight', ...)`) ni guarda el CFI. En el cajón lateral (`L2494-2617`), hacer clic en una cita/nota **no navega** a su ubicación.
- **Toolbar flotante de selección (`L44-86, 959-1052`):** `[OK]` Posicionamiento inteligente con flip y flecha en desktop. En móvil compite con `touch-none` (`L1896`) y el detector de swipe.

### 5.6 Tipografía, modos de lectura, temas y persistencia de preferencias
- **Implementado (`L1735-1827`):** 3 temas (`light` `#ffffff/#14171a`, `sepia` `#fbf0d9/#5f4b32`, `dark` `#18181b/#f4f4f5`) y tamaño de fuente `70%–180%` en pasos de `10%` (solo EPUB). Modo inmersivo CSS (`F`/`Esc`, no usa Browser Fullscreen API).
- **Faltante (`[MISSING]`):** Selector de tipografía (hardcoded `'Georgia, serif'`), interlineado (hardcoded `1.6 !important`), márgenes/ancho de lectura, alineación (justificado/izquierda), modo scroll continuo vs paginado, spread 1 vs 2 columnas, búsqueda de texto dentro del libro.
- **Sin persistencia de preferencias (`L97-98`):** `[MISSING]` (`HIGH`). `theme` y `fontSize` son `useState` locales; cada vez que se abre el lector vuelven a `light` y `100%`.

### 5.7 Subsistema Text-to-Speech (TTS)
- **Fortalezas (`[OK]`):** Extracción inteligente de bloques visibles con ordenación por columnas (`epubTextExtractor.ts`), división de oraciones `<= 300` caracteres, resaltado de oración en 3 niveles (CSS Custom Highlight API → `<mark>` → tinte de bloque), Screen Wake Lock (`useSpeechSynthesis.ts:367-382`), watchdog de 9s para el bug de 15s de Chrome, y persistencia en `localStorage` de voz, velocidad (`0.75x–2.0x`) y auto-avance.
- **Bugs críticos detectados:**
  1. **Auto-avance de página roto (`BookReaderModal.tsx:498-510` vs `useSpeechSynthesis.ts:535-538`):** `[BROKEN]` (`CRITICAL`). `speakSegment` cambia `status` a `'loading'` antes de llamar a `onPageComplete`. Tras el `await rendition.next()` + 140ms, `BookReaderModal.tsx:508` comprueba `ttsRef.current.status !== 'playing'`, que siempre es verdadero (`'loading' !== 'playing'`), abortando la reproducción continua y dejando el reproductor colgado en `'loading'`.
  2. **Bloqueo en bordes de página:** `handleTtsPageComplete` y `handleTtsPrevPage` (`L502, 533`) heredan el bug de `currentPage < totalPages / > 1`. `[BROKEN]` (`HIGH`)
  3. **Desfase de umbral de 2 columnas:** El lector usa `minSpreadWidth: 860` (`L1193`), pero `epubTextExtractor.ts:224` usa `>= 800`, desordenando la lectura entre 800px y 859px. `[BROKEN]` (`MEDIUM`)
  4. **Visible en PDFs y libros físicos:** El botón "Escuchar" (`L1691`) no se oculta cuando no es EPUB. `[BROKEN]` (`MEDIUM`)
  5. **Compatibilidad:** Regex lookbehind `(?<=[.!?…])` en `epubTextExtractor.ts:19,57` falla en Safari `< 16.4`; el watchdog `pause()/resume()` de 9s no se limita a Chromium y causa tartamudeo en Safari/Firefox. `[IMPROVEMENT]` (`MEDIUM`)

---

## 6. Diseño y sistema visual

> *Nota: La evaluación visual en navegador vivo no pudo ejecutarse por ausencia de `DevToolsActivePort` de Chrome. Todo lo documentado proviene de la inspección directa de `src/styles/globals.css`, `src/app/layout.tsx` y los 29 archivos de componentes y páginas.*

### 6.1 Identidad visual y paleta de colores
Estética **minimalista editorial de alta luminosidad** sobre blanco puro con halos ambientales muy sutiles, contraste alto en tinta oscura y acentos semánticos discretos.

- **Tokens CSS (`src/styles/globals.css:4-10, 47-51`):**
  - `--background`: `#ffffff`
  - `--foreground`: `#14171a`
  - `--card-bg`: `#ffffff`
  - `--card-border`: `rgba(0, 0, 0, 0.07)`
  - `--card-ring`: `rgba(0, 0, 0, 0.03)`
  - Gradientes de fondo (`body`): radiales tenues Ámbar `rgba(245, 158, 11, 0.04)`, Índigo `rgba(99, 102, 241, 0.03)` y Esmeralda `rgba(16, 185, 129, 0.025)`.
- **Colores de acento y semánticos:**
  - Primario / CTA / Gráficos: `#171717` (`neutral-900` / `gray-900`, con deriva inconsistente entre `neutral-*` y `gray-*`).
  - Selección de texto (`layout.tsx:24`): `bg-amber-200 text-amber-950`.
  - Favoritos: `#ef4444` (`red-500`).
  - Estrellas: `amber-400` en `FinishedBooks.tsx:89` vs `neutral-900` (negras) en `BookDetailModal.tsx:173` — **inconsistencia visual**.
  - Estados: Reading (`blue-100/700`, `emerald-500/15`), Finished (`green-100/700`, `emerald-500/10`), Abandoned (`red-100/700`).
  - KPIs (`Stats.tsx`): Ámbar, Índigo, Esmeralda, Violeta (`*-500/10` + `*-600`); rejilla gráfico `#f0f1f3`, ejes `#9ca3af`, barras `#171717`.
  - Lector digital: Light (`#ffffff`/`#14171a`), Sepia (`#fbf0d9`/`#5f4b32`), Dark (`#18181b`/`#f4f4f5`).
- **Modo oscuro global:** `[MISSING]`. La aplicación fuera del lector solo soporta tema claro.

### 6.2 Tipografía y escala
- **Fuente principal:** `Outfit` vía `next/font/google` (`--font-outfit`, `src/app/layout.tsx:6-10`).
- **Tokens rotos/no cargados:**
  - `globals.css:17` define `--font-mono: var(--font-geist-mono)`, pero `Geist_Mono` **nunca se importa**.
  - `Quotes.tsx:85-86` usa `font-serif` sin cargar ninguna tipografía serif.
- **Escala tipográfica:** Compacta (`text-[9px]`–`text-[11px]` en etiquetas/badges, `text-xs` predominante en controles y navbar, `text-sm` en cuerpos de modal, `text-xl sm:text-3xl` en secciones, `text-2xl sm:text-4xl font-extrabold` en héroe de `ContinueReading`).

### 6.3 Espaciados, radios, sombras, animaciones e iconografía
- **Contenedores:** `max-w-5xl` (1024px) en shell y secciones principales; `max-w-4xl` (896px) en vistas internas.
- **Radios:** `rounded-2xl sm:rounded-3xl` en tarjetas (`rounded-[2.25rem]` en auth), `rounded-xl` en inputs/botones, `rounded-full` en pills, `6px 12px 12px 6px` en portadas (`.book-spine-effect`).
- **Sombras y efectos (`globals.css:55-109`):** `.lithub-card` (borde sutil + sombra en 3 capas + highlight interno superior) y `.book-spine-effect` / `.book-spine-sm` (pliegue de lomo 3D con elevación `-4px` en hover).
- **Animaciones:** Framer Motion (`AnimatePresence`, `layoutId` en pills de tabs y auth, navbar retráctil con spring). **Bugs:**
  - En `src/app/page.tsx:197-209, 254-260`, se interpolan objetos `MotionValue` (`${smoothX}px`) dentro de template strings JS sin `useMotionTemplate`, por lo que el efecto de iluminación con el ratón **no funciona**. `[BROKEN]` (`LOW`)
  - En `AddBookModal`, `BookDetailModal` y `users/*`, `if (!open) return null` está fuera de `<AnimatePresence>`, impidiendo cualquier animación de salida. `[BROKEN]` (`LOW`)
  - `.animate-shake`, `.animate-float`, `.animate-shimmer` en `globals.css` no se usan.
- **Iconografía fragmentada (5 sistemas mezclados):** `lucide-react`, `react-icons/fi`, PNGs raster (`/images/icons/*.png`) mezclados con `lucide-react` en `TabsSection`, SVG inline en `Navbar.tsx:257`, y emojis Unicode (`✨`, `📖`, `📚`, `📝`, `💬`, `✍️`). `[IMPROVEMENT]` (`MEDIUM`)
- **Sistema de diseño:** No existe sistema de diseño formal. `src/components/ui/` solo contiene 4 componentes (`SearchInput`, `SortSelect`, `SortDirectionButton` usados únicamente en `Collections.tsx`, e `Input` usado solo en el muerto `AuthForm.tsx`).

### 6.4 Evaluación responsive y estados de interfaz (desde código)
- **Desktop / Tablet / Móvil:** Rejillas responsivas bien estructuradas (`grid-cols-1 sm:grid-cols-2`, masonry `columns-1 md:columns-2 lg:columns-3`, `100dvh`/`92dvh`). **Problemas críticos en móvil/táctil:**
  - Acciones exclusivas de hover (`opacity-0 group-hover:opacity-100`) en `BooksToReadLater` (leer/detalles), `NotesList`, `QuotesList` y `SessionLogger` (editar/borrar), y expansión de `Navbar` mini (`onMouseEnter`) son inaccesibles o defectuosas en pantallas táctiles.
  - Triple listener táctil y `touch-none` en `BookReaderModal`.
- **Estados UI:**
  - `loading`: Presente en `/dashboard` y `/profile`, pero **falta `isLoadingData`** en `/collections`, `/quotes` y `/stats` (parpadeo de estado vacío al cargar).
  - `error`: Solo presente en Auth y Perfil; **ausente** en libros, colecciones, citas, notas y sesiones.
  - `empty`: Presente en listas principales, **ausente** en gráfico de `Stats.tsx`.
  - `focus` / Accesibilidad: Modales sin `role="dialog"`, `aria-modal`, focus trap ni cierre con `Escape` (excepto lector e inactividad); 3 etiquetas `<main>` anidadas en `/dashboard`; sin `<h1>` en `/collections`, `/quotes`, `/stats`; `<label>` sin `htmlFor`; `SortSelect` construido con `<div>` no navegable por teclado.

---

## 7. Experiencia de usuario y navegación

### 7.1 Flujos principales analizados
1. **Entrada y Auth (`/`):** Flujo limpio con pestañas Sign In / Create Account y botón Guest. Sin embargo, si el usuario entra como invitado y luego pulsa **"Sign up"** (`dashboard/page.tsx:56`) o **"Sign In"** (`Navbar.tsx:223`), navega a `/` sin limpiar `isGuest` y `page.tsx:78-82` lo redirige de vuelta a `/dashboard` (**bucle infinito**). `[BROKEN]` (`HIGH`)
2. **Exploración de biblioteca (`/dashboard`):** Muestra Continuar Leyendo, Por Leer y pestañas (Colecciones, Terminados, Citas, Estadísticas). **Fricción:** No existe buscador global de libros ni vista de "Todos mis libros"; los libros `abandoned` se mezclan con "Por Leer"; los libros favoritos no tienen dónde consultarse.
3. **Navegación duplicada:** `Collections`, `Quotes` y `Stats` existen simultáneamente como pestañas de `/dashboard` y como páginas dedicadas (`/collections`, `/quotes`, `/stats`), mientras `FinishedBooks` solo existe como pestaña.
4. **Gestión de colecciones:** El usuario puede crear una colección por nombre y ver sus tarjetas, pero **no puede hacer clic en una colección para ver sus libros, renombrarla ni borrarla**.
5. **Lectura y seguimiento:** El flujo "Añadir EPUB → Leer ahora" funciona en local, pero falla en producción (Vercel). Al terminar una sesión de lectura y recargar la página, todo el tiempo registrado desaparece para usuarios autenticados.
6. **Inconsistencia de idioma (EN/ES):** `<html lang="en">` declarado, pero la interfaz alterna aleatoriamente entre inglés y español en la misma pantalla (ej. `"Want to Read"` + `"Libros pendientes"` + `"All books to read"` + `"Leer ahora"` en `BooksToReadLater.tsx`; `"Cargando biblioteca..."` + `"Guest mode"` en `dashboard/page.tsx`). `[IMPROVEMENT]` (`MEDIUM`)
7. **Acciones destructivas sin confirmación:** Eliminar notas (`NotesList.tsx:107`), citas (`QuotesList.tsx:109`) y sesiones (`SessionLogger.tsx:134`) ocurre en un clic sin diálogo ni deshacer.

---

## 8. Backend, datos y persistencia

### 8.1 Base de datos y esquema (`prisma/schema.prisma`)
- **Motor:** PostgreSQL (Neon) con `DATABASE_URL` (pooler) y `DIRECT_URL` (migraciones).
- **Modelos (6):** `User` (PK `usuario`), `Collection` (PK `id`), `Book` (PK `id`, FK `sagaId -> Collection`), `Quote`, `Note`, `ReadingSession`. Migración inicial `20261021_init_postgresql/migration.sql` sincronizada con el esquema.
- **Problemas de esquema:**
  - `User.usuario` es case-sensitive (`Alice` y `alice` son cuentas distintas).
  - Faltan índices en `Collection(usuario)` y `Book(sagaId)`.
  - `Book.tags` se guarda como `String` JSON (`"[]"`) en lugar de `String[]` o `Json` nativo de PostgreSQL.
  - Falta `Book.lastCfi` (para reanudar lectura entre dispositivos), `Note.updatedAt`, `Collection.coverColor`, `Quote.chapter`.
  - `ReadingSession` existe en BD pero **no tiene ningún endpoint ni consulta API**.
  - Defaults inconsistentes entre Prisma (`Masculino`, `usuario`, `es`) y APIs (`Male`, `user`, `en`).
  - **Restos SQLite:** `prisma/lithub.db` sigue trackeado en Git; `prisma/lithub.db.backup` y `prisma/migrate-data.mjs` permanecen en el repositorio.

### 8.2 Inventario de Endpoints API (`src/app/api/**`)

| Endpoint | Métodos | Auth | Ownership | Estado y hallazgos |
| :--- | :--- | :---: | :---: | :--- |
| `/api/auth/login` | `POST` | Pública | N/A | `[IMPROVEMENT]` Sin rate limiting; lookup case-sensitive; leve side-channel temporal. |
| `/api/auth/register` | `POST` | Pública | N/A | `[IMPROVEMENT]` Sin rate limiting; password mín. 4 chars; devuelve `200` en lugar de `201`. |
| `/api/auth/logout` | `POST` | Ninguna | N/A | `[IMPROVEMENT]` Borra cookie; sin revocación server-side de JWT (válido hasta 30 días). |
| `/api/auth/me` | `GET` | `getSessionUser()` | Propio | `[IMPROVEMENT]` Sin `try/catch` (500 no controlado si falla la BD). |
| `/api/auth/profile` | `PUT` | `getSessionUser()` | Propio | `[PARTIAL]` Cambia password sin pedir password actual; `edad`/`bio`/`sexo` sin validación de rango/longitud; ignora `avatar`. |
| `/api/books` | `GET`, `POST` | `getSessionUser()` | `GET`: sí; **`POST`: NO en `sagaId`** | `[BROKEN]` **IDOR en `sagaId` (`L69`)**; sin validación de `status`/`format`/`rating`/`progress`/`coverImage`/`fileUrl`; `JSON.parse(b.tags)` sin `try/catch` (`L19`). |
| `/api/books/[id]` | `GET`, `PUT`, `DELETE` | `getSessionUser()` | Sí en `Book`; **NO en `sagaId`** | `[BROKEN]` **IDOR en `sagaId` (`L68`)**; `PUT` descarta `lastOpenedAt`, `isbn`, `publisher`, `language`; `.trim()` lanza 500 si no es string; `GET` incluye `quotes`/`notes` sin filtrar por `usuario`; `DELETE` no borra archivos físicos. |
| `/api/books/[id]/complete` | `POST` | `getSessionUser()` | Sí | `[IMPROVEMENT]` Marca `finished` y luego **elimina el libro** (cascada sobre citas/notas/sesiones); `Number(rating)` sin validar (`NaN` -> 500). |
| `/api/collections` | `GET`, `POST` | `getSessionUser()` | Sí | `[OK]` Ignora `coverColor`; devuelve `200` en lugar de `201`. |
| `/api/collections/[id]` | `PUT`, `DELETE` | `getSessionUser()` | Sí | `[IMPROVEMENT]` `PUT` (`L29`) permite nombre vacío `""` y lanza 500 si `name` no es string. |
| `/api/notes` | `GET`, `POST` | `getSessionUser()` | `GET`: sí; **`POST`: NO en `bookId`** | `[BROKEN]` **IDOR HIGH (`L41-55`)**: permite inyectar notas en libros de otros usuarios; `Number(page)` puede ser `NaN`. |
| `/api/notes/[id]` | `DELETE` | `getSessionUser()` | Sí | `[PARTIAL]` **Falta `PUT`** para editar notas. |
| `/api/quotes` | `GET`, `POST` | `getSessionUser()` | `GET`: sí; **`POST`: NO en `bookId`** | `[BROKEN]` **IDOR HIGH (`L31-46`)**: permite inyectar citas en libros de otros usuarios; `Number(page)` puede ser `NaN`. |
| `/api/quotes/[id]` | `PUT`, `DELETE` | `getSessionUser()` | Sí | `[IMPROVEMENT]` `PUT` permite texto vacío y falla con non-strings/`NaN`. |
| `/api/upload` | `POST` | `getSessionUser()` | Solo si `bookId` | `[BROKEN]` Devuelve `501` en producción (Vercel read-only FS); sin límite de tamaño ni verificación de magic bytes; escribe archivo antes de validar ownership de `bookId` (archivos huérfanos). |
| `/api/upload/extract` | `POST` | `getSessionUser()` | N/A | `[BROKEN]` **Sin guarda `NODE_ENV === 'production'`** (crashea con 500 `EROFS` en Vercel); **Stored XSS** al usar `coverData.mimeType.split('/')[1]` como extensión (`.svg`); `pdf-parse` v2 incompatible; sin límite de tamaño; deja archivos huérfanos si se cancela el modal. |
| `/api/sessions` | — | — | — | `[MISSING]` **No existe.** Causa raíz de la pérdida de sesiones y estadísticas. |

### 8.3 Almacenamiento de archivos y portadas
- Todo se guarda en `public/uploads/books/` y `public/uploads/covers/` (sin autenticación al servir, y efímero/solo lectura en Vercel).
- Portadas de muestra sin optimizar: `public/uploads/covers/silence-and-shadow.jpg` pesa **2.1 MB** (`blood-and-moonlight.jpg` pesa **490 KB**).
- Duplicación de binarios: `Blood_and_Moonlight` y `Silence_and_Shadow` existen duplicados en `public/sample_books/` (con nombres de Z-Library) y `public/uploads/books/`, además de 2 copias duplicadas de `Drawn_Together...epub` (1.44 MB c/u).

### 8.4 Variables de entorno (solo nombres, sin valores)
Presentes en `.env`, `.env.local` y `.env.example`:
- `DATABASE_URL`: Cadena de conexión PostgreSQL con pooling (Neon) para consultas runtime.
- `DIRECT_URL`: Cadena de conexión PostgreSQL directa (sin pooler) para migraciones Prisma.
- `JWT_SECRET`: Secreto HMAC para firmar y verificar tokens JWT (en desarrollo `auth-jwt.ts` usa un fallback inseguro si falta; en producción lanza error).
- `NODE_ENV` (comentada en `.env.example`, inyectada por Vercel/Next.js): Controla cookies `Secure`, singleton Prisma, logs y guarda de `/api/upload`.

---

## 9. Integraciones externas

### 9.1 Integraciones actuales
| Integración | Estado | Detalles |
| :--- | :---: | :--- |
| **Neon PostgreSQL (vía Prisma)** | `[OK]` | Base de datos relacional configurada en `prisma/schema.prisma` y `.env*`. |
| **Google Fonts (`Outfit` vía `next/font/google`)** | `[IMPROVEMENT]` | Cargada en `layout.tsx:6-10`. Requiere acceso a internet en tiempo de build (`next build` falla en entornos offline). |
| **Web Speech API (`window.speechSynthesis`)** | `[PARTIAL]` | Integración nativa del navegador para TTS en `useSpeechSynthesis.ts`. Sujeta a diferencias entre motores y bug de auto-avance. |
| **Screen Wake Lock API** | `[OK]` | Mantiene pantalla activa durante reproducción TTS (`useSpeechSynthesis.ts:367-382`). |
| **Vercel (Hosting)** | `[PARTIAL]` | `vercel.json` presente, pero el módulo de uploads locales no es compatible con serverless read-only. |
| **Google OAuth (`@react-oauth/google`)** | `[MISSING]` | Paquete instalado en `package.json:21` pero **0 usos** en código. |

### 9.2 Oportunidades potenciales de integración (sin asumir implementación)
- **Almacenamiento de objetos (Prioritario):** Vercel Blob, Cloudflare R2 o AWS S3 con URLs firmadas para EPUBs, PDFs y portadas privadas por usuario.
- **APIs de metadatos y portadas:** Open Library API, Google Books API o Hardcover API para autocompletar ISBN, sinopsis, géneros y portadas al añadir libros físicos.
- **Autenticación OAuth / SSO:** Activar Google OAuth (o Auth.js / Clerk) si se busca registro sin fricción.
- **TTS Neuronal opcional:** OpenAI TTS / ElevenLabs / Edge TTS como alternativa premium a `speechSynthesis`.
- **Observabilidad y analítica:** Sentry (errores runtime en lector/API) y PostHog o Vercel Analytics (embudos de lectura).

---

## 10. Rendimiento, SEO y calidad

### 10.1 Resultados reales de comprobaciones ejecutadas

| Comprobación | Comando | Resultado real |
| :--- | :--- | :--- |
| **TypeScript** | `npx tsc --noEmit` | `[OK]` **Exit code 0** — 0 errores de tipado. |
| **ESLint** | `npm run lint` | `[IMPROVEMENT]` **Exit code 0** — 0 errores, **3 warnings** (`react-hooks/exhaustive-deps` en `BookReaderModal.tsx:420, 1040, 1555`) + aviso de deprecación de `next lint` para Next.js 16. |
| **Build de producción** | `npm run build` | `[UNKNOWN]` / Bloqueado por entorno — **Exit code 1** en sandbox sin red al fallar `next/font/google` descargando `Outfit` (`https://fonts.googleapis.com/css2?family=Outfit...`). No se pudo verificar el bundle final ni el tamaño de chunks. |
| **Auditoría npm** | `npm audit --omit=dev` | `[UNKNOWN]` — Bloqueado por política de red del sandbox (`403 Forbidden`). |
| **Tests automatizados** | — | `[MISSING]` — No existe framework de testing (ni Jest, ni Vitest, ni Playwright) ni archivos `*.test.*` / `*.spec.*` ni script `test` en `package.json`. Cobertura: **0%**. |
| **Core Web Vitals** | — | `[UNKNOWN]` — No medibles sin conexión a navegador Chrome (`DevToolsActivePort` no disponible). |

### 10.2 Rendimiento y optimización (análisis de código)
- **Imágenes:** Uso inconsistente de `<img>` raw (con `eslint-disable`) en `AddBookModal`, `BookDetailModal`, `ContinueReading` y `FinishedBooks` vs `next/image` en otros componentes. Portada local de 2.1 MB (`silence-and-shadow.jpg`). `[IMPROVEMENT]` (`MEDIUM`)
- **Lector EPUB en libros grandes:** Carga del binario completo en RAM (`arrayBuffer()`), generación síncrona/no cacheada de `locations.generate(600)` en cada apertura, `ResizeObserver` y slider sin debounce. `[IMPROVEMENT]` (`HIGH`)
- **Carga de datos en `AppContext`:** `refresh()` (`context.tsx:78-115`) hace 4 `fetch` en paralelo sin paginación (`GET /api/books`, `/collections`, `/quotes`, `/notes`). Con cientos de libros/notas el payload crecerá linealmente y no hay caché (SWR/React Query). `[IMPROVEMENT]` (`MEDIUM`)
- **Bundle:** Todas las páginas son `'use client'`; `BookReaderModal.tsx` (~2,700 líneas) se importa y monta globalmente en `AppProvider` aunque el usuario nunca abra un libro (aunque `epubjs` sí usa `import()` dinámico, el resto del modal y TTS se incluyen en el bundle inicial). `[IMPROVEMENT]` (`MEDIUM`)

### 10.3 SEO técnico
- **Metadatos (`src/app/layout.tsx:12-16`):** Solo `title` y `description` estáticos compartidos por todas las rutas. Faltan `metadataBase`, `openGraph`, `twitter`, `robots`, `canonical`, `manifest`. `[PARTIAL]` (`LOW`)
- **Sitemap y Robots:** `[MISSING]` (`LOW`). No existen `src/app/sitemap.ts`, `src/app/robots.ts` ni sus equivalentes en `public/`.

---

## 11. Seguridad

| # | Hallazgo | Gravedad | Estado | Evidencia en código |
| :---: | :--- | :---: | :---: | :--- |
| 1 | **IDOR / Inyección cross-tenant en Notas y Citas:** `POST /api/notes` y `POST /api/quotes` no verifican que `bookId` pertenezca a `user.usuario`, y `GET /api/books/[id]` incluye todas las `notes`/`quotes` del libro sin filtrar por `usuario`. | `CRITICAL` | `[BROKEN]` | `src/app/api/notes/route.ts:41-55`, `src/app/api/quotes/route.ts:31-46`, `src/app/api/books/[id]/route.ts:18-22` |
| 2 | **Stored XSS vía extracción de portada EPUB:** `coverData.mimeType.split('/')[1]` se usa como extensión en `public/uploads/covers/` sin lista blanca; un EPUB malicioso con `image/svg+xml` escribe un `.svg` ejecutable en el mismo origen. | `HIGH` | `[BROKEN]` | `src/app/api/upload/extract/route.ts:55-61` |
| 3 | **IDOR en asignación de colección (`sagaId`):** `POST /api/books` y `PUT /api/books/[id]` no comprueban que `sagaId` pertenezca al usuario autenticado. | `HIGH` | `[BROKEN]` | `src/app/api/books/route.ts:69`, `src/app/api/books/[id]/route.ts:68` |
| 4 | **Base de datos SQLite rastreada en Git:** `prisma/lithub.db` (660 KB) está versionado en Git (pudiendo contener usuarios y hashes bcrypt históricos). | `HIGH` | `[BROKEN]` | `prisma/lithub.db` (confirmado con `git ls-files`) |
| 5 | **Exposición pública sin autenticación de archivos subidos:** Libros y portadas en `public/uploads/` son accesibles por cualquier persona que conozca/adivine la URL. | `HIGH` | `[BROKEN]` | `src/app/api/upload/route.ts:57-65`, `src/app/api/upload/extract/route.ts:154-160` |
| 6 | **Cambio de contraseña sin validar contraseña actual + política débil (mín. 4 chars) y sin invalidación de JWTs (30d).** | `MEDIUM` | `[PARTIAL]` | `src/app/api/auth/profile/route.ts:25-27`, `src/app/api/auth/register/route.ts:34`, `src/lib/auth-jwt.ts:35` |
| 7 | **Ausencia de rate limiting en `/api/auth/login` y `/api/auth/register`.** | `MEDIUM` | `[MISSING]` | `src/app/api/auth/login/route.ts`, `src/app/api/auth/register/route.ts` |
| 8 | **Subida sin límite de tamaño ni validación de MIME/magic bytes (riesgo DoS / OOM / zip-bomb).** | `MEDIUM` | `[BROKEN]` | `src/app/api/upload/route.ts:46-55`, `src/app/api/upload/extract/route.ts:147-153` |
| 9 | **Campos URL (`coverImage`, `fileUrl`) sin validación de protocolo** (acepta `javascript:` u orígenes arbitrarios). | `MEDIUM` | `[BROKEN]` | `src/app/api/books/route.ts:74-75`, `src/app/api/books/[id]/route.ts:73-74` |
| 10 | **Sin `src/middleware.ts` ni cabeceras de seguridad HTTP** (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`). | `MEDIUM` | `[MISSING]` | `next.config.ts`, ausencia de `src/middleware.ts` |
| 11 | **JWT `verifyToken` sin fijar `algorithms: ['HS256']`, sin revocación en logout y `usuario` case-sensitive.** | `LOW` | `[IMPROVEMENT]` | `src/lib/auth-jwt.ts:35-45`, `src/app/api/auth/logout/route.ts`, `prisma/schema.prisma:12` |
| 12 | **Falta validación de tipos/límites en payloads API** (`.trim()` sobre no-strings o `Number()` -> `NaN` causan 500). | `LOW` | `[BROKEN]` | `books/[id]/route.ts:66-67`, `collections/[id]/route.ts:29`, `quotes/[id]/route.ts:30-31` |
| 13 | **Vulnerabilidades de dependencias (`npm audit`).** | `MEDIUM` | `[UNKNOWN]` | No verificable por bloqueo de red del sandbox (`403 Forbidden`). |

---

## 12. Problemas detectados (Resumen maestro priorizado)

| Prioridad | Estado | Categoría | Problema | Referencia |
| :---: | :---: | :--- | :--- | :--- |
| `CRITICAL` | `[BROKEN]` | Seguridad | IDOR en `POST /api/notes` y `POST /api/quotes` + exposición en `GET /api/books/[id]`. | `api/notes/route.ts:41`, `api/quotes/route.ts:31`, `api/books/[id]/route.ts:18` |
| `CRITICAL` | `[BROKEN]` | Backend / Prod | Subida de archivos rota en Vercel (`/api/upload` 501, `/api/upload/extract` 500 `EROFS`). | `api/upload/route.ts:21`, `api/upload/extract/route.ts:154` |
| `CRITICAL` | `[BROKEN]` | Datos / Stats | No existe `/api/sessions`; sesiones de lectura y `/stats` se pierden al recargar para usuarios autenticados. | `src/lib/context.tsx:95,443-482`, `auth-context.tsx:30` |
| `CRITICAL` | `[BROKEN]` | Lector / TTS | Auto-avance de página TTS roto por condición de carrera (`'loading' !== 'playing'`). | `BookReaderModal.tsx:508`, `useSpeechSynthesis.ts:536` |
| `CRITICAL` | `[BROKEN]` | Lector EPUB | Bloqueo de navegación en primeras/últimas pantallas EPUB por guarda `currentPage <= 1 / >= totalPages`. | `BookReaderModal.tsx:454-463,2306,2401` |
| `CRITICAL` | `[BROKEN]` | Lector Móvil | Triple registro de eventos táctiles produce doble paso de página en EPUB. | `BookReaderModal.tsx:1246,1307,1877` |
| `CRITICAL` | `[MISSING]` | Lector EPUB | Sin Tabla de Contenidos (TOC) ni navegación por capítulos. | `BookReaderModal.tsx` |
| `HIGH` | `[BROKEN]` | Seguridad | Stored XSS en extracción de portada EPUB (`.svg` permitido en `public/uploads/covers/`). | `api/upload/extract/route.ts:55-61` |
| `HIGH` | `[BROKEN]` | Seguridad | IDOR en `sagaId` en `POST /api/books` y `PUT /api/books/[id]`. | `api/books/route.ts:69`, `api/books/[id]/route.ts:68` |
| `HIGH` | `[BROKEN]` | Seguridad | `prisma/lithub.db` rastreado en Git + uploads públicos sin autenticación. | `prisma/lithub.db`, `public/uploads/` |
| `HIGH` | `[BROKEN]` | UX / Auth | Bucle de redirección para invitados al hacer clic en "Sign up" / "Sign In". | `dashboard/page.tsx:56`, `Navbar.tsx:223`, `app/page.tsx:78` |
| `HIGH` | `[BROKEN]` | Datos / Notas | `updateNote` solo muta estado en memoria (falta `PUT /api/notes/[id]` y guardado en invitado). | `src/lib/context.tsx:397-402`, `api/notes/[id]/route.ts` |
| `HIGH` | `[BROKEN]` | Lector / Sync | `PUT /api/books/[id]` descarta `lastOpenedAt`, `isbn`, `publisher`, `language`; debounce de auto-save se cancela al cerrar. | `api/books/[id]/route.ts:65-82`, `BookReaderModal.tsx:1528` |
| `HIGH` | `[MISSING]` | Lector | Faltan marcadores, resaltados persistentes (`annotations`), persistencia de tema/fuente y caché de `locations`. | `BookReaderModal.tsx:97-98,1408` |
| `HIGH` | `[PARTIAL]` | Colecciones | Imposible abrir una colección para ver/gestionar sus libros, editarla o eliminarla en UI. | `src/components/Collections.tsx` |
| `HIGH` | `[MISSING]` | Biblioteca | Sin catálogo global, buscador de libros ni filtros (estado, formato, favoritos, tags). | `src/app/dashboard/page.tsx` |
| `MEDIUM` | `[BROKEN]` | Upload / PDF | `pdf-parse` v2 incompatible con `pdfParse(buffer)` y doble escritura de archivo en `AddBookModal`. | `api/upload/extract/route.ts:96-116`, `AddBookModal.tsx` |
| `MEDIUM` | `[BROKEN]` | Biblioteca | Libros `abandoned` aparecen en "Por Leer"; "Releer" no limpia CFI y pasa libro obsoleto; off-by-one en fechas UTC. | `BooksToReadLater.tsx:19`, `FinishedBooks.tsx:16,103`, `SessionLogger.tsx:121` |
| `MEDIUM` | `[IMPROVEMENT]` | UX / i18n | Mezcla severa de inglés y español en toda la app; acciones hover-only rotas en móvil; 3 `<main>` anidados en `/dashboard`. | Múltiples componentes |

---

## 13. Funcionalidades faltantes y oportunidades

*(Diferenciando claramente correcciones de lo existente en Sección 12 frente a capacidades nuevas.)*

### Funcionalidades esenciales
- **Almacenamiento en la nube para archivos y portadas** (Vercel Blob / R2 / S3) con acceso autenticado/firmado.
- **Catálogo global de biblioteca** con búsqueda por título/autor/ISBN y filtros (estado, formato, favoritos, colección, etiquetas/géneros).
- **Vista de detalle y gestión completa de Colecciones** (ver libros de la colección, añadir/quitar, editar descripción/color, eliminar).
- **Edición completa de metadatos del libro** desde `BookDetailModal` (título, autor, portada, sinopsis, páginas, colección, tags, ISBN).
- **Persistencia real de sesiones (`/api/sessions`)** y edición real de notas (`PUT /api/notes/[id]`).

### Mejoras de experiencia de lectura
- **Tabla de Contenidos (TOC)** con indicador de capítulo actual y salto rápido.
- **Marcadores (Bookmarks)** y **resaltados persistentes** (`rendition.annotations`) con colores y salto directo al hacer clic en notas/citas.
- **Panel completo de tipografía y layout** (familia de fuente incl. OpenDyslexic, interlineado, márgenes, alineación, modo scroll continuo vs paginado, 1 vs 2 columnas) persistido en perfil/`localStorage`.
- **Búsqueda de texto dentro del libro** (full-text search en spine EPUB).
- **Motor PDF profesional con `pdfjs-dist`** para paridad de progreso, zoom, temas, selección y soporte móvil iOS/Android.
- **Sincronización de `lastCfi` en BD** y caché de `locations` en IndexedDB.

### Personalización
- **Modo oscuro global** de la aplicación (tokens CSS + toggle).
- **Internacionalización (i18n)** real (ES / EN seleccionable, eliminando la mezcla actual).
- **Metas anuales de lectura** (ej. "24 libros en 2026" o "30 min/día") integradas en `/dashboard` y `/stats`, y rachas de lectura (streaks).
- **Avatar de perfil** y preferencias por defecto del lector por usuario.

### Funcionalidades sociales (futuro medio)
- Reseñas escritas con visibilidad pública/privada.
- Perfiles públicos y estanterías/colecciones compartibles por enlace.
- Clubes de lectura o listas colaborativas.

### Administración
- Decidir si se elimina definitivamente `/users` y `src/components/users/*` o si se implementa un panel admin real protegido por RBAC (`rol === 'admin'` validado en backend y middleware).

### Integraciones
- Autocompletado de libros físicos vía **Open Library / Google Books API** (por ISBN o título).
- Importación/exportación de biblioteca (CSV / Goodreads / JSON) y exportación de citas/notas a Markdown.
- Inicio de sesión con Google (aprovechando o eliminando `@react-oauth/google`).

### Mejoras técnicas
- Suite de tests (Vitest para API/lógica + Playwright para flujos E2E y lector).
- Validación de esquemas con **Zod** en todos los Route Handlers.
- `src/middleware.ts` para protección de rutas y cabeceras de seguridad (CSP, HSTS, etc.).
- Capa de caché/fetching (`TanStack Query` o `SWR`) con paginación y manejo uniforme de errores/toasts.

### Funcionalidades futuras
- Lectura offline (PWA + Service Worker + caché IndexedDB de EPUBs).
- Diccionario integrado / traducción al seleccionar una palabra en el lector.
- TTS neuronal opcional y sincronización de audiolibros.

---

## 14. Deuda técnica

1. **Código muerto:**
   - `src/lib/auth-store.ts` (196 líneas, contraseñas en texto plano).
   - `src/lib/store.ts` líneas 81–308 (~220 líneas de helpers `localStorage` sin uso).
   - `src/types/book.ts` (19 líneas sin importar).
   - `src/components/AuthForm.tsx`, `src/components/ui/Input.tsx`, `src/components/users/{UserDeleteModal,UserDetailsModal,UserFormModal}.tsx`, `src/app/users/page.tsx`.
   - `public/data/{authors,books,sagas}.json` (vacíos `[]`), logos/SVGs por defecto de Next.js, clases CSS `.animate-shake`/`.animate-float`/`.animate-shimmer`.
2. **Dependencias sobrantes/conflictivas:** `bcrypt`, `@types/bcrypt`, `@react-oauth/google`, `better-sqlite3`, `@types/better-sqlite3`, `@types/pdf-parse` v1 con `pdf-parse` v2.
3. **Archivo monolítico del lector:** `BookReaderModal.tsx` (~2,700 líneas) concentra estado, EPUB, PDF, animaciones 3D, selección, notas/citas, sesiones, inactividad y TTS en un único componente (causando 3 warnings `exhaustive-deps` y bugs de race conditions).
4. **Drift de tipos y esquema:** Desalineación entre `prisma/schema.prisma`, `src/lib/store.ts`, `src/types/user.ts` y las respuestas JSON de las APIs (`sexo`, `rol`, `language`, `durationMinutes` vs `minutes`/`seconds`, `updatedAt` simulado en notas).
5. **Inconsistencia visual y de arquitectura:** Mezcla de 5 sistemas de iconos, `neutral-*` vs `gray-*`, `<img>` vs `next/image`, doble UI de búsqueda (`SearchInput` vs input inline en `Quotes.tsx`), rutas duplicadas con pestañas, y mezcla EN/ES.
6. **Falta total de pruebas automatizadas y validación centralizada** (`Zod`, `middleware.ts`).
7. **Configuración y repositorio:** `prisma/lithub.db` aún en Git, `".next/node generateHash.js"` en `tsconfig.json`, `next lint` deprecado para Next.js 16, y cambios sin commitear en `BookReaderModal.tsx`.

---

## 15. Hoja de ruta recomendada

### Fase 1: Estabilización crítica, Seguridad y Persistencia (Bloqueadores de Producción)
- **Objetivo:** Cerrar brechas de seguridad (IDOR/XSS), reparar la pérdida de datos y habilitar subidas en producción.
- **Problemas que resuelve:** IDOR en notas/citas/colecciones, Stored XSS en portadas, `prisma/lithub.db` en Git, uploads rotos en Vercel, pérdida de sesiones/stats y edición de notas, `lastOpenedAt` descartado, bucle de invitado.
- **Funcionalidades que incorpora:** Endpoint `/api/sessions` (GET/POST/PUT/DELETE), `PUT /api/notes/[id]`, almacenamiento de archivos en Vercel Blob/R2, validación Zod en APIs, verificación de contraseña actual en perfil, columna `lastCfi` en `Book`.
- **Archivos/módulos afectados:** `prisma/schema.prisma`, `src/app/api/**`, `src/lib/context.tsx`, `src/lib/auth-context.tsx`, `src/app/dashboard/page.tsx`, `src/components/Navbar.tsx`, `src/middleware.ts`.
- **Dependencias:** Cuenta/bucket configurado (Vercel Blob o Cloudflare R2) y migración Prisma en Neon.
- **Riesgos:** Migración de archivos existentes en `public/uploads/` y purga del historial Git de `prisma/lithub.db`.
- **Criterios de aceptación:** Ningún usuario puede escribir/leer recursos de otro usuario (tests de autorización); subir EPUB/PDF funciona en despliegue Vercel; recargar `/stats` conserva sesiones y métricas; editar notas persiste en BD; invitados pueden ir a registro/login sin bucle.

### Fase 2: Profesionalización del Lector Digital y TTS
- **Objetivo:** Llevar el lector a un nivel fiable en desktop y móvil, corrigiendo todos los bugs funcionales y añadiendo capacidades clave de lectura.
- **Problemas que resuelve:** Auto-avance TTS roto, bloqueo en bordes de página EPUB, doble paso táctil, pérdida de atajos en iframe, debounce cancelado al cerrar, falta de TOC/marcadores/resaltados/preferencias, PDF roto en móvil.
- **Funcionalidades que incorpora:** Refactor modular de `BookReaderModal.tsx` en subcomponentes/hooks; TOC + indicador de capítulo; Marcadores + Resaltados persistentes (`annotations` + salto desde cajón); Panel de tipografía completo con persistencia; caché de `locations` en IndexedDB; integración de `pdfjs-dist` para PDFs.
- **Archivos/módulos afectados:** `src/components/reader/**`, `prisma/schema.prisma` (modelo `Bookmark` y campo `cfi` en `Quote`/`Note`), `src/app/api/bookmarks/**`.
- **Dependencias:** Fase 1 (especialmente `lastCfi`, `/api/sessions` y storage en la nube).
- **Riesgos:** Complejidad de sincronizar `epubjs` CFIs con el DOM y compatibilidad táctil iOS/Android.
- **Criterios de aceptación:** Lectura fluida de EPUB >500 páginas sin bloqueos; 1 gesto = 1 página en móvil; TTS avanza de página continuamente sin trabarse; TOC, marcadores, resaltados y preferencias sobreviven al cierre y recarga; PDFs legibles y con progreso en iOS/Android.

### Fase 3: Biblioteca Completa, UX, Accesibilidad e i18n
- **Objetivo:** Completar los flujos de biblioteca y unificar diseño, idioma y accesibilidad.
- **Problemas que resuelve:** Falta de catálogo global/buscador/filtros, colecciones no navegables/editables, libros no editables, libros `abandoned` mal ubicados, mezcla EN/ES, acciones hover-only en móvil, fallos a11y (`<main>` anidados, modales sin ARIA/Escape).
- **Funcionalidades que incorpora:** Vista de Catálogo con búsqueda y filtros (incl. Favoritos y Abandonados); vista de detalle/edición/borrado de Colecciones; edición de metadatos de libro; confirmaciones y toasts de error globales; unificación de idioma (i18n ES/EN) e iconografía (`lucide-react`); limpieza de código muerto y dependencias.
- **Archivos/módulos afectados:** `src/components/**`, `src/app/{dashboard,collections,quotes,stats,profile}/page.tsx`, `src/styles/globals.css`, `package.json`.
- **Dependencias:** Fase 1.
- **Riesgos:** Cambios visuales extensos; conviene cubrir con pruebas E2E antes/después.
- **Criterios de aceptación:** 100% de textos en un único idioma consistente; todas las acciones CRUD operables en móvil sin hover; cero errores graves de accesibilidad (axe/Lighthouse a11y >= 90); 0 archivos muertos ni dependencias sin uso.

### Fase 4: Calidad, Rendimiento, SEO y Crecimiento
- **Objetivo:** Asegurar mantenibilidad a largo plazo, rendimiento medible y nuevas integraciones de valor.
- **Problemas que resuelve:** Cobertura de tests 0%, falta de caché/paginación, SEO básico, `next lint` deprecado.
- **Funcionalidades que incorpora:** Tests unitarios/integración (Vitest) y E2E (Playwright); `TanStack Query` + paginación; modo oscuro global; metas anuales y rachas; autocompletado vía Open Library / Google Books API; `sitemap.ts`, `robots.ts` y metadatos OpenGraph; optimización de imágenes con `next/image`.
- **Archivos/módulos afectados:** Configuración de tests, `src/app/layout.tsx`, `next.config.ts`, APIs paginadas.
- **Dependencias:** Fases 1–3.
- **Riesgos:** Ninguno crítico; trabajo incremental.
- **Criterios de aceptación:** CI verde con `tsc`, ESLint CLI, Vitest, Playwright y `next build`; Core Web Vitals medidos en verde en producción.

---

## 16. Estado general del proyecto

| Dimensión | Calificación | Resumen |
| :--- | :---: | :--- |
| **Arquitectura y Código** | **5.5 / 10** | Stack moderno y limpio (`tsc` sin errores), pero con deuda técnica visible (código muerto, `BookReaderModal` monolítico, sin middleware ni validación de esquemas). |
| **Funcionalidad Core** | **5.0 / 10** | Biblioteca básica y citas funcionan, pero sesiones/estadísticas están rotas para usuarios registrados, colecciones incompletas y falta catálogo/búsqueda global. |
| **Lector Digital + TTS** | **6.0 / 10** | Base prometedora con gran trabajo en TTS y temas, pero bloqueada por bugs críticos (auto-avance TTS, triple touch, bloqueo en bordes) y falta de TOC/marcadores/resaltados/persistencia. |
| **Diseño y UX** | **6.5 / 10** | Identidad editorial atractiva en desktop, penalizada por mezcla EN/ES, bucle de invitado, acciones hover-only en móvil y carencias de accesibilidad. |
| **Seguridad y Producción** | **3.5 / 10** | **No apto para producción pública aún** por IDORs en notas/citas/colecciones, Stored XSS en portadas EPUB, SQLite en Git y subidas rotas en Vercel. |

**Veredicto honesto:** LitHub se encuentra en un estado de **prototipo avanzado / alpha local** con una dirección visual y de producto muy atractiva, pero **aún no está listo para usuarios reales en producción**. La buena noticia es que la base de datos PostgreSQL/Prisma, el flujo de autenticación JWT y el esqueleto del lector EPUB ya existen; ejecutando de forma disciplinada la **Fase 1 (seguridad, storage cloud y persistencia real)** y la **Fase 2 (estabilización y funciones clave del lector)**, el proyecto dará un salto cualitativo inmediato hacia un producto beta sólido y competitivo.
