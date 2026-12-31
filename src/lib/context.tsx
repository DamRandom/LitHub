'use client'

import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react'
import {
  AppData,
  Book,
  Collection,
  Quote,
  Note,
  ReadingSession,
  LoanRecord,
} from './store'
import { useAuth } from './auth-context'
import { getGuestInitialData } from './sample-books'
import {
  clearPendingSessionCheckpoint,
  loadPendingSessionCheckpoint,
} from './reading-tracker'
import { loadUserSnapshot, saveUserSnapshot } from './offline/db'
import BookReaderModal from '@/components/reader/BookReaderModal'

interface AppContextValue {
  data: AppData
  isLoadingData: boolean
  hasLoadedData: boolean
  loadError: string | null
  saveError: string | null
  clearSaveError: () => void
  refresh: () => Promise<void>
  addBook: (book: Omit<Book, 'id' | 'addedAt'>) => Promise<Book | null>
  updateBook: (id: string, updates: Partial<Book>) => Promise<{ ok: boolean; error?: string }>
  deleteBook: (id: string) => Promise<void>
  addCollection: (name: string, description?: string, coverColor?: string) => Promise<Collection | null>
  updateCollection: (id: string, updates: Partial<Collection>) => Promise<void>
  deleteCollection: (id: string) => Promise<void>
  addQuote: (q: Omit<Quote, 'id' | 'createdAt'>) => Promise<Quote | null>
  updateQuote: (id: string, updates: Partial<Quote>) => Promise<void>
  markQuoteAsRead: (id: string) => Promise<void>
  resetQuoteReadCount: (id: string) => Promise<void>
  deleteQuote: (id: string) => Promise<void>
  addNote: (n: Omit<Note, 'id' | 'createdAt' | 'updatedAt'>) => Promise<Note | null>
  updateNote: (id: string, updates: Partial<Note>) => Promise<void>
  deleteNote: (id: string) => Promise<void>
  addSession: (s: Omit<ReadingSession, 'id'>) => Promise<ReadingSession | null>
  updateSession: (id: string, updates: Partial<ReadingSession>) => Promise<void>
  deleteSession: (id: string) => Promise<void>
  addLoan: (
    loan: Omit<LoanRecord, 'id' | 'createdAt' | 'updatedAt'>
  ) => Promise<{ ok: boolean; loan?: LoanRecord; error?: string }>
  updateLoan: (
    id: string,
    updates: Partial<LoanRecord>
  ) => Promise<{ ok: boolean; loan?: LoanRecord; error?: string }>
  deleteLoan: (id: string) => Promise<{ ok: boolean; error?: string }>
  activeReaderBook: Book | null
  openReader: (book: Book) => Promise<void>
  closeReader: () => void
}

const AppContext = createContext<AppContextValue | null>(null)

function persistGuestData(updated: AppData) {
  try {
    localStorage.setItem('lithub_guest_data', JSON.stringify(updated))
  } catch {
    /* ignore storage quota errors */
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData>({
    books: [],
    collections: [],
    quotes: [],
    notes: [],
    sessions: [],
    loans: [],
  })
  const [isLoadingData, setIsLoadingData] = useState<boolean>(true)
  const [hasLoadedData, setHasLoadedData] = useState<boolean>(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [activeReaderBook, setActiveReaderBook] = useState<Book | null>(null)
  const requestSeqRef = useRef<number>(0)
  const { currentUser, isAuthenticated, isGuest, isLoading: isAuthLoading } = useAuth()

  const reportSaveError = useCallback((msg: string) => {
    setSaveError(msg)
    setTimeout(() => {
      setSaveError((prev) => (prev === msg ? null : prev))
    }, 5000)
  }, [])

  const clearSaveError = useCallback(() => setSaveError(null), [])

  const refresh = useCallback(async () => {
    // Wait for auth session resolution before concluding there is no user or data.
    if (isAuthLoading) {
      setIsLoadingData(true)
      return
    }

    const reqId = ++requestSeqRef.current
    setIsLoadingData(true)
    setLoadError(null)

    try {
      if (isGuest) {
        try {
          const stored = typeof window !== 'undefined' ? localStorage.getItem('lithub_guest_data') : null
          if (stored) {
            const parsed = JSON.parse(stored)
            if (reqId !== requestSeqRef.current) return
            setData({
              books: parsed.books || [],
              collections: parsed.collections || [],
              quotes: parsed.quotes || [],
              notes: parsed.notes || [],
              sessions: parsed.sessions || [],
              loans: parsed.loans || [],
            })
            setHasLoadedData(true)
            setIsLoadingData(false)
            return
          }
        } catch {
          /* fallback to default */
        }
        const initial = getGuestInitialData()
        if (reqId !== requestSeqRef.current) return
        setData(initial)
        if (typeof window !== 'undefined') {
          persistGuestData(initial)
        }
        setHasLoadedData(true)
        setIsLoadingData(false)
        return
      }

      if (!isAuthenticated || !currentUser) {
        if (reqId !== requestSeqRef.current) return
        setData({ books: [], collections: [], quotes: [], notes: [], sessions: [], loans: [] })
        setHasLoadedData(false)
        setIsLoadingData(false)
        return
      }

      // 1. Instant local-first hydration from IndexedDB (works offline & eliminates empty flash)
      let hydratedFromCache = false
      const cachedSnapshot = await loadUserSnapshot(currentUser.usuario)
      if (reqId !== requestSeqRef.current) return
      if (cachedSnapshot?.data) {
        setData(cachedSnapshot.data)
        setHasLoadedData(true)
        setIsLoadingData(false)
        hydratedFromCache = true
      }

      // If browser reports offline and we already hydrated local data, avoid noisy failed fetches
      if (typeof navigator !== 'undefined' && navigator.onLine === false && hydratedFromCache) {
        return
      }

      const [booksRes, colsRes, quotesRes, notesRes, sessionsRes, loansRes] = await Promise.all([
        fetch('/api/books', { cache: 'no-store' }),
        fetch('/api/collections', { cache: 'no-store' }),
        fetch('/api/quotes', { cache: 'no-store' }),
        fetch('/api/notes', { cache: 'no-store' }),
        fetch('/api/sessions', { cache: 'no-store' }),
        fetch('/api/loans', { cache: 'no-store' }),
      ])

      if (reqId !== requestSeqRef.current) return

      const allResponses = [booksRes, colsRes, quotesRes, notesRes, sessionsRes, loansRes]
      if (allResponses.some((r) => !r.ok)) {
        if (!hydratedFromCache) {
          setLoadError('Could not load your library data. Please try again.')
        }
        setHasLoadedData(true)
        setIsLoadingData(false)
        return
      }

      const [booksData, colsData, quotesData, notesData, sessionsData, loansData] = await Promise.all([
        booksRes.json(),
        colsRes.json(),
        quotesRes.json(),
        notesRes.json(),
        sessionsRes.json(),
        loansRes.json(),
      ])

      if (reqId !== requestSeqRef.current) return

      let loadedSessions: ReadingSession[] = sessionsData.sessions || []

      // Recover any interrupted reading session checkpoint saved prior to crash/offline close
      const pending = loadPendingSessionCheckpoint()
      if (pending && !pending.isGuest && (pending.seconds > 0 || pending.pagesRead > 0)) {
        try {
          const matchingById = pending.sessionId
            ? loadedSessions.find((s) => s.id === pending.sessionId)
            : undefined
          const matchingByStart = loadedSessions.find(
            (s) => s.bookId === pending.bookId && s.startedAt === pending.startedAt
          )
          const existing = matchingById || matchingByStart

          if (existing) {
            const existingSecs = existing.seconds !== undefined ? existing.seconds : existing.minutes * 60
            if (pending.seconds > existingSecs || pending.pagesRead > existing.pagesRead) {
              const putRes = await fetch(`/api/sessions/${existing.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  seconds: Math.max(existingSecs, pending.seconds),
                  minutes: Math.floor(Math.max(existingSecs, pending.seconds) / 60),
                  pagesRead: Math.max(existing.pagesRead, pending.pagesRead),
                  endedAt: pending.endedAt,
                }),
              })
              if (putRes.ok) {
                const putJson = await putRes.json().catch(() => null)
                if (putJson?.session) {
                  loadedSessions = loadedSessions.map((s) =>
                    s.id === existing.id ? putJson.session : s
                  )
                }
                clearPendingSessionCheckpoint()
              }
            } else {
              clearPendingSessionCheckpoint()
            }
          } else {
            const postRes = await fetch('/api/sessions', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                bookId: pending.bookId,
                date: pending.date,
                seconds: pending.seconds,
                minutes: pending.minutes,
                pagesRead: pending.pagesRead,
                startedAt: pending.startedAt,
                endedAt: pending.endedAt,
              }),
            })
            if (postRes.ok) {
              const postJson = await postRes.json().catch(() => null)
              if (postJson?.session) {
                loadedSessions = [postJson.session, ...loadedSessions]
              }
              clearPendingSessionCheckpoint()
            } else if (postRes.status === 403 || postRes.status === 400) {
              clearPendingSessionCheckpoint()
            }
          }
        } catch {
          /* keep pending checkpoint for next reconnect */
        }
      }

      if (reqId !== requestSeqRef.current) return

      const freshData: AppData = {
        books: booksData.books || [],
        collections: colsData.collections || [],
        quotes: quotesData.quotes || [],
        notes: notesData.notes || [],
        sessions: loadedSessions,
        loans: loansData.loans || [],
      }
      setData(freshData)
      void saveUserSnapshot(currentUser.usuario, { data: freshData })
      setLoadError(null)
      setHasLoadedData(true)
      setIsLoadingData(false)
    } catch (err) {
      if (reqId !== requestSeqRef.current) return
      console.error('Error synchronizing data with server:', err)
      if (!hasLoadedData) {
        setLoadError('Could not synchronize library data with the server.')
      }
      setHasLoadedData(true)
      setIsLoadingData(false)
    }
  }, [currentUser, isAuthenticated, isGuest, isAuthLoading, reportSaveError])

  useEffect(() => {
    refresh()
  }, [refresh])

  // Keep local IndexedDB snapshot synchronized after every in-memory mutation
  useEffect(() => {
    if (!isAuthenticated || !currentUser || !hasLoadedData) return
    void saveUserSnapshot(currentUser.usuario, { data })
  }, [data, isAuthenticated, currentUser, hasLoadedData])

  const addBook = async (book: Omit<Book, 'id' | 'addedAt'>): Promise<Book | null> => {
    if (isGuest) {
      const newBook: Book = {
        ...book,
        id: `guest-book-${Date.now()}`,
        addedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }
      setData((prev) => {
        const updated = { ...prev, books: [newBook, ...prev.books] }
        persistGuestData(updated)
        return updated
      })
      return newBook
    }

    try {
      const res = await fetch('/api/books', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(book),
      })
      const result = await res.json().catch(() => ({}))
      if (res.ok && result.success && result.book) {
        setData((prev) => ({
          ...prev,
          books: [result.book, ...prev.books],
        }))
        return result.book
      }
      reportSaveError(result.message || 'Failed to save book.')
      return null
    } catch (error) {
      console.error('Error adding book:', error)
      reportSaveError('Network error while saving book.')
      return null
    }
  }

  const updateBook = async (
    id: string,
    updates: Partial<Book>
  ): Promise<{ ok: boolean; error?: string }> => {
    if (isGuest) {
      setData((prev) => {
        const updated = {
          ...prev,
          books: prev.books.map((b) =>
            b.id === id ? { ...b, ...updates, updatedAt: new Date().toISOString() } : b
          ),
        }
        persistGuestData(updated)
        return updated
      })
      return { ok: true }
    }

    try {
      const res = await fetch(`/api/books/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      })
      const result = await res.json().catch(() => ({}))
      if (!res.ok) {
        const errMsg = result.message || 'Failed to save book changes.'
        reportSaveError(errMsg)
        await refresh()
        return { ok: false, error: errMsg }
      }
      setData((prev) => ({
        ...prev,
        books: prev.books.map((b) =>
          b.id === id
            ? {
                ...b,
                ...updates,
                ...(result.book ? result.book : {}),
              }
            : b
        ),
      }))
      return { ok: true }
    } catch (error) {
      console.error('Error updating book:', error)
      const errMsg = 'Network error while saving book changes.'
      reportSaveError(errMsg)
      await refresh()
      return { ok: false, error: errMsg }
    }
  }

  const deleteBook = async (id: string) => {
    if (isGuest) {
      setData((prev) => {
        const updated = {
          ...prev,
          books: prev.books.filter((b) => b.id !== id),
          quotes: prev.quotes.filter((q) => q.bookId !== id),
          notes: prev.notes.filter((n) => n.bookId !== id),
          sessions: prev.sessions.filter((s) => s.bookId !== id),
        }
        persistGuestData(updated)
        return updated
      })
      return
    }

    try {
      setData((prev) => ({
        ...prev,
        books: prev.books.filter((b) => b.id !== id),
        quotes: prev.quotes.filter((q) => q.bookId !== id),
        notes: prev.notes.filter((n) => n.bookId !== id),
        sessions: prev.sessions.filter((s) => s.bookId !== id),
      }))
      const res = await fetch(`/api/books/${id}`, { method: 'DELETE' })
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}))
        reportSaveError(errBody.message || 'Failed to delete book.')
        await refresh()
      }
    } catch (error) {
      console.error('Error deleting book:', error)
      reportSaveError('Network error while deleting book.')
      await refresh()
    }
  }

  const addCollection = async (
    name: string,
    description?: string
  ): Promise<Collection | null> => {
    if (isGuest) {
      const newCol: Collection = {
        id: `guest-col-${Date.now()}`,
        name,
        description,
        createdAt: new Date().toISOString(),
      }
      setData((prev) => {
        const updated = { ...prev, collections: [newCol, ...prev.collections] }
        persistGuestData(updated)
        return updated
      })
      return newCol
    }

    try {
      const res = await fetch('/api/collections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description }),
      })
      const result = await res.json().catch(() => ({}))
      if (res.ok && result.success && result.collection) {
        setData((prev) => ({
          ...prev,
          collections: [result.collection, ...prev.collections],
        }))
        return result.collection
      }
      reportSaveError(result.message || 'Failed to create collection.')
      return null
    } catch (error) {
      console.error('Error creating collection:', error)
      reportSaveError('Network error while creating collection.')
      return null
    }
  }

  const updateCollection = async (id: string, updates: Partial<Collection>) => {
    if (isGuest) {
      setData((prev) => {
        const updated = {
          ...prev,
          collections: prev.collections.map((c) => (c.id === id ? { ...c, ...updates } : c)),
        }
        persistGuestData(updated)
        return updated
      })
      return
    }

    try {
      setData((prev) => ({
        ...prev,
        collections: prev.collections.map((c) => (c.id === id ? { ...c, ...updates } : c)),
      }))
      const res = await fetch(`/api/collections/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      })
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}))
        reportSaveError(errBody.message || 'Failed to update collection.')
        await refresh()
      }
    } catch (error) {
      console.error('Error updating collection:', error)
      reportSaveError('Network error while updating collection.')
      await refresh()
    }
  }

  const deleteCollection = async (id: string) => {
    if (isGuest) {
      setData((prev) => {
        const updated = {
          ...prev,
          collections: prev.collections.filter((c) => c.id !== id),
          books: prev.books.map((b) => (b.sagaId === id ? { ...b, sagaId: null } : b)),
        }
        persistGuestData(updated)
        return updated
      })
      return
    }

    try {
      setData((prev) => ({
        ...prev,
        collections: prev.collections.filter((c) => c.id !== id),
        books: prev.books.map((b) => (b.sagaId === id ? { ...b, sagaId: null } : b)),
      }))
      const res = await fetch(`/api/collections/${id}`, { method: 'DELETE' })
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}))
        reportSaveError(errBody.message || 'Failed to delete collection.')
        await refresh()
      }
    } catch (error) {
      console.error('Error deleting collection:', error)
      reportSaveError('Network error while deleting collection.')
      await refresh()
    }
  }

  const addQuote = async (q: Omit<Quote, 'id' | 'createdAt'>): Promise<Quote | null> => {
    if (isGuest) {
      const quote: Quote = {
        ...q,
        id: `guest-quote-${Date.now()}`,
        createdAt: new Date().toISOString(),
      }
      setData((prev) => {
        const updated = { ...prev, quotes: [quote, ...prev.quotes] }
        persistGuestData(updated)
        return updated
      })
      return quote
    }

    try {
      const res = await fetch('/api/quotes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(q),
      })
      const result = await res.json().catch(() => ({}))
      if (res.ok && result.success && result.quote) {
        setData((prev) => ({
          ...prev,
          quotes: [result.quote, ...prev.quotes],
        }))
        return result.quote
      }
      reportSaveError(result.message || 'Failed to save quote.')
      return null
    } catch (error) {
      console.error('Error creating quote:', error)
      reportSaveError('Network error while saving quote.')
      return null
    }
  }

  const updateQuote = async (id: string, updates: Partial<Quote>): Promise<void> => {
    if (isGuest) {
      setData((prev) => {
        const updated = {
          ...prev,
          quotes: prev.quotes.map((q) => (q.id === id ? { ...q, ...updates } : q)),
        }
        persistGuestData(updated)
        return updated
      })
      return
    }

    try {
      setData((prev) => ({
        ...prev,
        quotes: prev.quotes.map((q) => (q.id === id ? { ...q, ...updates } : q)),
      }))
      const res = await fetch(`/api/quotes/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      })
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}))
        reportSaveError(errBody.message || 'Failed to update quote.')
        await refresh()
      } else {
        const result = await res.json().catch(() => null)
        if (result?.quote) {
          setData((prev) => ({
            ...prev,
            quotes: prev.quotes.map((q) => (q.id === id ? { ...q, ...result.quote } : q)),
          }))
        }
      }
    } catch (error) {
      console.error('Error updating quote:', error)
      reportSaveError('Network error while updating quote.')
      await refresh()
    }
  }

  const markQuoteAsRead = async (id: string): Promise<void> => {
    if (isGuest) {
      setData((prev) => {
        const updated = {
          ...prev,
          quotes: prev.quotes.map((q) =>
            q.id === id ? { ...q, readCount: (q.readCount ?? 0) + 1 } : q
          ),
        }
        persistGuestData(updated)
        return updated
      })
      return
    }

    // Optimistic increment followed by authoritative atomic server value
    setData((prev) => ({
      ...prev,
      quotes: prev.quotes.map((q) =>
        q.id === id ? { ...q, readCount: (q.readCount ?? 0) + 1 } : q
      ),
    }))

    try {
      const res = await fetch(`/api/quotes/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'increment_read' }),
      })
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}))
        reportSaveError(errBody.message || 'Failed to mark quote as read.')
        await refresh()
        return
      }
      const result = await res.json().catch(() => null)
      if (result?.quote) {
        setData((prev) => ({
          ...prev,
          quotes: prev.quotes.map((q) => (q.id === id ? { ...q, ...result.quote } : q)),
        }))
      }
    } catch (error) {
      console.error('Error incrementing quote read count:', error)
      reportSaveError('Network error while updating read count.')
      await refresh()
    }
  }

  const resetQuoteReadCount = async (id: string): Promise<void> => {
    if (isGuest) {
      setData((prev) => {
        const updated = {
          ...prev,
          quotes: prev.quotes.map((q) => (q.id === id ? { ...q, readCount: 0 } : q)),
        }
        persistGuestData(updated)
        return updated
      })
      return
    }

    setData((prev) => ({
      ...prev,
      quotes: prev.quotes.map((q) => (q.id === id ? { ...q, readCount: 0 } : q)),
    }))

    try {
      const res = await fetch(`/api/quotes/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset_read' }),
      })
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}))
        reportSaveError(errBody.message || 'Failed to reset read count.')
        await refresh()
        return
      }
      const result = await res.json().catch(() => null)
      if (result?.quote) {
        setData((prev) => ({
          ...prev,
          quotes: prev.quotes.map((q) => (q.id === id ? { ...q, ...result.quote } : q)),
        }))
      }
    } catch (error) {
      console.error('Error resetting quote read count:', error)
      reportSaveError('Network error while resetting read count.')
      await refresh()
    }
  }

  const deleteQuote = async (id: string) => {
    if (isGuest) {
      setData((prev) => {
        const updated = {
          ...prev,
          quotes: prev.quotes.filter((q) => q.id !== id),
        }
        persistGuestData(updated)
        return updated
      })
      return
    }

    try {
      setData((prev) => ({
        ...prev,
        quotes: prev.quotes.filter((q) => q.id !== id),
      }))
      const res = await fetch(`/api/quotes/${id}`, { method: 'DELETE' })
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}))
        reportSaveError(errBody.message || 'Failed to delete quote.')
        await refresh()
      }
    } catch (error) {
      console.error('Error deleting quote:', error)
      reportSaveError('Network error while deleting quote.')
      await refresh()
    }
  }

  const addNote = async (n: Omit<Note, 'id' | 'createdAt' | 'updatedAt'>): Promise<Note | null> => {
    if (isGuest) {
      const note: Note = {
        ...n,
        id: `guest-note-${Date.now()}`,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }
      setData((prev) => {
        const updated = { ...prev, notes: [note, ...prev.notes] }
        persistGuestData(updated)
        return updated
      })
      return note
    }

    try {
      const res = await fetch('/api/notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(n),
      })
      const result = await res.json().catch(() => ({}))
      if (res.ok && result.success && result.note) {
        setData((prev) => ({
          ...prev,
          notes: [result.note, ...prev.notes],
        }))
        return result.note
      }
      reportSaveError(result.message || 'Failed to save note.')
      return null
    } catch (error) {
      console.error('Error creating note:', error)
      reportSaveError('Network error while saving note.')
      return null
    }
  }

  const updateNote = async (id: string, updates: Partial<Note>) => {
    if (isGuest) {
      setData((prev) => {
        const updated = {
          ...prev,
          notes: prev.notes.map((n) =>
            n.id === id ? { ...n, ...updates, updatedAt: new Date().toISOString() } : n
          ),
        }
        persistGuestData(updated)
        return updated
      })
      return
    }

    try {
      setData((prev) => ({
        ...prev,
        notes: prev.notes.map((n) => (n.id === id ? { ...n, ...updates } : n)),
      }))
      const res = await fetch(`/api/notes/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      })
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}))
        reportSaveError(errBody.message || 'Failed to update note.')
        await refresh()
      }
    } catch (error) {
      console.error('Error updating note:', error)
      reportSaveError('Network error while updating note.')
      await refresh()
    }
  }

  const deleteNote = async (id: string) => {
    if (isGuest) {
      setData((prev) => {
        const updated = {
          ...prev,
          notes: prev.notes.filter((n) => n.id !== id),
        }
        persistGuestData(updated)
        return updated
      })
      return
    }

    try {
      setData((prev) => ({
        ...prev,
        notes: prev.notes.filter((n) => n.id !== id),
      }))
      const res = await fetch(`/api/notes/${id}`, { method: 'DELETE' })
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}))
        reportSaveError(errBody.message || 'Failed to delete note.')
        await refresh()
      }
    } catch (error) {
      console.error('Error deleting note:', error)
      reportSaveError('Network error while deleting note.')
      await refresh()
    }
  }

  const addSession = async (s: Omit<ReadingSession, 'id'>): Promise<ReadingSession | null> => {
    const seconds = s.seconds !== undefined ? s.seconds : s.minutes * 60
    if (isGuest) {
      const session: ReadingSession = { ...s, id: `guest-session-${Date.now()}`, seconds }
      setData((prev) => {
        const updated = { ...prev, sessions: [session, ...prev.sessions] }
        persistGuestData(updated)
        return updated
      })
      return session
    }

    try {
      const res = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...s, seconds }),
      })
      const result = await res.json().catch(() => ({}))
      if (res.ok && result.success && result.session) {
        setData((prev) => ({
          ...prev,
          sessions: [result.session, ...prev.sessions],
        }))
        return result.session
      }
      reportSaveError(result.message || 'Failed to save reading session.')
      return null
    } catch (error) {
      console.error('Error creating reading session:', error)
      reportSaveError('Network error while saving reading session.')
      return null
    }
  }

  const updateSession = async (id: string, updates: Partial<ReadingSession>) => {
    if (isGuest) {
      setData((prev) => {
        const updated = {
          ...prev,
          sessions: prev.sessions.map((s) => (s.id === id ? { ...s, ...updates } : s)),
        }
        persistGuestData(updated)
        return updated
      })
      return
    }

    try {
      setData((prev) => ({
        ...prev,
        sessions: prev.sessions.map((s) => (s.id === id ? { ...s, ...updates } : s)),
      }))
      const res = await fetch(`/api/sessions/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      })
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}))
        reportSaveError(errBody.message || 'Failed to update reading session.')
        await refresh()
      }
    } catch (error) {
      console.error('Error updating reading session:', error)
      reportSaveError('Network error while updating reading session.')
      await refresh()
    }
  }

  const deleteSession = async (id: string) => {
    if (isGuest) {
      setData((prev) => {
        const updated = {
          ...prev,
          sessions: prev.sessions.filter((s) => s.id !== id),
        }
        persistGuestData(updated)
        return updated
      })
      return
    }

    try {
      setData((prev) => ({
        ...prev,
        sessions: prev.sessions.filter((s) => s.id !== id),
      }))
      const res = await fetch(`/api/sessions/${id}`, { method: 'DELETE' })
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}))
        reportSaveError(errBody.message || 'Failed to delete reading session.')
        await refresh()
      }
    } catch (error) {
      console.error('Error deleting reading session:', error)
      reportSaveError('Network error while deleting reading session.')
      await refresh()
    }
  }

  const openReader = async (book: Book) => {
    const now = new Date().toISOString()
    const updates: Partial<Book> = {
      lastOpenedAt: now,
    }
    if (book.status !== 'finished') {
      updates.status = 'reading'
    }
    if (!book.dateStarted) {
      updates.dateStarted = now.slice(0, 10)
    }

    const updatedBook: Book = { ...book, ...updates }
    setData((prev) => {
      const updated = {
        ...prev,
        books: prev.books.map((b) => (b.id === book.id ? { ...b, ...updates } : b)),
      }
      if (isGuest) {
        persistGuestData(updated)
      }
      return updated
    })
    setActiveReaderBook(updatedBook)

    if (isGuest) return

    try {
      const res = await fetch(`/api/books/${book.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      })
      if (!res.ok) {
        reportSaveError('Could not save last opened timestamp.')
      }
    } catch (err) {
      console.error('Error updating book last opened:', err)
    }
  }

  const addLoan = async (
    loan: Omit<LoanRecord, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<{ ok: boolean; loan?: LoanRecord; error?: string }> => {
    if (isGuest) {
      if (loan.status === 'on_loan') {
        const duplicate = data.loans.some((l) => l.bookId === loan.bookId && l.status === 'on_loan')
        if (duplicate) {
          return { ok: false, error: 'This book already has an active loan.' }
        }
      }
      const now = new Date().toISOString()
      const newLoan: LoanRecord = {
        ...loan,
        id: `guest-loan-${Date.now()}`,
        createdAt: now,
        updatedAt: now,
      }
      setData((prev) => {
        const updated = { ...prev, loans: [newLoan, ...prev.loans] }
        persistGuestData(updated)
        return updated
      })
      return { ok: true, loan: newLoan }
    }

    try {
      const res = await fetch('/api/loans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(loan),
      })
      const result = await res.json().catch(() => ({}))
      if (res.ok && result.success && result.loan) {
        setData((prev) => ({
          ...prev,
          loans: [result.loan, ...prev.loans],
        }))
        return { ok: true, loan: result.loan }
      }
      const errMsg = result.message || 'Failed to save loan record.'
      reportSaveError(errMsg)
      return { ok: false, error: errMsg }
    } catch (error) {
      console.error('Error adding loan record:', error)
      const errMsg = 'Network error while saving loan record.'
      reportSaveError(errMsg)
      return { ok: false, error: errMsg }
    }
  }

  const updateLoan = async (
    id: string,
    updates: Partial<LoanRecord>
  ): Promise<{ ok: boolean; loan?: LoanRecord; error?: string }> => {
    if (isGuest) {
      const target = data.loans.find((l) => l.id === id)
      if (!target) return { ok: false, error: 'Loan record not found.' }
      const nextBookId = updates.bookId ?? target.bookId
      const nextStatus = updates.status ?? target.status
      if (nextStatus === 'on_loan') {
        const duplicate = data.loans.some(
          (l) => l.id !== id && l.bookId === nextBookId && l.status === 'on_loan'
        )
        if (duplicate) {
          return { ok: false, error: 'This book already has an active loan.' }
        }
      }
      const merged: LoanRecord = {
        ...target,
        ...updates,
        updatedAt: new Date().toISOString(),
      }
      setData((prev) => {
        const updated = {
          ...prev,
          loans: prev.loans.map((l) => (l.id === id ? merged : l)),
        }
        persistGuestData(updated)
        return updated
      })
      return { ok: true, loan: merged }
    }

    try {
      const res = await fetch(`/api/loans/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      })
      const result = await res.json().catch(() => ({}))
      if (res.ok && result.success && result.loan) {
        setData((prev) => ({
          ...prev,
          loans: prev.loans.map((l) => (l.id === id ? result.loan : l)),
        }))
        return { ok: true, loan: result.loan }
      }
      const errMsg = result.message || 'Failed to update loan record.'
      reportSaveError(errMsg)
      return { ok: false, error: errMsg }
    } catch (error) {
      console.error('Error updating loan record:', error)
      const errMsg = 'Network error while updating loan record.'
      reportSaveError(errMsg)
      return { ok: false, error: errMsg }
    }
  }

  const deleteLoan = async (id: string): Promise<{ ok: boolean; error?: string }> => {
    if (isGuest) {
      setData((prev) => {
        const updated = {
          ...prev,
          loans: prev.loans.filter((l) => l.id !== id),
        }
        persistGuestData(updated)
        return updated
      })
      return { ok: true }
    }

    try {
      const res = await fetch(`/api/loans/${id}`, { method: 'DELETE' })
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}))
        const errMsg = errBody.message || 'Failed to delete loan record.'
        reportSaveError(errMsg)
        return { ok: false, error: errMsg }
      }
      setData((prev) => ({
        ...prev,
        loans: prev.loans.filter((l) => l.id !== id),
      }))
      return { ok: true }
    } catch (error) {
      console.error('Error deleting loan record:', error)
      const errMsg = 'Network error while deleting loan record.'
      reportSaveError(errMsg)
      return { ok: false, error: errMsg }
    }
  }

  const closeReader = () => {
    setActiveReaderBook(null)
  }

  return (
    <AppContext.Provider
      value={{
        data,
        isLoadingData,
        hasLoadedData,
        loadError,
        saveError,
        clearSaveError,
        refresh,
        addBook,
        updateBook,
        deleteBook,
        addCollection,
        updateCollection,
        deleteCollection,
        addQuote,
        updateQuote,
        markQuoteAsRead,
        resetQuoteReadCount,
        deleteQuote,
        addNote,
        updateNote,
        deleteNote,
        addSession,
        updateSession,
        deleteSession,
        addLoan,
        updateLoan,
        deleteLoan,
        activeReaderBook,
        openReader,
        closeReader,
      }}
    >
      {children}
      {saveError && (
        <div
          role="alert"
          className="fixed bottom-4 right-4 z-[200] max-w-sm bg-red-900 text-white text-xs font-medium px-4 py-3 rounded-xl shadow-xl border border-red-700 flex items-center justify-between gap-3"
        >
          <span>{saveError}</span>
          <button
            type="button"
            onClick={clearSaveError}
            className="text-red-200 hover:text-white font-bold px-1"
            aria-label="Dismiss error"
          >
            ×
          </button>
        </div>
      )}
      {activeReaderBook && (
        <BookReaderModal
          book={activeReaderBook}
          open={!!activeReaderBook}
          onClose={closeReader}
        />
      )}
    </AppContext.Provider>
  )
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used within AppProvider')
  return ctx
}
