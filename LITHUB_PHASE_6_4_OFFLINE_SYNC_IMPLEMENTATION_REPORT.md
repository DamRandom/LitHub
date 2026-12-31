# LITHUB — PHASE 6.3.1 + PHASE 6.4: OFFLINE FUNCTIONALITY FIXES & PERSISTENT SYNCHRONIZATION REPORT

**Date:** 2026-12-31  
**Scope:** Real-world Android PWA offline bug fixes (Phase 6.3.1) + Persistent IndexedDB Outbox & Incremental Synchronization (Phase 6.4)  
**Constraint Verification:** Cloudflare R2 **NOT** connected; zero paid services or unnecessary dependencies added; existing 2-default + 2-personal EPUB LRU policy and strict multi-user isolation preserved.

---

## 1. Executive Summary

A real-world test on an installed Android PWA uncovered four concrete offline failures despite earlier unit tests passing. All four root causes have been diagnosed and fixed, and the persistent offline synchronization architecture (Phase 6.4) is now implemented end-to-end:

1. **Default EPUB offline loading:** Default catalog EPUBs are now proactively pre-cached in IndexedDB (`shared_catalog_assets`) while online, legacy `/uploads/books/...` paths resolve to the permanent catalog entries, and `BookReaderModal.tsx` surfaces explicit offline/integrity errors instead of masking them with a generic fallback.
2. **EPUB backward navigation through preliminary sections:** Replaced percentage-based `currentPage <= 1` / `currentPage >= totalPages` guards with a pure spine/boundary helper (`computeEpubBoundaryState`) driven by EPUB.js's real `location.start.index`, `location.start.displayed`, `location.atStart`, and `location.atEnd`, enabling uninterrupted navigation through covers, title pages, copyright, dedication, TOC, maps, and prologues.
3. **Offline notes, quotes, progress, and reading sessions:** Upgraded IndexedDB (`lithub_offline_db` v2) with per-user `sync_outbox` and `sync_meta` stores, offline-first local state + queue persistence in `context.tsx` (eliminating `"Network error while saving note."` offline), and transactional idempotent sync endpoints (`POST /api/sync/push`, `GET /api/sync/pull`).
4. **Offline bottom navigation (Next.js App Router RSC):** Upgraded `public/sw.js` (`lithub-static-v4`, `lithub-rsc-v1`) to precache static app-shell HTML routes on install and handle client-side Next.js RSC requests (`RSC: 1` / `?_rsc`) offline with graceful fallback to the precached shell.

---

## 2. Root Cause Analysis of the 4 Android PWA Failures

| # | Reproduced Symptom on Android PWA | Root Cause | Fix Implemented |
|---|---|---|---|
| **1** | Default EPUB displayed *"Could not display the EPUB directly in this browser..."* offline | Default EPUBs were only cached lazily on first open; if opened offline for the first time (or referenced via legacy `/uploads/books/...` URL), `fetch()` failed and `BookReaderModal.tsx` overwrote the error with the generic message. | Added `precacheDefaultCatalogEpubs()` on online hydration (`context.tsx`), legacy filename fallback in `resolveDefaultCatalogEntry()` (`epub-cache.ts`), structured cache telemetry, and explicit offline/integrity error preservation in `BookReaderModal.tsx`. |
| **2** | Backward navigation blocked at start of main narrative (unable to reach prologue, TOC, title page, cover) | `BookReaderModal.tsx` gated `prev`/`next` buttons, touch edges, and keyboard shortcuts on `currentPage <= 1` / `currentPage >= totalPages` derived from `percentage` (which is `0%` throughout front-matter). | Created `src/lib/epub-navigation.ts` (`computeEpubBoundaryState`, `canNavigateEpub`) using real `spineIndex === 0 && displayedPage <= 1` for `atStart` and real `atEnd` for end-of-book, clamping progress to `[0, 100]`. |
| **3** | Creating notes offline threw `"Network error while saving note."` | `addNote`, `updateNote`, `addQuote`, `updateBook`, `addSession`, and `updateSession` in `context.tsx` called `fetch()` directly without a persistent offline queue. | Upgraded `lithub_offline_db` to v2 with `sync_outbox` + `sync_meta`, implemented `src/lib/offline/sync-queue.ts`, and refactored `context.tsx` to save optimistically to local state + snapshot + IndexedDB outbox when offline or on network failure. |
| **4** | Tapping bottom navigation tabs offline highlighted the tab but remained stuck on `/dashboard` | Next.js App Router `<Link>` issues client-side RSC fetches (`RSC: 1` / `?_rsc=...`), not `request.mode === 'navigate'`. `public/sw.js` ignored RSC requests and did not precache the static app-shell HTML routes on install. | Updated `public/sw.js` to precache `OFFLINE_SHELL_ROUTE_LIST` into `lithub-pages-v1` on `install` (with `credentials: 'omit'` and `isSafeCacheableResponse`) and intercept RSC requests in `lithub-rsc-v1` (returning `Response.error()` on offline miss so Next.js cleanly falls back to `navigate` → precached shell). |

---

## 3. Architecture & Data Model Changes

- **PostgreSQL / Prisma:** No new migration required. The existing deployed schema (8/8 migrations up to date on Neon) already includes `User.dataEpoch`, `User.syncSeq`, `IdempotencyRecord`, and `version` / `serverSeq` / `deletedAt` across `Book`, `Collection`, `Note`, `Quote`, `Highlight`, `ReadingSession`, and `LoanRecord`.
- **IndexedDB (`lithub_offline_db` v2 — `src/lib/offline/db.ts`):**
  - `shared_catalog_assets`: Permanent 2 default EPUBs (SHA-256 verified, never evicted by LRU, preserved across logout/reset).
  - `user_epub_cache`: Personal EPUBs (max 2 LRU slots per user).
  - `user_snapshots`: Per-user offline library snapshot.
  - `sync_outbox` *(new)*: Keyed by `opId` with `by_usuario` index; stores pending offline mutations (`book`, `collection`, `note`, `quote`, `highlight`, `session`, `loan`, `preferences`) with `dataEpoch`, `retryCount`, and `lastError`.
  - `sync_meta` *(new)*: Keyed by `usuario`; tracks `dataEpoch`, `lastServerSeq`, and `lastSyncedAt`.

---

## 4. Persistent Synchronization Protocol (Phase 6.4)

- **`POST /api/sync/push` (`src/app/api/sync/push/route.ts`):**
  - Strict `getSessionUser()` authentication and `usuario` ownership checks on every entity.
  - **Epoch guard (`409 EPOCH_MISMATCH`):** Rejects any batch or operation created under an older `dataEpoch` (e.g., before a Factory Reset), preventing deleted data from resurrecting.
  - **Idempotency:** Records every applied `opId` in `IdempotencyRecord`; retries return `status: 'duplicate'` without duplicating rows.
  - **Reading session deduplication:** Matches by `entityId` or `(bookId, startedAt)` and applies `Math.max(existing, incoming)` on `durationSeconds` and `pagesRead` so offline timer flushes and retries **never double-count reading time or pages**.
  - **Progress/CFI conflict resolution:** Only overwrites `progress` and `lastCfi` when incoming `lastOpenedAt >= existing.lastOpenedAt`.
  - **Deletions:** Soft-deleted with `deletedAt` tombstones and incremented `serverSeq` for cross-device propagation.
- **`GET /api/sync/pull?sinceSeq=N&dataEpoch=E` (`src/app/api/sync/pull/route.ts`):**
  - Returns incremental deltas (`serverSeq > sinceSeq`, including tombstones) when `sinceSeq > 0` and `dataEpoch` matches.
  - Automatically returns `fullSync: true` on initial sync (`sinceSeq = 0`) or `epochMismatch: true` after a Factory Reset.
- **Client Outbox Runner (`src/lib/offline/sync-queue.ts` + `src/lib/context.tsx`):**
  - Single-flight flush (`inFlightFlushes` map per user), triggered automatically on reconnect (`online`), tab resume (`visibilitychange` with 60s cooldown), and manual `Retry`.
  - Preserves unacknowledged operations on network/5xx errors with exponential backoff metadata.
  - Clears local stale outbox immediately on `409 EPOCH_MISMATCH` and triggers a clean full resync.

---

## 5. Offline UI Status Indicator

- Added `src/components/OfflineSyncBadge.tsx` rendered inside `LibraryProvider` (`src/lib/context.tsx`):
  - Discreet editorial pill aligned with LitHub's warm ivory/espresso palette.
  - Displays: `Offline · N saved locally`, `Syncing…`, `Synced` (transient confirmation), or `Sync paused (N pending)` with a `Retry` action.
  - Hidden when online with zero pending items and no active sync event, keeping the reading UI uncluttered.

---

## 6. Security & Multi-User Isolation Verification

- Every sync push and pull operation is strictly scoped to `session.usuario`. Cross-user mutations (e.g., User A targeting User B's `bookId`) are skipped and never persisted.
- `public/sw.js` refuses to cache any response carrying `Set-Cookie`, `Cache-Control: no-store`, or `Cache-Control: private`, and precaches shell routes with `credentials: 'omit'`.
- `src/lib/local-reset.ts` (`clearLocalPersonalData`) now purges **both** `lithub-pages-v1` and `lithub-rsc-v1` from Cache Storage, clears `sync_outbox` + `sync_meta` + `user_snapshots` + `user_epub_cache` in IndexedDB for the active user, and preserves `lithub-static-v4` and `shared_catalog_assets`.

---

## 7. Files Created & Modified

### Created
- `src/lib/epub-navigation.ts`
- `src/lib/offline/sync-queue.ts`
- `src/app/api/sync/push/route.ts`
- `src/app/api/sync/pull/route.ts`
- `src/components/OfflineSyncBadge.tsx`
- `tests/phase6-4-offline-sync.test.ts`

### Modified
- `src/lib/offline/db.ts`
- `src/lib/offline/epub-cache.ts`
- `src/components/reader/BookReaderModal.tsx`
- `src/lib/context.tsx`
- `src/lib/local-reset.ts`
- `public/sw.js`
- `tests/mocks/prisma-mock.ts`
- `tests/offline-cache-and-storage.test.ts`
- `tests/phase6-security-verification.test.ts`

---

## 8. Validation & Verification Matrix (Honest Layer Breakdown)

| Verification Layer | Status | Scope & Exact Result |
|---|---|---|
| **Prisma Schema Validation** | **PASS** | `npx prisma validate` — schema valid (8/8 migrations already up to date on Neon). |
| **TypeScript Typecheck** | **PASS** | `npx tsc --noEmit` — 0 errors. |
| **ESLint** | **PASS** | `npm run lint` — 0 errors (pre-existing `react-hooks/exhaustive-deps` warnings only). |
| **Unit & API Integration Tests** | **PASS** | `npm test` — **117/117 tests passed** across 37 suites, including all 8 new suites in `tests/phase6-4-offline-sync.test.ts` (preliminary spine navigation, default catalog resolution, transactional push/pull deltas, retry idempotency & non-double-counted sessions, `lastOpenedAt` conflict policy, cross-user isolation, Factory Reset `409 EPOCH_MISMATCH`, SW precache/RSC/cleanup checks). |
| **Next.js Production Build** | **PASS** | `npm run build` — compiled cleanly (`44/44` static pages, `/api/sync/pull` & `/api/sync/push` built, 0 errors). |
| **Headless / Desktop Browser E2E** | **NOT RUN** | Not executed in this turn (automated verification covered via unit + route-handler integration tests). |
| **Physical Android PWA Device Test** | **PENDING USER VERIFICATION** | Real installed Android Chrome PWA offline verification must be executed on-device after deploying this build to Vercel (see Section 11). |

---

## 9. Storage Policy Compliance (2+2 Model)

- **Default EPUBs (2 permanent):** Stored in `shared_catalog_assets`, verified via SHA-256, proactively precached online, exempt from LRU eviction, and preserved across logout/reset.
- **Personal EPUBs (max 2 LRU):** Stored in `user_epub_cache` per user with strict LRU eviction (`selectLruEvictionKeys`) protecting the currently open book.
- **Cloudflare R2:** Not connected (deferred to a future phase as instructed).

---

## 10. Known Limitations & Follow-Up Notes

- Offline deletion/creation of *binary* personal book uploads (uploading a brand-new EPUB/PDF file from disk while offline) still requires connectivity so the server can validate magic bytes and store the file; reading already-cached books, updating progress/CFI/status, creating/editing notes & quotes, and recording reading sessions all work offline.
- Existing installed Android PWAs will automatically activate the updated Service Worker (`lithub-static-v4`) on their next online open (one reload/reopen while online is required before going into Airplane Mode so `lithub-pages-v1` and `shared_catalog_assets` populate).

---

## 11. Step-by-Step Guide for the Next Physical Android PWA Test

1. **Deploy & Update SW (Online):**
   - Deploy this build to Vercel.
   - Open the installed LitHub PWA on Android **while online** and wait ~5 seconds on `/dashboard` (this activates SW `lithub-static-v4`, precaches the app-shell routes, and background-caches both default EPUBs into IndexedDB).
2. **Switch to Airplane Mode (Offline):**
   - Enable Airplane Mode on Android.
   - Verify the discreet `Offline` badge appears when offline actions occur.
3. **Test 1 — Default EPUB Offline:**
   - Open *Blood and Moonlight* or *Silence and Shadow* from Library.
   - Expected: Opens directly in the EPUB reader with zero fallback error. Close and reopen the PWA offline; verify it still opens.
4. **Test 2 — Preliminary Sections Backward Navigation:**
   - Navigate to Chapter 1, then tap the left edge / Previous button repeatedly.
   - Expected: Moves smoothly backward through Prologue, TOC, Dedication, Copyright, Title Page, and Cover without getting stuck at Chapter 1.
5. **Test 3 — Offline Notes, Quotes & Reading Session:**
   - Create a note and a quote inside the reader while offline, read for 1–2 minutes, and close the reader.
   - Expected: Saved immediately with **no** `"Network error while saving note."` message; badge shows pending local changes.
6. **Test 4 — Offline Bottom Navigation:**
   - Tap `Series` (`/collections`), `Quotes` (`/quotes`), `Stats` (`/stats`), and `Library` (`/dashboard`) in the bottom bar while still offline.
   - Expected: Each screen loads its UI and local data instead of staying stuck on `/dashboard`.
7. **Test 5 — Reconnect & Verify Sync:**
   - Disable Airplane Mode.
   - Expected: Badge transitions `Syncing…` → `Synced`; reload the app and confirm the offline note, quote, progress, and reading session duration persisted once (no duplicates, no doubled reading time).
