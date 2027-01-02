import type { ReadingSessionSnapshot } from './reading-tracker'

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface SessionCreateInput {
  bookId: string
  clientSessionKey?: string | null
  date: string
  minutes: number
  seconds: number
  pagesRead: number
  startedAt: string
  endedAt: string
}

export interface SessionUpdateInput {
  minutes: number
  seconds: number
  pagesRead: number
  endedAt: string
}

export interface SessionFlushDeps {
  getSnapshot: () => ReadingSessionSnapshot
  getSessionId: () => string | null
  setSessionId: (id: string) => void
  addSession: (input: SessionCreateInput) => Promise<{ id?: string } | null | undefined>
  updateSession: (id: string, input: SessionUpdateInput) => Promise<unknown>
  keepaliveFetch?: typeof fetch
  storage?: StorageLike | null
  now?: () => number
}

export interface SessionFlushOptions {
  isFinal?: boolean
  useKeepalive?: boolean
  snapshot?: ReadingSessionSnapshot | null
}

/**
 * Pure synchronous upsert for guest reading sessions into localStorage['lithub_guest_data'].
 * Guarantees guest sessions are persisted on pagehide/beforeunload/unmount without duplicates.
 */
export function upsertGuestSessionToStorage(
  storage: StorageLike | null | undefined,
  snap: ReadingSessionSnapshot,
  existingSessionId: string | null,
  nowFn: () => number = Date.now
): string | null {
  if (!storage) return existingSessionId
  try {
    const raw = storage.getItem('lithub_guest_data')
    if (!raw) return existingSessionId
    const parsed = JSON.parse(raw)
    if (!parsed || !Array.isArray(parsed.sessions)) return existingSessionId

    const guestSessionId =
      existingSessionId ||
      (snap.clientSessionKey ? `guest-session-${snap.clientSessionKey}` : `guest-session-${nowFn()}`)
    const idx = parsed.sessions.findIndex((s: { id?: string }) => s?.id === guestSessionId)
    const nextSession = {
      id: guestSessionId,
      bookId: snap.bookId,
      clientSessionKey: snap.clientSessionKey ?? null,
      date: snap.date,
      minutes: snap.minutes,
      seconds: snap.seconds,
      pagesRead: snap.pagesRead,
      startedAt: snap.startedAt,
      endedAt: snap.endedAt,
    }
    if (idx >= 0) {
      parsed.sessions[idx] = { ...parsed.sessions[idx], ...nextSession }
    } else {
      parsed.sessions.unshift(nextSession)
    }
    storage.setItem('lithub_guest_data', JSON.stringify(parsed))
    return guestSessionId
  } catch {
    /* ignore storage quota or JSON errors on unload */
    return existingSessionId
  }
}

export type TtsPostPageTurnAction = 'continue' | 'stop' | 'abort_preserve_state'

/**
 * Pure decision helper for TTS state after an async page-turn transition.
 * - If TTS is paused/stopped/closed by the user during transition -> 'abort_preserve_state' (do NOT overwrite paused state).
 * - If TTS is still active ('playing' | 'loading') but viewer unmounted -> 'stop' (prevent stuck 'loading' state).
 * - Otherwise -> 'continue' extracting and speaking the next page.
 */
export function resolveTtsPostPageTurnAction(params: {
  ttsOpen: boolean
  status: string
  hasViewer: boolean
}): TtsPostPageTurnAction {
  const isActive = params.status === 'playing' || params.status === 'loading'
  if (!params.ttsOpen || !isActive) {
    return 'abort_preserve_state'
  }
  if (!params.hasViewer) {
    return 'stop'
  }
  return 'continue'
}

/**
 * Coordinates serialized session flushes and unload keepalive flushes for a single reading session.
 * Prevents duplicate POST /api/sessions when visibilitychange, pagehide, beforeunload, and unmount
 * fire in rapid succession before the initial sessionId is returned, while allowing retries on failure.
 */
export class ReadingSessionFlushCoordinator {
  private flushQueue: Promise<void> = Promise.resolve()
  private lastPersisted: { seconds: number; pagesRead: number } = { seconds: 0, pagesRead: 0 }
  private lastKeepaliveSent: { seconds: number; pagesRead: number } | null = null
  private createInFlight = false
  private keepalivePostSent = false
  private sessionEpoch = 0

  reset(): void {
    this.sessionEpoch += 1
    this.lastPersisted = { seconds: 0, pagesRead: 0 }
    this.lastKeepaliveSent = null
    this.createInFlight = false
    this.keepalivePostSent = false
  }

  flush(deps: SessionFlushDeps, options?: SessionFlushOptions): Promise<void> {
    const isFinal = Boolean(options?.isFinal)
    const useKeepalive = Boolean(options?.useKeepalive)
    const explicitSnapshot = options?.snapshot ?? null

    if (useKeepalive) {
      const snap = explicitSnapshot || deps.getSnapshot()
      if (!snap.bookId || (snap.seconds <= 0 && snap.pagesRead <= 0)) {
        return Promise.resolve()
      }

      const existingSessionId = deps.getSessionId() || snap.sessionId
      const isGuestBook = snap.bookId.startsWith('guest-')

      if (isGuestBook) {
        const storage =
          deps.storage !== undefined
            ? deps.storage
            : typeof window !== 'undefined' && typeof localStorage !== 'undefined'
            ? localStorage
            : null
        const savedId = upsertGuestSessionToStorage(storage, snap, existingSessionId, deps.now)
        if (savedId) {
          deps.setSessionId(savedId)
          this.lastPersisted = { seconds: snap.seconds, pagesRead: snap.pagesRead }
        }
        return Promise.resolve()
      }

      const fetchFn =
        deps.keepaliveFetch ?? (typeof fetch === 'function' ? fetch : undefined)
      if (!fetchFn) {
        return Promise.resolve()
      }

      // Skip redundant consecutive keepalive requests when neither seconds nor pagesRead increased
      if (
        this.lastKeepaliveSent &&
        snap.seconds <= this.lastKeepaliveSent.seconds &&
        snap.pagesRead <= this.lastKeepaliveSent.pagesRead
      ) {
        return Promise.resolve()
      }

      // When clientSessionKey is present, PostgreSQL ON CONFLICT ("usuario", "clientSessionKey")
      // atomically deduplicates & merges parallel POSTs (e.g., visibilitychange + pagehide) with
      // zero lost data. Only suppress concurrent keepalive POSTs when no clientSessionKey exists.
      if (!existingSessionId && !snap.clientSessionKey && (this.createInFlight || this.keepalivePostSent)) {
        return Promise.resolve()
      }

      const epochAtDispatch = this.sessionEpoch
      const nextKeepalivePayload = { seconds: snap.seconds, pagesRead: snap.pagesRead }

      try {
        const url = existingSessionId ? `/api/sessions/${existingSessionId}` : '/api/sessions'
        const method = existingSessionId ? 'PUT' : 'POST'
        const promise = fetchFn(url, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bookId: snap.bookId,
            ...(snap.clientSessionKey ? { clientSessionKey: snap.clientSessionKey } : {}),
            date: snap.date,
            minutes: snap.minutes,
            seconds: snap.seconds,
            pagesRead: snap.pagesRead,
            startedAt: snap.startedAt,
            endedAt: snap.endedAt,
          }),
          keepalive: true,
        })
        // Mark sent only after fetchFn has successfully initiated the request
        this.lastKeepaliveSent = nextKeepalivePayload
        if (!existingSessionId && !snap.clientSessionKey) {
          this.keepalivePostSent = true
        }
        if (promise && typeof promise.catch === 'function') {
          promise.catch(() => {
            // Never let a stale request from a previous session (before reset()) mutate new state
            if (this.sessionEpoch !== epochAtDispatch) {
              return
            }
            // Compare by object reference identity so an older failure never clears a newer payload;
            // if the latest active payload fails, reset to null to allow a clean retry.
            if (this.lastKeepaliveSent === nextKeepalivePayload) {
              this.lastKeepaliveSent = null
            }
            if (!existingSessionId) {
              this.keepalivePostSent = false
            }
          })
        }
      } catch {
        if (this.sessionEpoch === epochAtDispatch) {
          if (this.lastKeepaliveSent === nextKeepalivePayload) {
            this.lastKeepaliveSent = null
          }
          if (!existingSessionId) {
            this.keepalivePostSent = false
          }
        }
      }
      return Promise.resolve()
    }

    // Serialized path: mark createInFlight synchronously BEFORE queuing if no sessionId exists,
    // so an immediate synchronous pagehide/beforeunload event sees the in-flight creation!
    const previewSnap = explicitSnapshot || deps.getSnapshot()
    const previewSessionId = deps.getSessionId() || previewSnap.sessionId
    const willCreate =
      Boolean(previewSnap.bookId) &&
      (previewSnap.seconds > 0 || previewSnap.pagesRead > 0) &&
      !previewSessionId &&
      !this.createInFlight &&
      !this.keepalivePostSent

    if (willCreate) {
      this.createInFlight = true
    }

    const task = this.flushQueue.then(async () => {
      const snap = explicitSnapshot || deps.getSnapshot()
      if (!snap.bookId || (snap.seconds <= 0 && snap.pagesRead <= 0)) {
        if (willCreate) this.createInFlight = false
        return
      }

      const existingSessionId = deps.getSessionId() || snap.sessionId
      const secondsDelta = snap.seconds - this.lastPersisted.seconds
      const pagesChanged = snap.pagesRead !== this.lastPersisted.pagesRead
      const unchangedOrInsignificant =
        existingSessionId !== null && !pagesChanged && secondsDelta < 15
      if (unchangedOrInsignificant && !isFinal) {
        if (willCreate) this.createInFlight = false
        return
      }

      try {
        if (!existingSessionId) {
          if (!snap.clientSessionKey && this.keepalivePostSent) {
            return
          }
          this.createInFlight = true
          const created = await deps.addSession({
            bookId: snap.bookId,
            ...(snap.clientSessionKey ? { clientSessionKey: snap.clientSessionKey } : {}),
            date: snap.date,
            minutes: snap.minutes,
            seconds: snap.seconds,
            pagesRead: snap.pagesRead,
            startedAt: snap.startedAt,
            endedAt: snap.endedAt,
          })
          if (created?.id) {
            deps.setSessionId(created.id)
            this.lastPersisted = { seconds: snap.seconds, pagesRead: snap.pagesRead }
            this.keepalivePostSent = false
          }
        } else {
          await deps.updateSession(existingSessionId, {
            minutes: snap.minutes,
            seconds: snap.seconds,
            pagesRead: snap.pagesRead,
            endedAt: snap.endedAt,
          })
          this.lastPersisted = { seconds: snap.seconds, pagesRead: snap.pagesRead }
        }
      } catch (err) {
        console.warn('Error flushing reading session:', err)
      } finally {
        this.createInFlight = false
      }
    })

    this.flushQueue = task.catch(() => {})
    return this.flushQueue
  }
}
