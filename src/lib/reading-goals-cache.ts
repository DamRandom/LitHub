import type { MonthlyPlannedBook, ReadingGoal } from './store'

export interface GoalsMemoryEntry {
  usuario: string
  goals: ReadingGoal[]
  plannedBooks: MonthlyPlannedBook[]
}

// Strictly in-memory (RAM only, zero localStorage/IndexedDB) per-user cache & single-flight deduplicator
// so navigating between /stats, /stats/daily, and /stats/monthly does not trigger duplicate API calls.
let goalsMemoryCache: GoalsMemoryEntry | null = null
let inFlightGoalsPromise: { usuario: string; promise: Promise<GoalsMemoryEntry | null> } | null = null
const subscribers = new Set<() => void>()

export function getGoalsMemoryCache(): GoalsMemoryEntry | null {
  return goalsMemoryCache
}

export function setGoalsMemoryCache(entry: GoalsMemoryEntry | null) {
  goalsMemoryCache = entry
  for (const fn of subscribers) fn()
}

export function subscribeGoalsMemoryCache(fn: () => void): () => void {
  subscribers.add(fn)
  return () => {
    subscribers.delete(fn)
  }
}

export function clearReadingGoalsMemoryCache() {
  goalsMemoryCache = null
  inFlightGoalsPromise = null
  for (const fn of subscribers) fn()
}

export async function fetchGoalsAndPlansFromServer(
  usuario: string
): Promise<GoalsMemoryEntry | null> {
  if (inFlightGoalsPromise && inFlightGoalsPromise.usuario === usuario) {
    return inFlightGoalsPromise.promise
  }

  const promise = (async (): Promise<GoalsMemoryEntry | null> => {
    const [goalsRes, plannedRes] = await Promise.all([
      fetch('/api/stats/goals', { cache: 'no-store' }),
      fetch('/api/stats/planned-books', { cache: 'no-store' }),
    ])
    if (!goalsRes.ok || !plannedRes.ok) {
      return null
    }
    const [goalsBody, plannedBody] = await Promise.all([goalsRes.json(), plannedRes.json()])
    const entry: GoalsMemoryEntry = {
      usuario,
      goals: Array.isArray(goalsBody.goals) ? goalsBody.goals : [],
      plannedBooks: Array.isArray(plannedBody.plannedBooks) ? plannedBody.plannedBooks : [],
    }
    setGoalsMemoryCache(entry)
    return entry
  })().finally(() => {
    if (inFlightGoalsPromise?.usuario === usuario) {
      inFlightGoalsPromise = null
    }
  })

  inFlightGoalsPromise = { usuario, promise }
  return promise
}
