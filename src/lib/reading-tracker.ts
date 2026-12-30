import { formatLocalDateKey } from './reading-streak'

export const INACTIVITY_THRESHOLD_MS = 5 * 60 * 1000 // 5 minutes
export const CONFIRMATION_COUNTDOWN_MS = 30 * 1000 // 30 seconds
export const CHECKPOINT_INTERVAL_MS = 15 * 1000 // 15 seconds
export const MAX_TICK_DELTA_MS = 10 * 1000 // Guard against OS sleep / throttled background jumps
export const PENDING_SESSION_STORAGE_KEY = 'lithub_pending_reading_session_v1'

export type TrackerLifecycleState =
  | 'idle'
  | 'active'
  | 'paused_hidden'
  | 'awaiting_confirmation'
  | 'finalized'

export type TrackedBookFormat = 'epub' | 'pdf' | 'physical'

export interface TrackerStartOptions {
  bookId: string
  format: TrackedBookFormat
  initialPage: number
  totalPages: number
  initialCfi?: string | null
  initialLocationKey?: string | null
  initialProgress?: number
}

export interface TrackerNavigationEvent {
  page: number
  /** Unique location identifier (EPUB CFI / screen key, or PDF page number string) */
  locationKey?: string | null
  cfi?: string | null
  progress?: number
  /** Explicit direction when known (e.g. from EPUB next/prev or page delta) */
  direction?: 'forward' | 'backward' | 'jump' | 'initial'
}

export interface TrackerTickResult {
  state: TrackerLifecycleState
  activeSeconds: number
  pagesRead: number
  showInactivityModal: boolean
  confirmationRemainingSeconds: number
  shouldCheckpoint: boolean
  shouldAutoFinalize: boolean
}

export interface ReadingSessionSnapshot {
  sessionId: string | null
  bookId: string
  date: string
  startedAt: string
  endedAt: string
  seconds: number
  minutes: number
  pagesRead: number
  currentPage: number
  progress: number
  lastCfi: string | null
  visitedCount: number
}

export interface PendingSessionCheckpoint {
  sessionId: string | null
  bookId: string
  date: string
  startedAt: string
  endedAt: string
  seconds: number
  minutes: number
  pagesRead: number
  isGuest: boolean
  updatedAt: number
}

/**
 * Normalizes an EPUB CFI or location key so trivial whitespace differences
 * do not cause duplicate page counts.
 */
export function normalizeLocationKey(
  format: TrackedBookFormat,
  page: number,
  locationKey?: string | null
): string {
  if (format === 'epub' && locationKey && locationKey.trim().length > 0) {
    return `epub:${locationKey.trim()}`
  }
  return `${format}:page:${Math.max(1, Math.round(page || 1))}`
}

/**
 * Centralized, deterministic Reading Session Tracker.
 *
 * Responsibilities:
 * 1. Automatic start when opening a book (no Play button).
 * 2. Real elapsed active reading time using wall-clock timestamps (no setInterval drift).
 * 3. Visibility/lock-screen handling: never counts background time; resumes seamlessly without duplicate sessions.
 * 4. Smart Reading Activity Check: triggers after 5m of inactivity (unless TTS is playing),
 *    runs a real-time 30s countdown, supports single-button confirmation, and auto-finalizes once at 0.
 * 5. Accurate page tracking & deduplication: distinguishes current position, visited pages,
 *    counted pages read, and total book progress; backward re-reading accumulates time without
 *    duplicating already-counted pages.
 */
export class ReadingTrackerEngine {
  private readonly nowFn: () => number

  private state: TrackerLifecycleState = 'idle'
  private bookId = ''
  private format: TrackedBookFormat = 'epub'
  private totalPages = 100
  private currentPage = 1
  private currentProgress = 0
  private currentCfi: string | null = null
  private sessionId: string | null = null

  private startedAtMs = 0
  private lastTickMs = 0
  private lastActivityMs = 0
  private lastCheckpointMs = 0
  private activeElapsedMs = 0

  private confirmationDeadlineMs = 0
  private pausedConfirmationRemainingMs = 0
  private pausedFromConfirmation = false
  private autoFinalizeSignaled = false

  // Page tracking & deduplication state
  private visitedLocationKeys = new Set<string>()
  private countedLocationKeys = new Set<string>()
  private pagesReadCount = 0
  private hasInitialLocation = false

  constructor(nowFn: () => number = () => Date.now()) {
    this.nowFn = nowFn
  }

  start(options: TrackerStartOptions): void {
    const now = this.nowFn()
    this.bookId = options.bookId
    this.format = options.format
    this.totalPages = Math.max(1, options.totalPages || 100)
    this.currentPage = Math.max(1, Math.round(options.initialPage || 1))
    this.currentProgress = Math.max(0, Math.min(100, Math.round(options.initialProgress || 0)))
    this.currentCfi = options.initialCfi || null
    this.sessionId = null

    this.startedAtMs = now
    this.lastTickMs = now
    this.lastActivityMs = now
    this.lastCheckpointMs = now
    this.activeElapsedMs = 0

    this.confirmationDeadlineMs = 0
    this.pausedConfirmationRemainingMs = 0
    this.pausedFromConfirmation = false
    this.autoFinalizeSignaled = false

    this.visitedLocationKeys.clear()
    this.countedLocationKeys.clear()
    this.pagesReadCount = 0

    const initKey = normalizeLocationKey(
      this.format,
      this.currentPage,
      options.initialLocationKey || options.initialCfi
    )
    this.visitedLocationKeys.add(initKey)
    this.countedLocationKeys.add(initKey)
    this.hasInitialLocation = Boolean(options.initialLocationKey || options.initialCfi || this.format !== 'epub')

    this.state = 'active'
  }

  getState(): TrackerLifecycleState {
    return this.state
  }

  getBookId(): string {
    return this.bookId
  }

  getSessionId(): string | null {
    return this.sessionId
  }

  setSessionId(id: string | null): void {
    if (id && !this.sessionId) {
      this.sessionId = id
    }
  }

  getActiveSeconds(): number {
    return Math.floor(this.activeElapsedMs / 1000)
  }

  getPagesRead(): number {
    return this.pagesReadCount
  }

  getVisitedCount(): number {
    return this.visitedLocationKeys.size
  }

  getCurrentPage(): number {
    return this.currentPage
  }

  getCurrentProgress(): number {
    return this.currentProgress
  }

  getCurrentCfi(): string | null {
    return this.currentCfi
  }

  getConfirmationRemainingSeconds(): number {
    if (this.state === 'awaiting_confirmation') {
      const rem = Math.max(0, this.confirmationDeadlineMs - this.nowFn())
      return Math.ceil(rem / 1000)
    }
    if (this.state === 'paused_hidden' && this.pausedFromConfirmation) {
      return Math.ceil(Math.max(0, this.pausedConfirmationRemainingMs) / 1000)
    }
    return 0
  }

  /**
   * Records a meaningful user interaction (tap, click, key press, selection, TTS control).
   * Resets inactivity timer without resetting the reading stopwatch.
   */
  recordActivity(): void {
    if (this.state === 'idle' || this.state === 'finalized') return
    if (this.state === 'active') {
      this.lastActivityMs = this.nowFn()
    }
  }

  /**
   * Records a page/location navigation event from EPUB.js, PDF viewer, or physical progress update.
   *
   * Page counting strategy:
   * - Initial location on book open is seeded into visited + counted sets so opening never adds a page.
   * - Navigating FORWARD to an unvisited location/page increments pagesRead by 1 (or page delta for PDF jumps
   *   when sequentially stepping; for large jumps we count the newly landed page, not skipped unread pages).
   * - Navigating BACKWARD (re-reading) marks the location as visited so returning forward later does NOT
   *   double-count, never increments pagesRead, and counts as valid reading activity (keeps timer active).
   * - Physical books never invent pages from digital navigation inside this tracker.
   */
  recordNavigation(event: TrackerNavigationEvent): { countedNewPage: boolean; pagesRead: number } {
    if (this.state === 'idle' || this.state === 'finalized') {
      return { countedNewPage: false, pagesRead: this.pagesReadCount }
    }

    const prevPage = this.currentPage
    const nextPage = Math.max(1, Math.round(event.page || prevPage))
    const key = normalizeLocationKey(this.format, nextPage, event.locationKey || event.cfi)

    if (event.cfi) {
      this.currentCfi = event.cfi
    }
    if (typeof event.progress === 'number' && !Number.isNaN(event.progress)) {
      this.currentProgress = Math.max(0, Math.min(100, Math.round(event.progress)))
    }
    this.currentPage = nextPage

    // First real EPUB location emitted right after display() seeds the starting screen without counting a page
    if (event.direction === 'initial' || !this.hasInitialLocation) {
      this.hasInitialLocation = true
      this.visitedLocationKeys.add(key)
      this.countedLocationKeys.add(key)
      return { countedNewPage: false, pagesRead: this.pagesReadCount }
    }

    // Any real navigation is meaningful reading activity
    this.recordActivity()

    if (this.format === 'physical') {
      this.visitedLocationKeys.add(key)
      return { countedNewPage: false, pagesRead: this.pagesReadCount }
    }

    let direction = event.direction
    if (!direction) {
      if (nextPage < prevPage) direction = 'backward'
      else if (nextPage > prevPage) direction = 'forward'
      else direction = 'forward'
    }

    const alreadyVisited = this.visitedLocationKeys.has(key)
    const alreadyCounted = this.countedLocationKeys.has(key)
    this.visitedLocationKeys.add(key)

    if (direction === 'backward') {
      // Re-reading earlier pages: mark as counted so stepping forward over them again doesn't double-count
      this.countedLocationKeys.add(key)
      return { countedNewPage: false, pagesRead: this.pagesReadCount }
    }

    if (!alreadyVisited && !alreadyCounted) {
      this.countedLocationKeys.add(key)
      this.pagesReadCount += 1
      return { countedNewPage: true, pagesRead: this.pagesReadCount }
    }

    return { countedNewPage: false, pagesRead: this.pagesReadCount }
  }

  /**
   * Advances the tracker using real wall-clock timestamps.
   * Call periodically (e.g., every 1000ms) or on demand before flushing.
   */
  tick(isTtsPlaying = false): TrackerTickResult {
    const now = this.nowFn()

    if (this.state === 'idle' || this.state === 'finalized') {
      return {
        state: this.state,
        activeSeconds: this.getActiveSeconds(),
        pagesRead: this.pagesReadCount,
        showInactivityModal: false,
        confirmationRemainingSeconds: 0,
        shouldCheckpoint: false,
        shouldAutoFinalize: false,
      }
    }

    if (this.state === 'paused_hidden') {
      return {
        state: this.state,
        activeSeconds: this.getActiveSeconds(),
        pagesRead: this.pagesReadCount,
        showInactivityModal: this.pausedFromConfirmation,
        confirmationRemainingSeconds: this.getConfirmationRemainingSeconds(),
        shouldCheckpoint: false,
        shouldAutoFinalize: false,
      }
    }

    if (this.state === 'awaiting_confirmation') {
      const remainingMs = Math.max(0, this.confirmationDeadlineMs - now)
      const remainingSeconds = Math.ceil(remainingMs / 1000)
      const shouldAutoFinalize = remainingMs <= 0 && !this.autoFinalizeSignaled
      if (shouldAutoFinalize) {
        this.autoFinalizeSignaled = true
      }
      return {
        state: this.state,
        activeSeconds: this.getActiveSeconds(),
        pagesRead: this.pagesReadCount,
        showInactivityModal: true,
        confirmationRemainingSeconds: remainingSeconds,
        shouldCheckpoint: false,
        shouldAutoFinalize,
      }
    }

    // Active state: accumulate real elapsed time, clamped against silent OS sleep jumps
    const rawDeltaMs = Math.max(0, now - this.lastTickMs)
    const safeDeltaMs = Math.min(rawDeltaMs, MAX_TICK_DELTA_MS)
    this.activeElapsedMs += safeDeltaMs
    this.lastTickMs = now

    // Active TTS playback counts as active reading and prevents inactivity modal
    if (isTtsPlaying) {
      this.lastActivityMs = now
    }

    // Check 5-minute inactivity threshold
    if (!isTtsPlaying && now - this.lastActivityMs >= INACTIVITY_THRESHOLD_MS) {
      this.state = 'awaiting_confirmation'
      this.confirmationDeadlineMs = now + CONFIRMATION_COUNTDOWN_MS
      this.autoFinalizeSignaled = false
      return {
        state: this.state,
        activeSeconds: this.getActiveSeconds(),
        pagesRead: this.pagesReadCount,
        showInactivityModal: true,
        confirmationRemainingSeconds: Math.ceil(CONFIRMATION_COUNTDOWN_MS / 1000),
        shouldCheckpoint: true,
        shouldAutoFinalize: false,
      }
    }

    const shouldCheckpoint =
      now - this.lastCheckpointMs >= CHECKPOINT_INTERVAL_MS &&
      (this.getActiveSeconds() > 0 || this.pagesReadCount > 0)

    if (shouldCheckpoint) {
      this.lastCheckpointMs = now
    }

    return {
      state: this.state,
      activeSeconds: this.getActiveSeconds(),
      pagesRead: this.pagesReadCount,
      showInactivityModal: false,
      confirmationRemainingSeconds: 0,
      shouldCheckpoint,
      shouldAutoFinalize: false,
    }
  }

  /**
   * Handles browser tab switch, app minimization, screen lock, and return.
   * Never counts hidden/locked duration as reading time and never creates a duplicate session.
   */
  setVisibility(visible: boolean, isTtsPlaying = false): void {
    if (this.state === 'idle' || this.state === 'finalized') return
    const now = this.nowFn()

    if (!visible) {
      if (this.state === 'active') {
        // Capture any active seconds right up to hiding
        const delta = Math.min(Math.max(0, now - this.lastTickMs), MAX_TICK_DELTA_MS)
        this.activeElapsedMs += delta
        this.lastTickMs = now
        this.pausedFromConfirmation = false
        this.state = 'paused_hidden'
      } else if (this.state === 'awaiting_confirmation') {
        // Pause confirmation countdown while away so timer doesn't misfire in background
        this.pausedConfirmationRemainingMs = Math.max(0, this.confirmationDeadlineMs - now)
        this.pausedFromConfirmation = true
        this.state = 'paused_hidden'
      }
      return
    }

    // Returning to foreground
    if (this.state === 'paused_hidden') {
      this.lastTickMs = now
      if (this.pausedFromConfirmation) {
        this.state = 'awaiting_confirmation'
        this.confirmationDeadlineMs = now + this.pausedConfirmationRemainingMs
        this.pausedFromConfirmation = false
      } else {
        this.state = 'active'
        if (isTtsPlaying) {
          this.lastActivityMs = now
        } else {
          // Reset inactivity baseline on active return so user isn't immediately kicked out
          this.lastActivityMs = now
        }
      }
    }
  }

  /**
   * User clicked "Yes, I'm reading (XX)". Keeps the exact same session active.
   */
  confirmStillReading(): void {
    if (this.state !== 'awaiting_confirmation' && !(this.state === 'paused_hidden' && this.pausedFromConfirmation)) {
      return
    }
    const now = this.nowFn()
    this.state = 'active'
    this.lastTickMs = now
    this.lastActivityMs = now
    this.confirmationDeadlineMs = 0
    this.pausedConfirmationRemainingMs = 0
    this.pausedFromConfirmation = false
    this.autoFinalizeSignaled = false
  }

  /**
   * Returns a non-destructive snapshot for periodic checkpoints or visibility saves.
   */
  getSnapshot(): ReadingSessionSnapshot {
    const now = this.nowFn()
    const seconds = this.getActiveSeconds()
    const startDate = new Date(this.startedAtMs || now)
    return {
      sessionId: this.sessionId,
      bookId: this.bookId,
      date: formatLocalDateKey(startDate),
      startedAt: startDate.toISOString(),
      endedAt: new Date(now).toISOString(),
      seconds,
      minutes: Math.floor(seconds / 60),
      pagesRead: this.pagesReadCount,
      currentPage: this.currentPage,
      progress: this.currentProgress,
      lastCfi: this.currentCfi,
      visitedCount: this.visitedLocationKeys.size,
    }
  }

  /**
   * Idempotently finalizes the session. Guaranteed to execute once (prevents
   * race conditions between manual close and automatic inactivity close).
   */
  finalize(): ReadingSessionSnapshot | null {
    if (this.state === 'idle' || this.state === 'finalized') {
      return null
    }
    const now = this.nowFn()
    if (this.state === 'active') {
      const delta = Math.min(Math.max(0, now - this.lastTickMs), MAX_TICK_DELTA_MS)
      this.activeElapsedMs += delta
      this.lastTickMs = now
    }
    const snapshot = this.getSnapshot()
    this.state = 'finalized'
    return snapshot
  }
}

export function savePendingSessionCheckpoint(checkpoint: PendingSessionCheckpoint): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(PENDING_SESSION_STORAGE_KEY, JSON.stringify(checkpoint))
  } catch {
    /* ignore storage quota errors */
  }
}

export function loadPendingSessionCheckpoint(): PendingSessionCheckpoint | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(PENDING_SESSION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as PendingSessionCheckpoint
    if (!parsed || typeof parsed.bookId !== 'string' || !parsed.bookId) return null
    if (typeof parsed.seconds !== 'number' || parsed.seconds < 0) return null
    return parsed
  } catch {
    return null
  }
}

export function clearPendingSessionCheckpoint(): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.removeItem(PENDING_SESSION_STORAGE_KEY)
  } catch {
    /* ignore */
  }
}
