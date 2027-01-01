import type { Book, ReadingCycle } from './store'
import { hasRealBookRating } from './finish-book'

export const MAX_SUMMARY_READING_HISTORY = 3
export const MAX_PERSONAL_REVIEW_LENGTH = 5000

/**
 * Formats a 1-based reading cycle number into an editorial English label.
 */
export function formatCycleOrdinal(cycleNumber: number): string {
  const n = Math.max(1, Math.floor(cycleNumber || 1))
  switch (n) {
    case 1:
      return 'First read'
    case 2:
      return 'Second read'
    case 3:
      return 'Third read'
    case 4:
      return 'Fourth read'
    case 5:
      return 'Fifth read'
    default: {
      const mod100 = n % 100
      if (mod100 >= 11 && mod100 <= 13) return `${n}th read`
      switch (n % 10) {
        case 1:
          return `${n}st read`
        case 2:
          return `${n}nd read`
        case 3:
          return `${n}rd read`
        default:
          return `${n}th read`
      }
    }
  }
}

/**
 * Normalizes an optional personal review string: trims whitespace, caps length,
 * and returns null when empty.
 */
export function normalizePersonalReview(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  return trimmed.slice(0, MAX_PERSONAL_REVIEW_LENGTH)
}

/**
 * Builds a single synthetic historical ReadingCycle payload for an already-finished
 * book that has no ReadingCycle records yet (backfill compatibility).
 * Preserves existing dates and rating (1..5), never invents a personalReview.
 */
export function buildHistoricalBackfillCycle(
  book: Pick<Book, 'id' | 'usuario' | 'status' | 'dateStarted' | 'dateFinished' | 'rating' | 'readingCycles'>
): Omit<ReadingCycle, 'id'> | null {
  if (book.status !== 'finished') return null
  if (Array.isArray(book.readingCycles) && book.readingCycles.length > 0) {
    return null
  }
  return {
    bookId: book.id,
    usuario: book.usuario,
    cycleNumber: 1,
    startedAt: book.dateStarted ? book.dateStarted.trim().slice(0, 10) : null,
    finishedAt: book.dateFinished ? book.dateFinished.trim().slice(0, 10) : null,
    rating: hasRealBookRating(book.rating) ? (book.rating as number) : null,
    personalReview: null,
  }
}

/**
 * Returns all reading cycles for a book ordered from most recent to oldest
 * (`cycleNumber` descending). If the book is a legacy finished book with no
 * persisted ReadingCycle rows yet, includes its virtual historical Cycle #1
 * so Reading History never looks empty for previously finished books.
 */
export function getSortedReadingCycles(book: Book): ReadingCycle[] {
  const persisted = Array.isArray(book.readingCycles) ? [...book.readingCycles] : []
  if (persisted.length === 0 && book.status === 'finished') {
    const fallback = buildHistoricalBackfillCycle(book)
    if (fallback) {
      return [
        {
          id: `legacy-cycle-${book.id}-1`,
          ...fallback,
        },
      ]
    }
  }
  return persisted.sort((a, b) => {
    if (b.cycleNumber !== a.cycleNumber) return b.cycleNumber - a.cycleNumber
    return (b.createdAt || '').localeCompare(a.createdAt || '')
  })
}

/**
 * Returns the active (unfinished) reading cycle, if one exists.
 */
export function getActiveReadingCycle(cycles?: ReadingCycle[] | null): ReadingCycle | null {
  if (!Array.isArray(cycles) || cycles.length === 0) return null
  const open = cycles
    .filter((c) => !c.finishedAt)
    .sort((a, b) => b.cycleNumber - a.cycleNumber)
  return open[0] ?? null
}

/**
 * Returns the summary slice (latest 3 reads) for BookDetailModal plus
 * metadata for showing "View all reading history".
 */
export function getVisibleReadingHistorySummary(
  book: Book,
  maxVisible: number = MAX_SUMMARY_READING_HISTORY
): {
  allCycles: ReadingCycle[]
  visibleCycles: ReadingCycle[]
  totalCount: number
  hasMore: boolean
} {
  const allCycles = getSortedReadingCycles(book)
  const visibleCycles = allCycles.slice(0, Math.max(1, maxVisible))
  return {
    allCycles,
    visibleCycles,
    totalCount: allCycles.length,
    hasMore: allCycles.length > visibleCycles.length,
  }
}

/**
 * Returns all completed reading cycles for a book (including legacy fallback
 * when a finished book has not yet been backfilled).
 */
export function getCompletedReadingCycles(book: Book): ReadingCycle[] {
  const all = getSortedReadingCycles(book)
  return all.filter((c) => Boolean(c.finishedAt && c.finishedAt.trim()))
}

/**
 * Total number of completed reads for a single book.
 */
export function getBookCompletedReadCount(book: Book): number {
  const completed = getCompletedReadingCycles(book)
  if (completed.length > 0) return completed.length
  return book.status === 'finished' ? 1 : 0
}

/**
 * Computes library-wide reading history totals, strictly separating:
 * - `uniqueFinishedBooks`: number of distinct books completed at least once
 * - `totalCompletedReads`: total number of completed reading cycles across all books
 */
export function computeReadingHistoryTotals(books: Book[]): {
  uniqueFinishedBooks: number
  totalCompletedReads: number
  totalRereads: number
} {
  let uniqueFinishedBooks = 0
  let totalCompletedReads = 0

  for (const book of books) {
    const reads = getBookCompletedReadCount(book)
    if (reads > 0) {
      uniqueFinishedBooks += 1
      totalCompletedReads += reads
    }
  }

  return {
    uniqueFinishedBooks,
    totalCompletedReads,
    totalRereads: Math.max(0, totalCompletedReads - uniqueFinishedBooks),
  }
}
