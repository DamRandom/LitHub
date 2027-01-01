import type { Book, ReadingGoal, ReadingSession } from './store'
import { computeReadingHistoryTotals } from './reading-history'
import {
  formatLocalDateKey,
  getSessionLocalDateKey,
  parseLocalDateKey,
  shiftLocalDateKey,
} from './reading-streak'

export const MONTH_SHORT_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]

export const MONTH_FULL_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

export const WEEKDAY_ABBR = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export type CalendarActivityFilter = 'all' | 'reading' | 'finished'
export type AnnualFormatFilter = 'all' | 'physical' | 'epub' | 'pdf'

export function getMonthKey(year: number, monthIndex: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`
}

export function getSessionSeconds(session: ReadingSession): number {
  if (typeof session.seconds === 'number' && session.seconds >= 0) {
    return session.seconds
  }
  return Math.max(0, (session.minutes || 0) * 60)
}

export function formatReadingDuration(totalSeconds: number): string {
  const safeSecs = Math.max(0, Math.round(totalSeconds))
  if (safeSecs === 0) return '0m'
  if (safeSecs < 60) return `${safeSecs}s`
  const totalMinutes = Math.floor(safeSecs / 60)
  const hours = Math.floor(totalMinutes / 60)
  const mins = totalMinutes % 60
  if (hours > 0) {
    return `${hours}h ${mins}m`
  }
  return `${mins}m`
}

function normalizeCalendarKey(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null
  const trimmed = raw.trim()
  const prefix = trimmed.slice(0, 10)
  if (/^\d{4}-\d{2}-\d{2}$/.test(prefix) && parseLocalDateKey(prefix)) {
    return prefix
  }
  const parsed = new Date(trimmed)
  if (!Number.isNaN(parsed.getTime())) {
    return formatLocalDateKey(parsed)
  }
  return null
}

/**
 * Extracts a reliable local YYYY-MM-DD start date from Book.dateStarted.
 * Never infers start date from createdAt.
 */
export function getBookStartedLocalDateKey(book: Book): string | null {
  return normalizeCalendarKey(book.dateStarted)
}

/**
 * Extracts a reliable local YYYY-MM-DD finish date ONLY when the book is
 * genuinely marked as "finished" and has an explicit dateFinished value.
 * Never infers completion from progress === 100 or createdAt.
 */
export function getBookFinishedLocalDateKey(book: Book): string | null {
  if (book.status !== 'finished') return null
  return normalizeCalendarKey(book.dateFinished)
}

/**
 * Returns all local YYYY-MM-DD finish dates for a book, including archived
 * re-read cycles (`book.readingCycles`) so re-reads never erase past statistics.
 */
export function getBookAllFinishedDateKeys(book: Book): string[] {
  const keys = new Set<string>()
  const current = getBookFinishedLocalDateKey(book)
  if (current) keys.add(current)
  if (Array.isArray(book.readingCycles)) {
    for (const cycle of book.readingCycles) {
      const k = normalizeCalendarKey(cycle.finishedAt)
      if (k) keys.add(k)
    }
  }
  return Array.from(keys)
}

/**
 * Returns all local YYYY-MM-DD start dates for a book, including archived
 * re-read cycles (`book.readingCycles`).
 */
export function getBookAllStartedDateKeys(book: Book): string[] {
  const keys = new Set<string>()
  const current = getBookStartedLocalDateKey(book)
  if (current) keys.add(current)
  if (Array.isArray(book.readingCycles)) {
    for (const cycle of book.readingCycles) {
      const k = normalizeCalendarKey(cycle.startedAt)
      if (k) keys.add(k)
    }
  }
  return Array.from(keys)
}

/**
 * Deduplicates sessions by id to prevent double counting.
 */
export function deduplicateSessions(sessions: ReadingSession[]): ReadingSession[] {
  const seen = new Set<string>()
  const unique: ReadingSession[] = []
  for (const s of sessions) {
    if (!s.id || seen.has(s.id)) continue
    seen.add(s.id)
    unique.push(s)
  }
  return unique
}

export interface DailySessionSlice {
  session: ReadingSession
  dateKey: string
  seconds: number
  pagesRead: number
}

/**
 * Splits a reading session across local calendar days when it crosses midnight
 * (startedAt on day D and endedAt on day D+1...), preserving exact totals for
 * both active seconds and pagesRead without rounding loss or double counting.
 */
export function splitSessionByLocalDay(session: ReadingSession): DailySessionSlice[] {
  const totalSeconds = getSessionSeconds(session)
  const totalPages = Math.max(0, session.pagesRead || 0)

  const startMs = session.startedAt ? new Date(session.startedAt).getTime() : NaN
  const endMs = session.endedAt ? new Date(session.endedAt).getTime() : NaN

  if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) {
    const startKey = formatLocalDateKey(new Date(startMs))
    const endKey = formatLocalDateKey(new Date(endMs))

    if (startKey !== endKey) {
      const buckets: { dateKey: string; overlapMs: number }[] = []
      let cursorKey = startKey
      let guard = 0

      while (cursorKey <= endKey && guard < 7) {
        guard += 1
        const dayDate = parseLocalDateKey(cursorKey)
        if (!dayDate) break
        const dayStartMs = new Date(
          dayDate.getFullYear(),
          dayDate.getMonth(),
          dayDate.getDate(),
          0, 0, 0, 0
        ).getTime()
        const nextDate = parseLocalDateKey(shiftLocalDateKey(cursorKey, 1))
        if (!nextDate) break
        const dayEndMs = new Date(
          nextDate.getFullYear(),
          nextDate.getMonth(),
          nextDate.getDate(),
          0, 0, 0, 0
        ).getTime()

        const overlap = Math.max(0, Math.min(endMs, dayEndMs) - Math.max(startMs, dayStartMs))
        if (overlap > 0) {
          buckets.push({ dateKey: cursorKey, overlapMs: overlap })
        }
        if (cursorKey === endKey) break
        cursorKey = shiftLocalDateKey(cursorKey, 1)
      }

      const totalOverlapMs = buckets.reduce((acc, b) => acc + b.overlapMs, 0)
      if (buckets.length > 1 && totalOverlapMs > 0) {
        const distribute = (total: number): number[] => {
          if (total <= 0) return buckets.map(() => 0)
          const raw = buckets.map((b) => (total * b.overlapMs) / totalOverlapMs)
          const floored = raw.map((v) => Math.floor(v))
          const remainder = total - floored.reduce((a, b) => a + b, 0)
          const order = raw
            .map((v, idx) => ({ idx, frac: v - floored[idx] }))
            .sort((a, b) => b.frac - a.frac)
          for (let i = 0; i < remainder; i++) {
            floored[order[i % order.length].idx] += 1
          }
          return floored
        }

        const secParts = distribute(totalSeconds)
        const pageParts = distribute(totalPages)

        return buckets
          .map((b, idx) => ({
            session,
            dateKey: b.dateKey,
            seconds: secParts[idx],
            pagesRead: pageParts[idx],
          }))
          .filter((sl) => sl.seconds > 0 || sl.pagesRead > 0)
      }
    }
  }

  const fallbackKey = getSessionLocalDateKey(session)
  if (!fallbackKey) return []
  return [
    {
      session,
      dateKey: fallbackKey,
      seconds: totalSeconds,
      pagesRead: totalPages,
    },
  ]
}

export function expandSessionsByLocalDay(sessions: ReadingSession[]): DailySessionSlice[] {
  const unique = deduplicateSessions(sessions)
  const slices: DailySessionSlice[] = []
  for (const s of unique) {
    slices.push(...splitSessionByLocalDay(s))
  }
  return slices
}

/**
 * Returns selectable years (descending) from historical data up to the current year.
 * Never includes future years.
 */
export function getAvailableYears(
  books: Book[],
  sessions: ReadingSession[],
  now: Date = new Date()
): number[] {
  const currentYear = now.getFullYear()
  const ySet = new Set<number>([currentYear])

  for (const sl of expandSessionsByLocalDay(sessions)) {
    const y = Number(sl.dateKey.slice(0, 4))
    if (y >= 1970 && y <= currentYear) ySet.add(y)
  }

  for (const b of books) {
    const finKey = getBookFinishedLocalDateKey(b)
    if (finKey) {
      const y = Number(finKey.slice(0, 4))
      if (y >= 1970 && y <= currentYear) ySet.add(y)
    }
  }

  return Array.from(ySet).sort((a, b) => b - a)
}

export interface DailyStatsResult {
  dateKey: string
  pagesRead: number
  totalSeconds: number
  totalMinutes: number
  sessions: ReadingSession[]
  booksInvolved: Book[]
  finishedBooks: Book[]
  goalProgress: {
    targetPages: number
    completedPages: number
    remainingPages: number
    percent: number
  } | null
}

export function computeDailyStats(
  books: Book[],
  sessions: ReadingSession[],
  dateKey: string,
  dailyGoal?: ReadingGoal | null
): DailyStatsResult {
  const allSlices = expandSessionsByLocalDay(sessions)
  const booksById = new Map<string, Book>()
  for (const b of books) booksById.set(b.id, b)

  const daySlices = allSlices.filter((sl) => sl.dateKey === dateKey)
  const pagesRead = daySlices.reduce((sum, sl) => sum + sl.pagesRead, 0)
  const totalSeconds = daySlices.reduce((sum, sl) => sum + sl.seconds, 0)
  const totalMinutes = Math.floor(totalSeconds / 60)

  const daySessions: ReadingSession[] = daySlices.map((sl) => ({
    ...sl.session,
    date: sl.dateKey,
    seconds: sl.seconds,
    minutes: Math.floor(sl.seconds / 60),
    pagesRead: sl.pagesRead,
  }))

  const involvedIds = new Set<string>()
  const booksInvolved: Book[] = []
  for (const sl of daySlices) {
    if (!involvedIds.has(sl.session.bookId)) {
      involvedIds.add(sl.session.bookId)
      const b = booksById.get(sl.session.bookId)
      if (b) booksInvolved.push(b)
    }
  }

  const finishedBooks = books.filter((b) => getBookAllFinishedDateKeys(b).includes(dateKey))

  let goalProgress: DailyStatsResult['goalProgress'] = null
  if (dailyGoal && typeof dailyGoal.targetPages === 'number' && dailyGoal.targetPages > 0) {
    const target = dailyGoal.targetPages
    goalProgress = {
      targetPages: target,
      completedPages: pagesRead,
      remainingPages: Math.max(0, target - pagesRead),
      percent: Math.min(100, Math.round((pagesRead / target) * 100)),
    }
  }

  return {
    dateKey,
    pagesRead,
    totalSeconds,
    totalMinutes,
    sessions: daySessions,
    booksInvolved,
    finishedBooks,
    goalProgress,
  }
}

export interface CalendarDayCell {
  dateKey: string
  dayNumber: number
  isCurrentMonth: boolean
  isToday: boolean
  isFuture: boolean
  hasReadingActivity: boolean
  hasStartedBooks: boolean
  hasFinishedBooks: boolean
  isVisibleUnderFilter: boolean
  pagesRead: number
  totalSeconds: number
  totalMinutes: number
  sessions: ReadingSession[]
  booksInvolved: Book[]
  startedBooks: Book[]
  finishedBooks: Book[]
  displayBooks: Book[]
}

export function computeMonthCalendar(
  books: Book[],
  sessions: ReadingSession[],
  year: number,
  monthIndex: number,
  filter: CalendarActivityFilter = 'all',
  now: Date = new Date()
): CalendarDayCell[] {
  const allSlices = expandSessionsByLocalDay(sessions)
  const todayKey = formatLocalDateKey(now)
  const monthKey = getMonthKey(year, monthIndex)

  const booksById = new Map<string, Book>()
  for (const b of books) booksById.set(b.id, b)

  const slicesByDay = new Map<string, DailySessionSlice[]>()
  for (const sl of allSlices) {
    if (sl.seconds <= 0 && sl.pagesRead <= 0) continue
    if (!sl.dateKey.startsWith(monthKey)) continue
    const list = slicesByDay.get(sl.dateKey) || []
    list.push(sl)
    slicesByDay.set(sl.dateKey, list)
  }

  const finishedByDay = new Map<string, Book[]>()
  const startedByDay = new Map<string, Book[]>()
  for (const b of books) {
    for (const finKey of getBookAllFinishedDateKeys(b)) {
      if (!finKey.startsWith(monthKey)) continue
      const list = finishedByDay.get(finKey) || []
      if (!list.some((x) => x.id === b.id)) list.push(b)
      finishedByDay.set(finKey, list)
    }
    for (const startKey of getBookAllStartedDateKeys(b)) {
      if (!startKey.startsWith(monthKey)) continue
      const list = startedByDay.get(startKey) || []
      if (!list.some((x) => x.id === b.id)) list.push(b)
      startedByDay.set(startKey, list)
    }
  }

  const firstOfMonth = new Date(year, monthIndex, 1)
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()
  // Monday = 0 ... Sunday = 6
  const startOffset = (firstOfMonth.getDay() + 6) % 7
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7
  const gridStartKey = shiftLocalDateKey(formatLocalDateKey(firstOfMonth), -startOffset)

  const cells: CalendarDayCell[] = []

  for (let i = 0; i < totalCells; i++) {
    const dateKey = shiftLocalDateKey(gridStartKey, i)
    const parsed = parseLocalDateKey(dateKey)!
    const isCurrentMonth = parsed.getFullYear() === year && parsed.getMonth() === monthIndex
    const daySlices = isCurrentMonth ? slicesByDay.get(dateKey) || [] : []
    const dayStarted = isCurrentMonth ? startedByDay.get(dateKey) || [] : []
    const dayFinished = isCurrentMonth ? finishedByDay.get(dateKey) || [] : []

    const pagesRead = daySlices.reduce((sum, sl) => sum + sl.pagesRead, 0)
    const totalSeconds = daySlices.reduce((sum, sl) => sum + sl.seconds, 0)
    const daySessions: ReadingSession[] = daySlices.map((sl) => ({
      ...sl.session,
      date: sl.dateKey,
      seconds: sl.seconds,
      minutes: Math.floor(sl.seconds / 60),
      pagesRead: sl.pagesRead,
    }))

    const involvedMap = new Map<string, Book>()
    for (const sl of daySlices) {
      const b = booksById.get(sl.session.bookId)
      if (b && !involvedMap.has(b.id)) involvedMap.set(b.id, b)
    }
    const booksInvolved = Array.from(involvedMap.values())

    const hasReadingActivity = daySlices.length > 0
    const hasStartedBooks = dayStarted.length > 0
    const hasFinishedBooks = dayFinished.length > 0

    let displayBooks: Book[] = []
    let isVisibleUnderFilter = false

    if (filter === 'reading') {
      displayBooks = []
      isVisibleUnderFilter = hasReadingActivity || hasStartedBooks
    } else if (filter === 'finished') {
      displayBooks = dayFinished
      isVisibleUnderFilter = hasFinishedBooks
    } else {
      // Only show cover thumbnails on days with genuine book completions;
      // reading/started days show discreet indicators without fabricating finish covers.
      displayBooks = dayFinished
      isVisibleUnderFilter = hasReadingActivity || hasStartedBooks || hasFinishedBooks
    }

    cells.push({
      dateKey,
      dayNumber: parsed.getDate(),
      isCurrentMonth,
      isToday: dateKey === todayKey,
      isFuture: dateKey > todayKey,
      hasReadingActivity,
      hasStartedBooks,
      hasFinishedBooks,
      isVisibleUnderFilter,
      pagesRead,
      totalSeconds,
      totalMinutes: Math.floor(totalSeconds / 60),
      sessions: daySessions,
      booksInvolved,
      startedBooks: dayStarted,
      finishedBooks: dayFinished,
      displayBooks,
    })
  }

  return cells
}

export interface MonthlyDailyPoint {
  day: number
  dateKey: string
  label: string
  pages: number
  minutes: number
}

export interface MonthlyStatsResult {
  year: number
  monthIndex: number
  monthKey: string
  monthName: string
  daysInMonth: number
  dailySeries: MonthlyDailyPoint[]
  totalPages: number
  totalSeconds: number
  totalMinutes: number
  finishedBooks: Book[]
  readingDays: number
  dailyAveragePages: number
  dailyAverageMinutes: number
  pagesGoalProgress: { target: number; current: number; percent: number } | null
  booksGoalProgress: { target: number; current: number; percent: number } | null
}

export function computeMonthlyStats(
  books: Book[],
  sessions: ReadingSession[],
  year: number,
  monthIndex: number,
  monthlyGoal?: ReadingGoal | null,
  now: Date = new Date()
): MonthlyStatsResult {
  const allSlices = expandSessionsByLocalDay(sessions)
  const monthKey = getMonthKey(year, monthIndex)
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()

  const pagesByDay = new Map<number, number>()
  const secondsByDay = new Map<number, number>()
  const activeDaySet = new Set<number>()

  for (const sl of allSlices) {
    if (!sl.dateKey.startsWith(monthKey)) continue
    const day = Number(sl.dateKey.slice(8, 10))
    pagesByDay.set(day, (pagesByDay.get(day) || 0) + sl.pagesRead)
    secondsByDay.set(day, (secondsByDay.get(day) || 0) + sl.seconds)
    if (sl.seconds > 0 || sl.pagesRead > 0) {
      activeDaySet.add(day)
    }
  }

  const dailySeries: MonthlyDailyPoint[] = []
  let totalPages = 0
  let totalSeconds = 0

  for (let day = 1; day <= daysInMonth; day++) {
    const pgs = pagesByDay.get(day) || 0
    const secs = secondsByDay.get(day) || 0
    totalPages += pgs
    totalSeconds += secs
    dailySeries.push({
      day,
      dateKey: `${monthKey}-${String(day).padStart(2, '0')}`,
      label: String(day),
      pages: pgs,
      minutes: Math.floor(secs / 60),
    })
  }

  const finishedBooks = books.filter((b) =>
    getBookAllFinishedDateKeys(b).some((finKey) => finKey.startsWith(monthKey))
  )

  const totalMinutes = Math.floor(totalSeconds / 60)
  const isCurrentMonth = now.getFullYear() === year && now.getMonth() === monthIndex
  const elapsedDays = isCurrentMonth ? Math.max(1, now.getDate()) : daysInMonth

  const pagesGoalProgress =
    monthlyGoal && typeof monthlyGoal.targetPages === 'number' && monthlyGoal.targetPages > 0
      ? {
          target: monthlyGoal.targetPages,
          current: totalPages,
          percent: Math.min(100, Math.round((totalPages / monthlyGoal.targetPages) * 100)),
        }
      : null

  const booksGoalProgress =
    monthlyGoal && typeof monthlyGoal.targetBooks === 'number' && monthlyGoal.targetBooks > 0
      ? {
          target: monthlyGoal.targetBooks,
          current: finishedBooks.length,
          percent: Math.min(100, Math.round((finishedBooks.length / monthlyGoal.targetBooks) * 100)),
        }
      : null

  return {
    year,
    monthIndex,
    monthKey,
    monthName: MONTH_FULL_NAMES[monthIndex],
    daysInMonth,
    dailySeries,
    totalPages,
    totalSeconds,
    totalMinutes,
    finishedBooks,
    readingDays: activeDaySet.size,
    dailyAveragePages: Math.round((totalPages / elapsedDays) * 10) / 10,
    dailyAverageMinutes: Math.round((totalMinutes / elapsedDays) * 10) / 10,
    pagesGoalProgress,
    booksGoalProgress,
  }
}

export interface AnnualMonthPoint {
  monthIndex: number
  name: string
  books: number
  pages: number
  minutes: number
}

export interface YearDelta {
  previous: number
  current: number
  diff: number
  percentChange: number | null
}

export interface AnnualStatsResult {
  year: number
  monthlySeries: AnnualMonthPoint[]
  totalBooksFinished: number
  uniqueBooksFinished: number
  totalCompletedReads: number
  totalRereads: number
  totalPages: number
  totalSeconds: number
  totalMinutes: number
  activeMonths: number
  avgBooksPerMonth: number
  avgMinutesPerMonth: number
  mostActiveMonth: { name: string; minutes: number; pages: number; books: number } | null
  bestStreakInYear: number
  finishedBooks: Book[]
  comparison: {
    previousYear: number
    books: YearDelta
    pages: YearDelta
    minutes: YearDelta
  } | null
}

function computeBestStreakForDates(dateKeys: Set<string>): number {
  const sorted = Array.from(dateKeys).sort()
  let best = 0
  let run = 0
  for (let i = 0; i < sorted.length; i++) {
    if (i === 0) {
      run = 1
    } else {
      const prev = parseLocalDateKey(sorted[i - 1])
      const curr = parseLocalDateKey(sorted[i])
      if (prev && curr) {
        const diff = Math.round(
          (Date.UTC(curr.getFullYear(), curr.getMonth(), curr.getDate()) -
            Date.UTC(prev.getFullYear(), prev.getMonth(), prev.getDate())) /
            (24 * 60 * 60 * 1000)
        )
        run = diff === 1 ? run + 1 : 1
      } else {
        run = 1
      }
    }
    if (run > best) best = run
  }
  return best
}

function buildDelta(previous: number, current: number): YearDelta {
  const diff = current - previous
  const percentChange = previous > 0 ? Math.round((diff / previous) * 100) : null
  return { previous, current, diff, percentChange }
}

export function computeAnnualStats(
  books: Book[],
  sessions: ReadingSession[],
  year: number,
  formatFilter: AnnualFormatFilter = 'all',
  now: Date = new Date()
): AnnualStatsResult {
  const filteredBooks =
    formatFilter === 'all' ? books : books.filter((b) => b.format === formatFilter)
  const allowedBookIds = new Set(filteredBooks.map((b) => b.id))
  const allSlices = expandSessionsByLocalDay(sessions).filter((sl) =>
    formatFilter === 'all' ? true : allowedBookIds.has(sl.session.bookId)
  )

  const yearPrefix = `${year}-`
  const prevYear = year - 1
  const prevPrefix = `${prevYear}-`

  const monthPages = new Array<number>(12).fill(0)
  const monthSeconds = new Array<number>(12).fill(0)
  const monthBooks = new Array<number>(12).fill(0)
  const activeDatesInYear = new Set<string>()

  let prevPages = 0
  let prevSeconds = 0
  let prevHasData = false

  for (const sl of allSlices) {
    if (sl.dateKey.startsWith(yearPrefix)) {
      const m = Number(sl.dateKey.slice(5, 7)) - 1
      if (m >= 0 && m < 12) {
        monthPages[m] += sl.pagesRead
        monthSeconds[m] += sl.seconds
      }
      if (sl.seconds > 0 || sl.pagesRead > 0) activeDatesInYear.add(sl.dateKey)
    } else if (sl.dateKey.startsWith(prevPrefix)) {
      prevPages += sl.pagesRead
      prevSeconds += sl.seconds
      prevHasData = true
    }
  }

  const finishedBooks: Book[] = []
  let totalCompletedReads = 0
  let prevBooksFinished = 0

  for (const b of filteredBooks) {
    // Count every completed ReadingCycle individually (supporting multiple reads in the same year)
    // while counting the book only once in uniqueBooksFinished (`finishedBooks`).
    const persistedCompletedDates = Array.isArray(b.readingCycles)
      ? b.readingCycles
          .map((c) => normalizeCalendarKey(c.finishedAt))
          .filter((k): k is string => k !== null)
      : []

    const finishEvents: string[] = [...persistedCompletedDates]
    const currentFinishedKey = getBookFinishedLocalDateKey(b)
    if (currentFinishedKey && !persistedCompletedDates.includes(currentFinishedKey)) {
      finishEvents.push(currentFinishedKey)
    }

    let addedToCurrentYear = false
    let addedToPrevYear = false
    for (const finKey of finishEvents) {
      if (finKey.startsWith(yearPrefix)) {
        totalCompletedReads += 1
        if (!addedToCurrentYear) {
          finishedBooks.push(b)
          addedToCurrentYear = true
        }
        const m = Number(finKey.slice(5, 7)) - 1
        if (m >= 0 && m < 12) monthBooks[m] += 1
      } else if (finKey.startsWith(prevPrefix)) {
        if (!addedToPrevYear) {
          prevBooksFinished += 1
          addedToPrevYear = true
        }
        prevHasData = true
      }
    }
  }

  // Sort finished books newest first
  finishedBooks.sort((a, b) => {
    const kA = getBookFinishedLocalDateKey(a) || ''
    const kB = getBookFinishedLocalDateKey(b) || ''
    return kB.localeCompare(kA)
  })

  const monthlySeries: AnnualMonthPoint[] = MONTH_SHORT_NAMES.map((name, idx) => ({
    monthIndex: idx,
    name,
    books: monthBooks[idx],
    pages: monthPages[idx],
    minutes: Math.floor(monthSeconds[idx] / 60),
  }))

  const totalPages = monthPages.reduce((a, b) => a + b, 0)
  const totalSeconds = monthSeconds.reduce((a, b) => a + b, 0)
  const totalMinutes = Math.floor(totalSeconds / 60)
  const activeMonths = monthlySeries.filter((m) => m.minutes > 0 || m.pages > 0 || m.books > 0).length
  const elapsedMonths = year === now.getFullYear() ? Math.max(1, now.getMonth() + 1) : 12

  let mostActiveMonth: AnnualStatsResult['mostActiveMonth'] = null
  for (const m of monthlySeries) {
    const score = m.minutes * 10 + m.pages + m.books * 100
    const bestScore = mostActiveMonth
      ? mostActiveMonth.minutes * 10 + mostActiveMonth.pages + mostActiveMonth.books * 100
      : 0
    if (score > bestScore) {
      mostActiveMonth = {
        name: MONTH_FULL_NAMES[m.monthIndex],
        minutes: m.minutes,
        pages: m.pages,
        books: m.books,
      }
    }
  }

  const comparison = prevHasData
    ? {
        previousYear: prevYear,
        books: buildDelta(prevBooksFinished, finishedBooks.length),
        pages: buildDelta(prevPages, totalPages),
        minutes: buildDelta(Math.floor(prevSeconds / 60), totalMinutes),
      }
    : null

  return {
    year,
    monthlySeries,
    totalBooksFinished: finishedBooks.length,
    uniqueBooksFinished: finishedBooks.length,
    totalCompletedReads,
    totalRereads: Math.max(0, totalCompletedReads - finishedBooks.length),
    totalPages,
    totalSeconds,
    totalMinutes,
    activeMonths,
    avgBooksPerMonth: Math.round((finishedBooks.length / elapsedMonths) * 10) / 10,
    avgMinutesPerMonth: Math.round(totalMinutes / elapsedMonths),
    mostActiveMonth,
    bestStreakInYear: computeBestStreakForDates(activeDatesInYear),
    finishedBooks,
    comparison,
  }
}

export interface AllTimeStatsResult {
  totalPages: number
  totalSeconds: number
  totalMinutes: number
  totalSessions: number
  totalBooksFinished: number
  uniqueBooksFinished: number
  totalCompletedReads: number
  totalRereads: number
  totalReadingDays: number
}

export function computeAllTimeStats(
  books: Book[],
  sessions: ReadingSession[]
): AllTimeStatsResult {
  const unique = deduplicateSessions(sessions)
  const slices = expandSessionsByLocalDay(unique)
  const totalPages = slices.reduce((sum, sl) => sum + sl.pagesRead, 0)
  const totalSeconds = slices.reduce((sum, sl) => sum + sl.seconds, 0)
  const readingDays = new Set<string>()
  for (const sl of slices) {
    if (sl.seconds > 0 || sl.pagesRead > 0) readingDays.add(sl.dateKey)
  }
  const historyTotals = computeReadingHistoryTotals(books)

  return {
    totalPages,
    totalSeconds,
    totalMinutes: Math.floor(totalSeconds / 60),
    totalSessions: unique.length,
    totalBooksFinished: historyTotals.uniqueFinishedBooks,
    uniqueBooksFinished: historyTotals.uniqueFinishedBooks,
    totalCompletedReads: historyTotals.totalCompletedReads,
    totalRereads: historyTotals.totalRereads,
    totalReadingDays: readingDays.size,
  }
}
