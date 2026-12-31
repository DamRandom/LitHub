import { formatLocalDateKey, parseLocalDateKey } from './reading-streak'
import type { ValidBookStatus } from './validation'

const MS_PER_DAY = 86_400_000

/**
 * Computes elapsed calendar days between `startedAt` and `finishedAt` (YYYY-MM-DD).
 * Uses UTC midnight math on parsed local calendar dates to avoid DST/timezone drift.
 * Returns null if either date is missing, invalid, or finishedAt < startedAt.
 */
export function computeReadingDurationDays(
  startedAt?: string | null,
  finishedAt?: string | null
): number | null {
  if (!startedAt || !finishedAt) return null
  const startKey = startedAt.trim().slice(0, 10)
  const endKey = finishedAt.trim().slice(0, 10)
  const startDate = parseLocalDateKey(startKey)
  const endDate = parseLocalDateKey(endKey)
  if (!startDate || !endDate) return null

  const startUtc = Date.UTC(startDate.getFullYear(), startDate.getMonth(), startDate.getDate())
  const endUtc = Date.UTC(endDate.getFullYear(), endDate.getMonth(), endDate.getDate())
  const diffDays = Math.round((endUtc - startUtc) / MS_PER_DAY)
  return diffDays >= 0 ? diffDays : null
}

/**
 * Formats an elapsed calendar-day duration for editorial display.
 * Distinct from stopwatch-measured reading time (minutes/hours).
 */
export function formatReadingDurationDays(days: number | null): string | null {
  if (days === null || days < 0) return null
  if (days === 0) return 'Same day'
  return days === 1 ? '1 day' : `${days} days`
}

export interface BookLifecycleInput {
  previousStatus: ValidBookStatus
  nextStatus: ValidBookStatus
  previousDateStarted?: string | null
  previousDateFinished?: string | null
  explicitDateStarted?: string | null | undefined // undefined = not provided in payload
  explicitDateFinished?: string | null | undefined // undefined = not provided in payload
  explicitProgress?: number | undefined
  todayKey?: string
}

export interface BookLifecycleResolution {
  status: ValidBookStatus
  dateStarted: string | null
  dateFinished: string | null
  progressOverride?: number
  resetLastCfi?: boolean
  archiveCompletedCycle?: {
    startedAt: string | null
    finishedAt: string | null
  }
}

/**
 * Central state machine for book reading dates and re-read cycles:
 * - First transition to `reading`: sets `dateStarted = today` (never on library creation in `unread`).
 * - `reading` -> `paused` / `abandoned`: preserves `dateStarted`.
 * - `paused` / `abandoned` -> `reading`: preserves original `dateStarted` (falls back to today if null).
 * - `finished` -> `reading` (re-read): archives previous completed cycle (`startedAt`, `finishedAt`),
 *   starts a clean new cycle (`dateStarted = explicit || today`, `dateFinished = null`, `progress = 0`).
 * - `finished` -> non-finished (`unread` / `paused` / `abandoned`): clears `dateFinished = null`
 *   so the book no longer appears as finished.
 * - Any -> `finished`: sets `dateFinished = explicit || today` and `progress = 100` (if not explicit).
 */
export function resolveBookStatusTransition(
  input: BookLifecycleInput
): BookLifecycleResolution {
  const today = input.todayKey || formatLocalDateKey(new Date())
  const prevStarted = input.previousDateStarted ? input.previousDateStarted.trim().slice(0, 10) : null
  const prevFinished = input.previousDateFinished ? input.previousDateFinished.trim().slice(0, 10) : null

  const statusChanged = input.previousStatus !== input.nextStatus

  let dateStarted: string | null =
    input.explicitDateStarted !== undefined ? input.explicitDateStarted : prevStarted
  let dateFinished: string | null =
    input.explicitDateFinished !== undefined ? input.explicitDateFinished : prevFinished
  let progressOverride: number | undefined
  let resetLastCfi = false
  let archiveCompletedCycle: { startedAt: string | null; finishedAt: string | null } | undefined

  if (input.nextStatus === 'reading') {
    if (input.previousStatus === 'finished') {
      // Starting a re-read: archive the previous finished cycle and begin a clean new cycle
      if (prevFinished) {
        archiveCompletedCycle = {
          startedAt: prevStarted,
          finishedAt: prevFinished,
        }
      }
      dateStarted =
        input.explicitDateStarted !== undefined ? input.explicitDateStarted : today
      dateFinished = null
      if (input.explicitProgress === undefined) {
        progressOverride = 0
      }
      resetLastCfi = true
    } else if (input.previousStatus === 'paused' || input.previousStatus === 'abandoned') {
      // Resuming after pause/abandon: preserve original start date
      if (input.explicitDateStarted === undefined) {
        dateStarted = prevStarted || today
      }
      dateFinished = null
    } else {
      // First time moving from unread -> reading (or staying in reading)
      if (input.explicitDateStarted === undefined && !prevStarted) {
        dateStarted = today
      }
      if (statusChanged && input.explicitDateFinished === undefined) {
        dateFinished = null
      }
    }
  } else if (input.nextStatus === 'finished') {
    if (input.explicitDateFinished === undefined) {
      dateFinished = prevFinished || today
    }
    if (input.explicitProgress === undefined && statusChanged) {
      progressOverride = 100
    }
  } else if (input.nextStatus === 'paused' || input.nextStatus === 'abandoned') {
    // Preserve started date; clear finished date if transitioning out of finished
    if (input.previousStatus === 'finished' && input.explicitDateFinished === undefined) {
      dateFinished = null
    }
  } else if (input.nextStatus === 'unread') {
    // Moving back to Want to Read clears finished date so it no longer counts as finished
    if (input.previousStatus === 'finished' && input.explicitDateFinished === undefined) {
      dateFinished = null
    }
  }

  return {
    status: input.nextStatus,
    dateStarted,
    dateFinished,
    progressOverride,
    resetLastCfi,
    archiveCompletedCycle,
  }
}
