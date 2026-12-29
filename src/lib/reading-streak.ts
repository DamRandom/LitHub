import type { ReadingSession } from './store'

export const MIN_STREAK_READING_SECONDS = 60
export const MIN_STREAK_PAGES_READ = 1

export interface StreakWeekDay {
  dateKey: string
  shortLabel: string
  abbrLabel: string
  dayName: string
  completed: boolean
  isToday: boolean
  isFuture: boolean
}

export interface ReadingStreakSummary {
  currentStreak: number
  bestStreak: number
  readToday: boolean
  totalReadingDays: number
  weekDays: StreakWeekDay[]
}

const WEEK_SHORT_LABELS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
const WEEK_ABBR_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const WEEK_DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function parseLocalDateKey(dateKey: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey)
  if (!match) return null
  const y = Number(match[1])
  const m = Number(match[2]) - 1
  const d = Number(match[3])
  const dt = new Date(y, m, d)
  if (dt.getFullYear() !== y || dt.getMonth() !== m || dt.getDate() !== d) return null
  return dt
}

export function shiftLocalDateKey(dateKey: string, deltaDays: number): string {
  const base = parseLocalDateKey(dateKey)
  if (!base) return dateKey
  base.setDate(base.getDate() + deltaDays)
  return formatLocalDateKey(base)
}

function diffDaysLocal(aKey: string, bKey: string): number {
  const a = parseLocalDateKey(aKey)
  const b = parseLocalDateKey(bKey)
  if (!a || !b) return 0
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())
  return Math.round((utcB - utcA) / (24 * 60 * 60 * 1000))
}

export function isValidReadingActivity(session: ReadingSession): boolean {
  const secs = session.seconds !== undefined ? session.seconds : session.minutes * 60
  const pages = session.pagesRead ?? 0
  return secs >= MIN_STREAK_READING_SECONDS || pages >= MIN_STREAK_PAGES_READ
}

export function getSessionLocalDateKey(session: ReadingSession): string | null {
  // Prefer explicit timestamp converted to user's local calendar date
  const ts = session.endedAt || session.startedAt
  if (ts) {
    const parsed = new Date(ts)
    if (!Number.isNaN(parsed.getTime())) {
      return formatLocalDateKey(parsed)
    }
  }
  if (typeof session.date === 'string') {
    const trimmed = session.date.trim().slice(0, 10)
    if (parseLocalDateKey(trimmed)) {
      return trimmed
    }
  }
  return null
}

export function computeReadingStreak(
  sessions: ReadingSession[],
  now: Date = new Date()
): ReadingStreakSummary {
  const todayKey = formatLocalDateKey(now)
  const activeDates = new Set<string>()

  for (const s of sessions) {
    if (!isValidReadingActivity(s)) continue
    const key = getSessionLocalDateKey(s)
    // Ignore invalid or future-dated sessions
    if (key && key <= todayKey) {
      activeDates.add(key)
    }
  }

  const readToday = activeDates.has(todayKey)
  const yesterdayKey = shiftLocalDateKey(todayKey, -1)

  // Current streak: counts backward from today if read today, or from yesterday while today hasn't ended
  let currentStreak = 0
  if (readToday) {
    let cursor = todayKey
    while (activeDates.has(cursor)) {
      currentStreak += 1
      cursor = shiftLocalDateKey(cursor, -1)
    }
  } else if (activeDates.has(yesterdayKey)) {
    let cursor = yesterdayKey
    while (activeDates.has(cursor)) {
      currentStreak += 1
      cursor = shiftLocalDateKey(cursor, -1)
    }
  }

  // Best historical streak across all deduplicated reading days
  const sortedDates = Array.from(activeDates).sort()
  let bestStreak = 0
  let run = 0
  for (let i = 0; i < sortedDates.length; i++) {
    if (i === 0) {
      run = 1
    } else if (diffDaysLocal(sortedDates[i - 1], sortedDates[i]) === 1) {
      run += 1
    } else {
      run = 1
    }
    if (run > bestStreak) bestStreak = run
  }

  // Current week: Monday (0) through Sunday (6) in local time
  const dayOffsetFromMonday = (now.getDay() + 6) % 7
  const mondayKey = shiftLocalDateKey(todayKey, -dayOffsetFromMonday)
  const weekDays: StreakWeekDay[] = WEEK_SHORT_LABELS.map((shortLabel, idx) => {
    const dateKey = shiftLocalDateKey(mondayKey, idx)
    return {
      dateKey,
      shortLabel,
      abbrLabel: WEEK_ABBR_LABELS[idx],
      dayName: WEEK_DAY_NAMES[idx],
      completed: activeDates.has(dateKey),
      isToday: dateKey === todayKey,
      isFuture: dateKey > todayKey,
    }
  })

  return {
    currentStreak,
    bestStreak,
    readToday,
    totalReadingDays: activeDates.size,
    weekDays,
  }
}
