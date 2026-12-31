import type { Book } from './store'
import { formatLocalDateKey } from './reading-streak'
import { resolveBookStatusTransition } from './reading-lifecycle'

export const MAX_VISIBLE_OTHER_BOOKS = 3

export const BOOK_STATUS_LABELS: Record<Book['status'], string> = {
  unread: 'To Be Read',
  reading: 'Reading',
  finished: 'Finished',
  paused: 'Paused',
  abandoned: 'Gave Up',
}

export const EDITABLE_BOOK_STATUS_OPTIONS: { value: Book['status']; label: string }[] = [
  { value: 'unread', label: BOOK_STATUS_LABELS.unread },
  { value: 'reading', label: BOOK_STATUS_LABELS.reading },
  { value: 'finished', label: BOOK_STATUS_LABELS.finished },
  { value: 'paused', label: BOOK_STATUS_LABELS.paused },
  { value: 'abandoned', label: BOOK_STATUS_LABELS.abandoned },
]

export function getBookStatusLabel(status: Book['status'] | string | undefined): string {
  if (status && status in BOOK_STATUS_LABELS) {
    return BOOK_STATUS_LABELS[status as Book['status']]
  }
  return BOOK_STATUS_LABELS.unread
}

export function classifyLibraryBooks(books: Book[]) {
  return {
    wantToRead: books.filter((b) => b.status === 'unread'),
    currentlyReading: getReadingBooksSorted(books),
    finished: books.filter((b) => b.status === 'finished'),
    paused: books.filter((b) => b.status === 'paused'),
    gaveUp: books.filter((b) => b.status === 'abandoned'),
    abandoned: books.filter((b) => b.status === 'abandoned'),
  }
}

/**
 * Builds diff-only updates for a reading status change while preserving
 * all other book metadata, notes, quotes, and sessions.
 */
export function buildStatusTransitionUpdates(
  book: Book,
  nextStatus: Book['status'],
  now: Date = new Date()
): Partial<Book> {
  if (nextStatus === book.status) {
    return {}
  }

  const todayKey = formatLocalDateKey(now)
  const resolved = resolveBookStatusTransition({
    previousStatus: book.status,
    nextStatus,
    previousDateStarted: book.dateStarted,
    previousDateFinished: book.dateFinished,
    todayKey,
  })

  const currentStarted = book.dateStarted ? book.dateStarted.trim().slice(0, 10) : null
  const currentFinished = book.dateFinished ? book.dateFinished.trim().slice(0, 10) : null

  const updates: Partial<Book> = {
    status: resolved.status,
  }

  if (resolved.dateStarted !== currentStarted) {
    updates.dateStarted = resolved.dateStarted
  }
  if (resolved.dateFinished !== currentFinished) {
    updates.dateFinished = resolved.dateFinished
  }
  if (resolved.progressOverride !== undefined) {
    updates.progress = resolved.progressOverride
  }
  if (resolved.resetLastCfi) {
    updates.lastCfi = null
  }
  if (nextStatus === 'reading' && !book.lastOpenedAt) {
    updates.lastOpenedAt = now.toISOString()
  }

  return updates
}

function getReadingRecencyTimestamp(book: Book): number {
  const candidates = [book.lastOpenedAt, book.updatedAt, book.dateStarted]
  for (const raw of candidates) {
    if (!raw) continue
    const ts = new Date(raw).getTime()
    if (!Number.isNaN(ts) && ts > 0) return ts
  }
  return 0
}

/**
 * Returns all books strictly in "reading" status, deduplicated by id and
 * deterministically ordered by most recently opened/updated first.
 */
export function getReadingBooksSorted(books: Book[]): Book[] {
  const seen = new Set<string>()
  const reading: Book[] = []

  for (const book of books) {
    if (book.status !== 'reading') continue
    if (seen.has(book.id)) continue
    seen.add(book.id)
    reading.push(book)
  }

  return reading.sort((a, b) => {
    const diff = getReadingRecencyTimestamp(b) - getReadingRecencyTimestamp(a)
    if (diff !== 0) return diff
    const titleCmp = (a.title || '').localeCompare(b.title || '')
    if (titleCmp !== 0) return titleCmp
    return a.id.localeCompare(b.id)
  })
}

export interface OtherBooksInProgressResult {
  allOtherBooks: Book[]
  visibleBooks: Book[]
  hasMore: boolean
  totalReadingCount: number
}

/**
 * Computes the Dashboard "Other Books in Progress" slice:
 * - Excludes the featured hero book
 * - Strictly includes only "reading" books
 * - Caps visible items at MAX_VISIBLE_OTHER_BOOKS (3)
 * - Exposes hasMore = true only when > 3 other books exist
 */
export function getOtherBooksInProgress(
  books: Book[],
  featuredBookId?: string | null
): OtherBooksInProgressResult {
  const sortedReading = getReadingBooksSorted(books)
  const allOtherBooks = featuredBookId
    ? sortedReading.filter((b) => b.id !== featuredBookId)
    : sortedReading.slice(1)

  const visibleBooks = allOtherBooks.slice(0, MAX_VISIBLE_OTHER_BOOKS)

  return {
    allOtherBooks,
    visibleBooks,
    hasMore: allOtherBooks.length > MAX_VISIBLE_OTHER_BOOKS,
    totalReadingCount: sortedReading.length,
  }
}
