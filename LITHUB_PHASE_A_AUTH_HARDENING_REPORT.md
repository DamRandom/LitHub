# LITHUB — PHASE A: AUTHENTICATION & DATABASE HARDENING REPORT

**Fecha:** 2026-12-30  
**Alcance:** Endurecimiento del sistema de autenticación y base de datos en Neon PostgreSQL (sin promover `damian.brit0` a `admin`, sin crear la segunda cuenta y sin implementar todavía el panel `/admin/users`).

---

## 1. Cambios Implementados

1. **Modelo `User` y tabla `AuthRateLimit` (Migración aditiva en Neon PostgreSQL)**:
   - Añadidos `isActive Boolean @default(true)`, `mustChangePassword Boolean @default(false)` y `lastLoginAt DateTime?` en `User`.
   - Normalizados los roles existentes (`usuario` / `user`) a `'user'` y actualizado el valor por defecto del esquema a `'user'`. **Ninguna cuenta fue promovida a `admin`.**
   - Creada la tabla `AuthRateLimit` (`key`, `count`, `windowStart`, `expiresAt`, `updatedAt`, índice en `expiresAt`) para rate limiting persistente y atómico en PostgreSQL.
2. **Endurecimiento del login y contraseñas**:
   - Búsqueda insensible a mayúsculas/minúsculas (`mode: 'insensitive'`) con normalización de username.
   - Mensaje genérico único (`Invalid username or password.`) para usuario inexistente, contraseña incorrecta y cuenta desactivada (`isActive === false`), manteniendo comparación ficticia (`DUMMY_PASSWORD_HASH` coste 12) para mitigar enumeración por timing.
   - Elevación de `bcryptjs` a **coste 12** (`BCRYPT_COST = 12`) con **rehash transparente** al iniciar sesión si el hash previo tiene coste inferior, sin invalidar contraseñas existentes.
   - Actualización de `lastLoginAt` únicamente tras login válido; ningún secreto, contraseña, hash o token se imprime en logs.
   - Política de **mínimo 12 caracteres** (`MIN_PASSWORD_LENGTH = 12`) en backend (`src/lib/validation.ts`) y frontend (`src/app/settings/page.tsx`).
   - Eliminada la dependencia nativa `bcrypt` (y `@types/bcrypt`) de `package.json` al confirmarse 0 usos.
3. **Cierre del registro público**:
   - `POST /api/auth/register` devuelve `403 Forbidden` permanentemente.
   - Retirada la pestaña y el formulario de registro de `src/app/page.tsx`; `/register` redirige a `/` (o `/dashboard` si está autenticado).
4. **Rate limiting persistente en Neon PostgreSQL (sin servicios externos)**:
   - Eliminado Upstash y el `Map` en memoria de producción.
   - Implementado `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` atómico en `src/lib/rate-limit.ts` con doble límite: **15 intentos / 15 min por IP** y **5 intentos / 15 min por `(IP, usuario)`**, backoff progresivo en `Retry-After`, HTTP `429` y limpieza automática periódica de ventanas caducadas (sin bloqueos permanentes).
5. **Protección CSRF explícita (`src/lib/csrf.ts` + `src/middleware.ts`)**:
   - Validación exacta de `Origin` / `Referer` y bloqueo de `Sec-Fetch-Site: cross-site` en todos los métodos mutadores (`POST`, `PUT`, `PATCH`, `DELETE`) sobre `/api/*`, sin comparaciones parciales inseguras y sin romper llamadas legítimas de Next.js.
6. **Sesiones y cuentas desactivadas (`src/lib/auth-jwt.ts`)**:
   - `getSessionUser()` exige usuario existente, **`isActive === true`**, firma JWT `HS256` válida y `tokenVersion` coincidente en PostgreSQL.
   - Documentado: incrementar `tokenVersion` (logout, cambio de contraseña o desactivación de cuenta) revoca todas las sesiones activas de ese usuario.

---

## 2. Archivos Modificados y Creados

- **Schema & Migración:** `prisma/schema.prisma`, `prisma/migrations/20261230_phase_a_auth_hardening/migration.sql`
- **Backend & Seguridad:** `src/lib/auth-jwt.ts`, `src/lib/rate-limit.ts`, `src/lib/csrf.ts` (nuevo), `src/lib/validation.ts`, `src/middleware.ts`, `src/app/api/auth/login/route.ts`, `src/app/api/auth/register/route.ts`
- **Frontend & Configuración:** `src/app/page.tsx`, `src/app/settings/page.tsx`, `package.json`
- **Tests:** `tests/phase-a-auth-hardening.test.ts` (nuevo), `tests/helpers/auth-test-helper.ts` (nuevo), `tests/mocks/prisma-mock.ts`, y actualización del helper de prueba en las 8 suites de integración existentes.

---

## 3. Migraciones Creadas y Aplicadas

- **Migración:** `20261230_phase_a_auth_hardening`
- **Estado en Neon PostgreSQL:** `7 migrations found — Database schema is up to date!` (verificado con `npx prisma migrate deploy` y `npx prisma migrate status`).

---

## 4. Estado de los Usuarios Existentes (Sin Datos Sensibles)

Verificado mediante consulta de solo lectura post-migración sobre Neon PostgreSQL:

| Usuario | Rol normalizado | `isActive` | `tokenVersion` | Registros conservados |
|---|---|---|---|---|
| `damianbrito` | `user` (normalizado desde `usuario`) | `true` | `0` | 3 libros, 1 colección |
| `damian.brit0` | `user` (pendiente de promoción en Fase B) | `true` | `0` | 3 libros, 1 colección, 17 sesiones |

Cero contraseñas alteradas, cero datos perdidos y **ninguna cuenta promovida a `admin`** en esta fase.

---

## 5. Resultado de las Pruebas y Validaciones

- `npx prisma validate`: **PASS**
- `npx prisma migrate status`: **PASS** (`7/7` migraciones aplicadas en Neon)
- `npx tsc --noEmit`: **PASS** (0 errores)
- `npm run lint`: **PASS** (0 errores)
- `npm test`: **PASS** (**91/91** tests en 31 suites, incluida `tests/phase-a-auth-hardening.test.ts` cubriendo login correcto/incorrecto, usuario inexistente, mayúsculas, cuenta desactivada, revocación, cambio de contraseña de 12 chars, rehash coste 10→12, registro bloqueado `403`, rate limiting por IP y por IP+usuario bajo concurrencia y expiración de ventana, y validación CSRF)
- `npm run build`: **PASS** (40/40 rutas generadas, Middleware `34.9 kB`)

---

## 6. Vulnerabilidades Corregidas

- **[CRÍTICO]** Registro público abierto (`POST /api/auth/register` + pestaña UI) → **Cerrado (`403`)**.
- **[CRÍTICO]** Falta de `isActive` para suspender cuentas sin borrar datos → **Implementado y exigido en login y `getSessionUser()`**.
- **[ALTO]** Rate limiting efímero en memoria en Vercel Serverless → **Persistente y atómico en Neon PostgreSQL (`AuthRateLimit`) sin servicios externos**.
- **[ALTO]** Ausencia de validación CSRF explícita en APIs mutadoras → **Implementada en `src/middleware.ts` (`validateCsrfRequest`)**.
- **[MEDIO]** Roles inconsistentes (`usuario` vs `user`), login case-sensitive y bcrypt coste 10 → **Normalizados a `user`, login case-insensitive, bcrypt coste 12 con rehash transparente y mínimo de 12 caracteres**.

---

## 7. Vulnerabilidades Pendientes (Planificadas para Fases B y C)

- **Promoción de `damian.brit0` a `admin` y panel `/admin/users`** (Fase B).
- **Purga de `localStorage` por cuenta al hacer `logout()`** en dispositivos compartidos (Fase C).
- **Rotación individual de sesiones por dispositivo** (actualmente `tokenVersion` revoca todas las sesiones de la cuenta de forma global).

---

## 8. Compatibilidad con Vercel y Offline-First

- **Vercel:** 100% compatible con Edge Middleware (`src/lib/csrf.ts` sin dependencias Node) y Serverless Functions (`bcryptjs` puro JS, rate limiting en Neon PostgreSQL sin Redis/Upstash, `x-vercel-forwarded-for` priorizado).
- **Offline-First (Fase 5):** Toda identidad sigue derivándose exclusivamente de `getSessionUser()` en servidor (nunca del cliente), `dataEpoch` e `isActive` permiten invalidación limpia al reconectar, y el modo invitado permanece intacto.

---

## 9. Limitaciones Conocidas

- El incremento de `tokenVersion` (logout o desactivación) invalida simultáneamente todas las sesiones activas de la misma cuenta en otros dispositivos.
- Si se despliega bajo un dominio personalizado distinto al `Host` reenviado por el proxy, debe declararse explícitamente en `ALLOWED_ORIGINS`.

> **Estado:** Fase A completada y verificada. Esperando autorización explícita para iniciar la **Fase B**.
