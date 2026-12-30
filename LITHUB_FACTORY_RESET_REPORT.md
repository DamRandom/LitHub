# LITHUB — FACTORY RESET IMPLEMENTATION REPORT

**Date:** 2026-12-30  
**Scope:** Account-level Factory Reset (`Data management` in Settings + transactional `POST /api/account/reset` + local/offline cleanup + automated test suite)

---

## 1. Files Created & Modified

| File | Action | Purpose |
| --- | --- | --- |
| [src/app/api/account/reset/route.ts](file:///d:/AI/Projects/lithub/src/app/api/account/reset/route.ts) | Created | Transactional `POST /api/account/reset` endpoint with session auth, rate limiting, password verification, full personal data wipe, default catalog re-provisioning, session/sync epoch bump, and post-commit private file cleanup. |
| [src/lib/local-reset.ts](file:///d:/AI/Projects/lithub/src/lib/local-reset.ts) | Created | Client-side `clearLocalPersonalData()` utility that purges personal `localStorage` keys and `lithub_offline_db` IndexedDB while preserving the Service Worker, manifest, and static app-shell caches. |
| [src/app/settings/page.tsx](file:///d:/AI/Projects/lithub/src/app/settings/page.tsx) | Modified | Added editorial `Data management` section (`Reset application data` + compact `Reset to factory settings` button with Lucide `RotateCcw` icon, zero emojis) and the `Reset application data?` confirmation modal requiring current password, explicit checkbox confirmation, and online connectivity. |
| [tests/mocks/prisma-mock.ts](file:///d:/AI/Projects/lithub/tests/mocks/prisma-mock.ts) | Modified | Added `highlight`, `userPreferences`, `idempotencyRecord`, `deleteMany` across all personal models, and a serialized, rollback-capable `$transaction` with failure-injection support (`__setMockTxFailureHook`). |
| [tests/factory-reset.test.ts](file:///d:/AI/Projects/lithub/tests/factory-reset.test.ts) | Created | Automated test suite validating all 12 mandatory security, isolation, transactional, rollback, statistics-zeroing, and concurrency scenarios. |

---

## 2. Backend Endpoint

- **Route:** `POST /api/account/reset`
- **Authentication:** Requires a valid authenticated session via `getSessionUser()` (`401` if unauthenticated or revoked).
- **Ownership:** Always derived strictly from the authenticated session (`sessionUser.usuario`); any user identifier sent in the request body is ignored.
- **Request body:**
  ```json
  {
    "currentPassword": "...",
    "confirmReset": true
  }
  ```
- **Responses:**
  - `200 OK`: `{ success: true, dataEpoch, defaultBooksCount, filesRemoved }` + fresh `HttpOnly` session cookie for the current device.
  - `400 Bad Request`: Missing password, missing explicit `confirmReset: true`, or malformed JSON.
  - `401 Unauthorized`: Unauthenticated session or incorrect `currentPassword` (generic message, never logs or leaks credentials).
  - `429 Too Many Requests`: Rate limit exceeded (`Retry-After` header included).
  - `500 Internal Server Error`: Transactional failure (database rolled back atomically).

---

## 3. Affected Tables & Relations

All 11 personal models associated with `User.usuario` in `prisma/schema.prisma` are cleared exclusively for the authenticated user (`where: { usuario }`):

1. `Highlight` (highlights & CFI ranges)
2. `Note` (reading notes)
3. `Quote` (saved quotes & quote image references)
4. `ReadingSession` (reading history, duration, pages read, streaks)
5. `LoanRecord` (loaned books)
6. `MonthlyPlannedBook` (monthly reading plans)
7. `ReadingGoal` (annual/monthly reading goals)
8. `Book` (user-uploaded books, progress, `lastCfi`, dates, and previous default-book copies)
9. `Collection` (personal collections)
10. `UserPreferences` (reader theme, font size, layout preferences)
11. `IdempotencyRecord` (offline/sync idempotency ledger)

### Preserved Account Fields (`User`)
- Identity & credentials: `usuario`, `nombre`, `apellido`, `email`, `passwordHash`, `rol`, `isActive`, `mustChangePassword`, `createdAt`, `lastLoginAt`.
- Non-destructive account metadata: `bio`, `avatar`, `intereses`.
- Updated security/sync counters:
  - `tokenVersion`: incremented (`+ 1`) to revoke all other active sessions.
  - `dataEpoch`: incremented (`+ 1`) to invalidate any delayed offline sync payloads from before the reset.
  - `syncSeq`: reset to `0`.

### Default Catalog Re-Provisioning
- Inside the same transaction, the user's starter library is re-provisioned from `DEFAULT_BOOK_CATALOG` (the 2 permanent default EPUBs in `/catalog/defaults/`) plus a clean default collection.
- Both starter copies are created in an untouched initial state (`status: 'unread'`, `progress: 0`, `dateStarted: null`, `dateFinished: null`, `lastCfi: null`, `lastOpenedAt: null`, `isFavorite: false`), guaranteeing that **all statistics, counters, streaks, and calendar entries evaluate to `0`**.
- Shared catalog assets in `/catalog/defaults/` are never modified or deleted.

---

## 4. Transaction & Rollback Strategy

- All database deletions, user counter updates (`tokenVersion`, `dataEpoch`, `syncSeq`), and default catalog re-provisioning execute inside a single `prisma.$transaction(async (tx) => { ... })`.
- If any operation inside the transaction throws, PostgreSQL automatically rolls back the entire reset, leaving the account's existing data intact.
- Owned private files referenced by the user's deleted books/quotes (`/api/files/<usuario>/...`) are collected before the transaction and deleted **only after** the database transaction commits, using `deleteOwnedPrivateFile()` with strict ownership checks. Files under `/catalog/defaults/` are explicitly excluded.
- No new Prisma migration was required because `tokenVersion`, `dataEpoch`, and `syncSeq` are already deployed on Neon PostgreSQL (`7/7` migrations up to date).

---

## 5. Password & Rate-Limit Protection

- **Password verification:** `currentPassword` is verified server-side against `User.passwordHash` via `verifyPassword()` (`bcryptjs`). The password is never persisted in `localStorage`, `sessionStorage`, IndexedDB, cookies, or logs.
- **Rate limiting:** Protected by the persistent PostgreSQL `AuthRateLimit` limiter (`checkRateLimit`, namespace `account-reset`, 5 attempts per 15 minutes per IP + account).
- **CSRF protection:** Covered automatically by `src/middleware.ts` + `src/lib/csrf.ts` for all mutating `/api/*` requests.

---

## 6. Offline Behavior & Local Storage Cleanup

- **Online requirement:** The Settings modal checks `navigator.onLine` (and listens to `online`/`offline` events) and blocks execution with a clear inline message when offline, preventing partial local-only resets.
- **Local cleanup ([src/lib/local-reset.ts](file:///d:/AI/Projects/lithub/src/lib/local-reset.ts)):** Immediately after a `200 OK` response from `/api/account/reset`, `clearLocalPersonalData()` removes:
  - Personal `localStorage` keys (`epub_cfi_*`, `lithub_tts_*`, `lithub_sync_*`, `lithub_offline_*`, `lithub_pending_reading_session_v1`, and guest fallback keys).
  - Personal IndexedDB database (`lithub_offline_db`).
- **Preserved PWA assets:** Service Worker registration, `manifest.webmanifest`, and static app-shell caches are intentionally preserved so the installed PWA continues functioning seamlessly.
- **Post-reset navigation:** Uses `window.location.replace('/dashboard')` to perform a clean reload of application context and memory state.

---

## 7. Session Invalidation Strategy

- On commit, `User.tokenVersion` is incremented by `1`.
- All pre-existing JWT cookies on other devices or tabs immediately fail `getSessionUser()` validation (`401 Unauthorized`).
- The response sets a freshly signed `HttpOnly` auth cookie (`AUTH_COOKIE_NAME`) carrying the new `tokenVersion`, keeping only the current session active without forcing a manual re-login on the initiating device.
- `User.dataEpoch` is incremented by `1` and `syncSeq` is reset to `0`, ensuring any stale offline sync queue from another device is rejected rather than re-applying deleted data.

---

## 8. Validation & Test Results

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `npx tsc --noEmit` | **PASS** (0 errors) |
| ESLint | `npm run lint` | **PASS** (0 errors; only 3 pre-existing `exhaustive-deps` warnings in `BookReaderModal.tsx`) |
| Automated Tests | `npm test` | **PASS** (**95 / 95** tests across **32 suites**, 0 failures) |
| Production Build | `npm run build` | **PASS** (41 / 41 routes compiled cleanly, including `ƒ /api/account/reset` and `○ /settings`) |

### Factory Reset Test Coverage ([tests/factory-reset.test.ts](file:///d:/AI/Projects/lithub/tests/factory-reset.test.ts))
All 12 mandatory scenarios verified and passing:
1. Rejects reset with incorrect password (`401`), leaving all user data intact.
2. Rejects unauthenticated requests (`401`).
3. Cross-user isolation: resetting User A leaves User B's books, collections, notes, quotes, sessions, and private files completely untouched.
4. Deletes all personal books, collections, notes, quotes, highlights, sessions, loans, goals, preferences, and idempotency records for User A.
5. Preserves User A's credentials and account identity (`login` continues working with the same password).
6. Preserves shared global default catalog assets (`/catalog/defaults/*`).
7. Restores User A's 2 default books in clean `unread` / `0%` state and revokes pre-reset session tokens on other devices while keeping the newly issued token valid.
8. All statistics counters (`computeDailyStats`, `computeMonthlyStats`, `computeAnnualStats`, `computeReadingStreak`, `computeCalendarMonth`) evaluate strictly to `0`.
9. No residual sessions, progress, or stale stats remain after reset.
10. Increments `dataEpoch` and resets `syncSeq` to `0` for offline sync invalidation.
11. Handles concurrent reset requests safely without corrupting or duplicating default books.
12. Mid-transaction failure triggers full atomic rollback, preserving all original records and private files.

---

## 9. Known Limitations

- **External storage cleanup is best-effort post-commit:** Private files in storage (`/api/files/<usuario>/...`) are deleted after the PostgreSQL transaction commits so a storage hiccup cannot block or break database consistency; if a transient storage error occurs, an orphaned blob could remain in storage without any database reference pointing to it.
- **Other devices' local storage:** Incrementing `tokenVersion` and `dataEpoch` revokes other devices' sessions and blocks stale syncs on their next API request, but each secondary device's local browser storage is only cleared when it detects the revoked session/epoch on reconnect.
- **Online-only operation:** By design, Factory Reset requires an active internet connection so PostgreSQL remains the single source of truth.
