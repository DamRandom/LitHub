'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useAuth } from './auth-context'
import type { MonthlyPlannedBook, ReadingGoal } from './store'
import { loadUserSnapshot, saveUserSnapshot } from './offline/db'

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
  const [goals, setGoals] = useState<ReadingGoal[]>([])
  const [plannedBooks, setPlannedBooks] = useState<MonthlyPlannedBook[]>([])
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [hasLoaded, setHasLoaded] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const reqSeqRef = useRef(0)

  const reload = useCallback(async () => {
    if (authLoading) {
      setIsLoading(true)
      return
    }
    const reqId = ++reqSeqRef.current
    setIsLoading(true)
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

    if (!isAuthenticated || !currentUser) {
      if (reqId !== reqSeqRef.current) return
      setGoals([])
      setPlannedBooks([])
      setHasLoaded(false)
      setIsLoading(false)
      return
    }

    let hydratedFromCache = false
    const snapshot = await loadUserSnapshot(currentUser.usuario)
    if (reqId !== reqSeqRef.current) return
    if (snapshot && (Array.isArray(snapshot.goals) || Array.isArray(snapshot.plannedBooks))) {
      setGoals(Array.isArray(snapshot.goals) ? snapshot.goals : [])
      setPlannedBooks(Array.isArray(snapshot.plannedBooks) ? snapshot.plannedBooks : [])
      setHasLoaded(true)
      setIsLoading(false)
      hydratedFromCache = true
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false && hydratedFromCache) {
      return
    }

    try {
      const [goalsRes, plannedRes] = await Promise.all([
        fetch('/api/stats/goals', { cache: 'no-store' }),
        fetch('/api/stats/planned-books', { cache: 'no-store' }),
      ])
      if (reqId !== reqSeqRef.current) return

      if (!goalsRes.ok || !plannedRes.ok) {
        if (!hydratedFromCache) {
          setError('Could not load reading goals and plans.')
        }
        setHasLoaded(true)
        setIsLoading(false)
        return
      }

      const [goalsBody, plannedBody] = await Promise.all([goalsRes.json(), plannedRes.json()])
      if (reqId !== reqSeqRef.current) return

      const nextGoals = Array.isArray(goalsBody.goals) ? goalsBody.goals : []
      const nextPlanned = Array.isArray(plannedBody.plannedBooks) ? plannedBody.plannedBooks : []
      setGoals(nextGoals)
      setPlannedBooks(nextPlanned)
      void saveUserSnapshot(currentUser.usuario, { goals: nextGoals, plannedBooks: nextPlanned })
      setError(null)
      setHasLoaded(true)
      setIsLoading(false)
    } catch {
      if (reqId !== reqSeqRef.current) return
      if (!hydratedFromCache) {
        setError('Network error while loading goals.')
      }
      setHasLoaded(true)
      setIsLoading(false)
    }
  }, [authLoading, currentUser, isAuthenticated, isGuest])

  useEffect(() => {
    reload()
  }, [reload])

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
          return idx >= 0 ? prev.map((g, i) => (i === idx ? saved : g)) : [saved, ...prev]
        })
        return { ok: true }
      } catch {
        return { ok: false, error: 'Network error while saving goal.' }
      }
    },
    [isGuest]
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
        setGoals((prev) => prev.filter((g) => !(g.scope === scope && g.periodKey === periodKey)))
        return { ok: true }
      } catch {
        return { ok: false, error: 'Network error while deleting goal.' }
      }
    },
    [isGuest]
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
        setPlannedBooks((prev) =>
          prev.some((p) => p.id === saved.id) ? prev : [saved, ...prev]
        )
        return { ok: true }
      } catch {
        return { ok: false, error: 'Network error while adding planned book.' }
      }
    },
    [isGuest]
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
        setPlannedBooks((prev) =>
          prev.filter((p) => !(p.bookId === bookId && p.monthKey === monthKey))
        )
        return { ok: true }
      } catch {
        return { ok: false, error: 'Network error while removing planned book.' }
      }
    },
    [isGuest]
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
