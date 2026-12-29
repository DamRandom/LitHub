# LITHUB — SETTINGS PAGE & ACCOUNT UI REFINEMENT V1 REPORT

Date: 2026-12-28  
Scope: Dedicated `/settings` route replacing the redundant `/profile` experience, extensible category architecture, persistent profile picture upload, refined Personal Information and Change Password flows, and editorial mobile-first design aligned with LitHub's visual identity. Phase 2 not started.

---

## 1. Previous Routing Problem & Root Cause

- Previously, `Navbar.tsx` rendered `<Link href="/profile">My Profile</Link>` unconditionally inside the account dropdown—even when the user was already on `/profile`. Tapping the avatar on `/profile` presented the same "My Profile" entry again, creating redundant self-navigation.
- **Resolution**:
  - Established a dedicated `/settings` route (`src/app/settings/page.tsx`) protected by `src/middleware.ts` (`AUTH_ONLY_PATHS = ['/profile', '/settings']`).
  - Converted legacy `/profile` (`src/app/profile/page.tsx`) into a clean server redirect (`redirect('/settings')`) so any existing links or bookmarks resolve cleanly to `/settings`.
  - Renamed the account menu entry in `Navbar.tsx` from `"My Profile"` to **`"Settings"`** linking directly to `/settings`, and conditionally hid that entry whenever `pathname === '/settings'` so the active Settings route never offers a redundant button reopening itself.

---

## 2. New Settings Architecture

`src/app/settings/page.tsx` uses a declarative category array (`SETTINGS_CATEGORIES`) with compact editorial underline navigation:
- **Account**: Personal Information, Profile Picture, Username, Reading Interests.
- **Security**: Change Password (structured for future security preferences).
- **Extensible**: Future categories (`Reading Preferences`, `Appearance`, `Notifications`, `Privacy`, `Application Settings`) can be added to `SETTINGS_CATEGORIES` with independent section views without stacking all sections or redesigning the page.

---

## 3. Components & Files Modified

| File | Changes |
|---|---|
| `src/app/settings/page.tsx` (new) | Dedicated editorial Settings page with circular avatar upload/replace/remove, clean Account Summary (`Full Name`, `Member since MM/DD/YYYY`, full-width secondary `Sign Out`), category tabs (`Account` / `Security`), refined Personal Information form, and streamlined Change Password form. |
| `src/app/profile/page.tsx` | Replaced duplicated profile page with a clean `redirect('/settings')`. |
| `src/components/Navbar.tsx` | Updated account menu entry from `"My Profile"` to `"Settings"` (`/settings`), hid the entry when already on `/settings`, and rendered the user's circular `avatar` image in the header button when set. |
| `src/app/api/auth/profile/route.ts` | Added validated `avatar` persistence to `PUT /api/auth/profile` (supports clearing to `""` or saving JPEG/PNG/WebP data URLs up to 512 KB verified by `detectSafeCoverImage` magic bytes; blocks SVG/HTML/XSS). |
| `src/middleware.ts` | Added `/settings` to `AUTH_ONLY_PATHS`. |
| `tests/api-integration.test.ts` | Added HTTP runtime integration assertions verifying SVG XSS avatar rejection (`400`) and genuine PNG avatar persistence across `PUT /api/auth/profile` and `GET /api/auth/me`. |

---

## 4. Profile Picture Storage Implementation

- **Database field reused**: `User.avatar` (`String? @default("")` in `prisma/schema.prisma`), already returned by `GET /api/auth/me` and `PUT /api/auth/profile`—no schema migration required.
- **Client flow (`src/app/settings/page.tsx`)**:
  - Tapping the circular avatar (or `Add photo` / `Replace photo`) opens the device image picker (`image/jpeg`, `image/png`, `image/webp`, max 5 MB raw).
  - Center-crops and resizes to a crisp `256×256` JPEG data URL via HTML5 Canvas, displays an immediate preview with a loading overlay, and persists via `editUser({ avatar })`.
  - Also supports removing the profile picture (`Remove`) and reverts cleanly with an error toast if saving fails.
- **Server security (`src/app/api/auth/profile/route.ts`)**:
  - Validates MIME prefix (`image/jpeg`, `image/png`, `image/webp`), size cap (`<= 512 KB`), and raw magic bytes via `detectSafeCoverImage(buf)`—strictly rejecting SVG/HTML payloads.
- **Persistence**: Stored in Neon PostgreSQL on the user record, so it persists across reloads, logout/login, and across devices without requiring external S3/R2 bucket configuration.

---

## 5. Form & Password Changes

- **Account Summary**:
  - Replaced black square initials with a warm circular avatar placeholder (`#F3EDE7` / `#E2D9D0` + subtle `User` icon) or the user's uploaded photo.
  - Displays full name in editorial serif + `Member since MM/DD/YYYY` on a single line using the real stored `createdAt` / `fechaRegistro`.
  - Removed the `"USER"` badge, `@username (Primary Key)` line, and calendar icon.
  - Centered full-width secondary `Sign Out` button.
- **Personal Information**:
  - Renamed `"Username (Primary Key)"` to **`Username`** (removed key icon and parenthetical).
  - Removed all asterisks (`*`) from field labels while preserving internal validation rules.
- **Change Password**:
  - Removed all lock icons, redundant explanatory text, and long parenthetical descriptions.
  - Clean conventional layout: `Current Password`, `New Password`, `Confirm New Password` with consistent visibility toggles (`Eye` / `EyeOff`), matching validation, 8-char minimum, empty-to-keep behavior, and existing server-side `currentPassword` verification + `tokenVersion` rotation.

---

## 6. Validation Results

| Check | Command | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | **PASS** (0 errors) |
| ESLint | `npm run lint` | **PASS** (0 errors; 3 pre-existing warnings in `BookReaderModal.tsx`) |
| Automated Tests | `npm test` | **PASS** (**39/39 tests passing** across 14 suites, including avatar XSS rejection & persistence) |
| Production Build | `npm run build` | **PASS** (exit code 0, 27 routes including `/settings` + Middleware `34.2 kB`) |

---

## 7. Limitations & Pending Work

- End-to-end interactive verification in a live mobile browser / Android PWA (tapping the avatar to pick a device photo, switching categories, saving changes, signing out and back in, and checking back-button navigation) could not be executed automatically in this local environment because Chrome Remote Debugging is not enabled; recommend quick manual verification after deployment.
- Phase 2 has not been started.
