'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useAuth } from './auth-context'
import type { MonthlyPlannedBook, ReadingGoal } from './store'
import {
  clearReadingGoalsMemoryCache,
  fetchGoalsAndPlansFromServer,
  getGoalsMemoryCache,
  setGoalsMemoryCache,
  subscribeGoalsMemoryCache,
} from './reading-goals-cache'

export { clearReadingGoalsMemoryCache }

const GUEST_GOALS_KEY = 'lithub_guest_reading_goals'
const GUEST_PLANNED_KEY = 'lithub_guest_planned_books'

function readGuestJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function writeGuestJson(key: string, value: unknown) {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* ignore quota errors */
  }
}

export function useReadingGoalsAndPlans() {
  const { currentUser, isAuthenticated, isGuest, isLoading: authLoading } = useAuth()
  const username = currentUser?.usuario ?? null
  const cached = getGoalsMemoryCache()
  const initialHit = username && cached?.usuario === username ? cached : null

  const [goals, setGoals] = useState<ReadingGoal[]>(() => initialHit?.goals ?? [])
  const [plannedBooks, setPlannedBooks] = useState<MonthlyPlannedBook[]>(
    () => initialHit?.plannedBooks ?? []
  )
  const [isLoading, setIsLoading] = useState<boolean>(() => !initialHit)
  const [hasLoaded, setHasLoaded] = useState<boolean>(() => Boolean(initialHit))
  const [error, setError] = useState<string | null>(null)
  const reqSeqRef = useRef(0)
  const goalsRef = useRef<ReadingGoal[]>(goals)
  const plannedBooksRef = useRef<MonthlyPlannedBook[]>(plannedBooks)

  useEffect(() => {
    goalsRef.current = goals
  }, [goals])

  useEffect(() => {
    plannedBooksRef.current = plannedBooks
  }, [plannedBooks])

  // Keep all mounted instances synchronized with in-memory mutations
  useEffect(() => {
    const syncFromMemory = () => {
      const current = getGoalsMemoryCache()
      if (username && current?.usuario === username) {
        setGoals(current.goals)
        setPlannedBooks(current.plannedBooks)
        setHasLoaded(true)
        setIsLoading(false)
      } else if (!username && !isGuest) {
        setGoals([])
        setPlannedBooks([])
        setHasLoaded(false)
      }
    }
    return subscribeGoalsMemoryCache(syncFromMemory)
  }, [username, isGuest])

  const loadData = useCallback(
    async (forceRefresh: boolean) => {
      if (authLoading) {
        setIsLoading(true)
        return
      }
      const reqId = ++reqSeqRef.current
      setError(null)

      if (isGuest) {
        const g = readGuestJson<ReadingGoal[]>(GUEST_GOALS_KEY, [])
        const p = readGuestJson<MonthlyPlannedBook[]>(GUEST_PLANNED_KEY, [])
        if (reqId !== reqSeqRef.current) return
        setGoals(g)
        setPlannedBooks(p)
        setHasLoaded(true)
        setIsLoading(false)
        return
      }

      if (!isAuthenticated || !username) {
        if (reqId !== reqSeqRef.current) return
        setGoals([])
        setPlannedBooks([])
        setHasLoaded(false)
        setIsLoading(false)
        return
      }

      // Reuse already-loaded in-memory data for the same user on route/tab switch
      const mem = getGoalsMemoryCache()
      if (!forceRefresh && mem?.usuario === username) {
        setGoals(mem.goals)
        setPlannedBooks(mem.plannedBooks)
        setHasLoaded(true)
        setIsLoading(false)
        return
      }

      setIsLoading(true)
      try {
        const entry = await fetchGoalsAndPlansFromServer(username)
        if (reqId !== reqSeqRef.current) return
        if (!entry) {
          setError('Could not load reading goals and plans.')
          setHasLoaded(true)
          setIsLoading(false)
          return
        }
        setGoals(entry.goals)
        setPlannedBooks(entry.plannedBooks)
        setError(null)
        setHasLoaded(true)
        setIsLoading(false)
      } catch {
        if (reqId !== reqSeqRef.current) return
        setError('Network error while loading goals.')
        setHasLoaded(true)
        setIsLoading(false)
      }
    },
    [authLoading, username, isAuthenticated, isGuest]
  )

  const reload = useCallback(() => loadData(true), [loadData])

  useEffect(() => {
    void loadData(false)
  }, [loadData])

  const saveGoal = useCallback(
    async (payload: {
      scope: 'daily' | 'monthly'
      periodKey: string
      targetPages?: number | null
      targetBooks?: number | null
    }): Promise<{ ok: boolean; error?: string }> => {
      if (isGuest) {
        setGoals((prev) => {
          const idx = prev.findIndex(
            (g) => g.scope === payload.scope && g.periodKey === payload.periodKey
          )
          const nextGoal: ReadingGoal = {
            id: idx >= 0 ? prev[idx].id : `guest-goal-${Date.now()}`,
            scope: payload.scope,
            periodKey: payload.periodKey,
            targetPages: payload.targetPages ?? null,
            targetBooks: payload.scope === 'daily' ? null : payload.targetBooks ?? null,
          }
          const updated =
            idx >= 0 ? prev.map((g, i) => (i === idx ? nextGoal : g)) : [nextGoal, ...prev]
          writeGuestJson(GUEST_GOALS_KEY, updated)
          return updated
        })
        return { ok: true }
      }

      try {
        const res = await fetch('/api/stats/goals', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        const body = await res.json().catch(() => ({}))
        if (!res.ok || !body.success || !body.goal) {
          return { ok: false, error: body.message || 'Could not save goal.' }
        }
        const saved = body.goal as ReadingGoal
        setGoals((prev) => {
          const idx = prev.findIndex(
            (g) => g.scope === saved.scope && g.periodKey === saved.periodKey
          )
          const next = idx >= 0 ? prev.map((g, i) => (i === idx ? saved : g)) : [saved, ...prev]
          if (username) {
            const mem = getGoalsMemoryCache()
            setGoalsMemoryCache({
              usuario: username,
              goals: next,
              plannedBooks: mem?.usuario === username ? mem.plannedBooks : plannedBooksRef.current,
            })
          }
          return next
        })
        return { ok: true }
      } catch {
        return { ok: false, error: 'Network error while saving goal.' }
      }
    },
    [isGuest, username]
  )

  const deleteGoal = useCallback(
    async (scope: 'daily' | 'monthly', periodKey: string): Promise<{ ok: boolean; error?: string }> => {
      if (isGuest) {
        setGoals((prev) => {
          const updated = prev.filter((g) => !(g.scope === scope && g.periodKey === periodKey))
          writeGuestJson(GUEST_GOALS_KEY, updated)
          return updated
        })
        return { ok: true }
      }

      try {
        const res = await fetch(
          `/api/stats/goals?scope=${encodeURIComponent(scope)}&periodKey=${encodeURIComponent(periodKey)}`,
          { method: 'DELETE' }
        )
        if (!res.ok) {
          const body = await res.json().catch(() => ({}))
          return { ok: false, error: body.message || 'Could not delete goal.' }
        }
        setGoals((prev) => {
          const next = prev.filter((g) => !(g.scope === scope && g.periodKey === periodKey))
          if (username) {
            const mem = getGoalsMemoryCache()
            setGoalsMemoryCache({
              usuario: username,
              goals: next,
              plannedBooks: mem?.usuario === username ? mem.plannedBooks : plannedBooksRef.current,
            })
          }
          return next
        })
        return { ok: true }
      } catch {
        return { ok: false, error: 'Network error while deleting goal.' }
      }
    },
    [isGuest, username]
  )

  const addPlannedBook = useCallback(
    async (bookId: string, monthKey: string): Promise<{ ok: boolean; error?: string }> => {
      if (isGuest) {
        setPlannedBooks((prev) => {
          if (prev.some((p) => p.bookId === bookId && p.monthKey === monthKey)) return prev
          const updated: MonthlyPlannedBook[] = [
            { id: `guest-plan-${Date.now()}`, bookId, monthKey, createdAt: new Date().toISOString() },
            ...prev,
          ]
          writeGuestJson(GUEST_PLANNED_KEY, updated)
          return updated
        })
        return { ok: true }
      }

      try {
        const res = await fetch('/api/stats/planned-books', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bookId, monthKey }),
        })
        const body = await res.json().catch(() => ({}))
        if (!res.ok || !body.success || !body.plannedBook) {
          return { ok: false, error: body.message || 'Could not add planned book.' }
        }
        const saved = body.plannedBook as MonthlyPlannedBook
        setPlannedBooks((prev) => {
          const next = prev.some((p) => p.id === saved.id) ? prev : [saved, ...prev]
          if (username) {
            const mem = getGoalsMemoryCache()
            setGoalsMemoryCache({
              usuario: username,
              goals: mem?.usuario === username ? mem.goals : goalsRef.current,
              plannedBooks: next,
            })
          }
          return next
        })
        return { ok: true }
      } catch {
        return { ok: false, error: 'Network error while adding planned book.' }
      }
    },
    [isGuest, username]
  )

  const removePlannedBook = useCallback(
    async (bookId: string, monthKey: string): Promise<{ ok: boolean; error?: string }> => {
      if (isGuest) {
        setPlannedBooks((prev) => {
          const updated = prev.filter((p) => !(p.bookId === bookId && p.monthKey === monthKey))
          writeGuestJson(GUEST_PLANNED_KEY, updated)
          return updated
        })
        return { ok: true }
      }

      try {
        const res = await fetch(
          `/api/stats/planned-books?bookId=${encodeURIComponent(bookId)}&monthKey=${encodeURIComponent(monthKey)}`,
          { method: 'DELETE' }
        )
        if (!res.ok) {
          const body = await res.json().catch(() => ({}))
          return { ok: false, error: body.message || 'Could not remove planned book.' }
        }
        setPlannedBooks((prev) => {
          const next = prev.filter((p) => !(p.bookId === bookId && p.monthKey === monthKey))
          if (username) {
            const mem = getGoalsMemoryCache()
            setGoalsMemoryCache({
              usuario: username,
              goals: mem?.usuario === username ? mem.goals : goalsRef.current,
              plannedBooks: next,
            })
          }
          return next
        })
        return { ok: true }
      } catch {
        return { ok: false, error: 'Network error while removing planned book.' }
      }
    },
    [isGuest, username]
  )

  const dailyGoal = goals.find((g) => g.scope === 'daily' && g.periodKey === 'default') || null

  const getMonthlyGoal = useCallback(
    (monthKey: string) =>
      goals.find((g) => g.scope === 'monthly' && g.periodKey === monthKey) || null,
    [goals]
  )

  return {
    goals,
    dailyGoal,
    getMonthlyGoal,
    plannedBooks,
    isLoading,
    hasLoaded,
    error,
    reload,
    saveGoal,
    deleteGoal,
    addPlannedBook,
    removePlannedBook,
  }
}
