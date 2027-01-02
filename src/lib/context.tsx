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
import { precacheDefaultCatalogEpubs } from './offline/epub-cache'
import { clearReadingGoalsMemoryCache } from './reading-goals-cache'
import { formatLocalDateKey } from './reading-streak'
import { hasRealBookRating } from './finish-book'
import { normalizePersonalReview } from './reading-history'
import BookReaderModal from '@/components/reader/BookReaderModal'

export type BookUpdatePayload = Partial<Book> & {
  personalReview?: string | null
}

interface AppContextValue {
  data: AppData
  isLoadingData: boolean
  hasLoadedData: boolean
  loadError: string | null
  saveError: string | null
  clearSaveError: () => void
  refresh: () => Promise<void>
  addBook: (book: Omit<Book, 'id' | 'addedAt'>) => Promise<Book | null>
  updateBook: (id: string, updates: BookUpdatePayload) => Promise<{ ok: boolean; error?: string }>
  rereadBook: (id: string) => Promise<{ ok: boolean; book?: Book; error?: string }>
  deleteBook: (id: string) => Promise<void>
  addCollection: (name: string, description?: string, coverColor?: string) => Promise<Collection | null>
  updateCollection: (id: string, updates: Partial<Collection>) => Promise<void>
  deleteCollection: (id: string) => Promise<void>
  addQuote: (q: Omit<Quote, 'id' | 'createdAt'> & { createdAt?: string }) => Promise<Quote | null>
  updateQuote: (id: string, updates: Partial<Quote>) => Promise<void>
  markQuoteAsRead: (id: string) => Promise<void>
  resetQuoteReadCount: (id: string) => Promise<void>
  deleteQuote: (id: string) => Promise<void>
  addNote: (n: Omit<Note, 'id' | 'createdAt' | 'updatedAt'> & { createdAt?: string }) => Promise<Note | null>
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
  const rereadInFlightRef = useRef<Set<string>>(new Set())
  const requestSeqRef = useRef<number>(0)
  const inFlightRefreshRef = useRef<Promise<void> | null>(null)
  const { currentUser, isAuthenticated, isGuest, isLoading: isAuthLoading } = useAuth()
  const currentUsername = currentUser?.usuario ?? null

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

      if (!isAuthenticated || !currentUsername) {
        if (reqId !== requestSeqRef.current) return
        setData({ books: [], collections: [], quotes: [], notes: [], sessions: [], loans: [] })
        setHasLoadedData(false)
        setIsLoadingData(false)
        return
      }

      // Single consolidated Online-First bootstrap request (replaces 6 parallel API calls)
      const res = await fetch('/api/library', { cache: 'no-store' })

      if (reqId !== requestSeqRef.current) return

      if (!res.ok) {
        setLoadError('Could not load your library data. Please try again.')
        setHasLoadedData(true)
        setIsLoadingData(false)
        return
      }

      const payload = await res.json()

      if (reqId !== requestSeqRef.current) return

      const freshData: AppData = {
        books: payload.books || [],
        collections: payload.collections || [],
        quotes: payload.quotes || [],
        notes: payload.notes || [],
        sessions: payload.sessions || [],
        loans: payload.loans || [],
      }
      setData(freshData)
      // Proactively cache the 2 permanent default EPUB binaries in IndexedDB to avoid repeated downloads
      void precacheDefaultCatalogEpubs()
      setLoadError(null)
      setHasLoadedData(true)
      setIsLoadingData(false)
    } catch (err) {
      if (reqId !== requestSeqRef.current) return
      console.error('Error loading data from server:', err)
      setLoadError('Could not connect to the server. Please check your internet connection.')
      setHasLoadedData(true)
      setIsLoadingData(false)
    }
  }, [currentUsername, isAuthenticated, isGuest, isAuthLoading])

  const refreshDeduped = useCallback(async () => {
    if (inFlightRefreshRef.current) {
      return inFlightRefreshRef.current
    }
    const promise = refresh().finally(() => {
      inFlightRefreshRef.current = null
    })
    inFlightRefreshRef.current = promise
    return promise
  }, [refresh])

  useEffect(() => {
    refreshDeduped()
  }, [refreshDeduped])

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
    updates: BookUpdatePayload
  ): Promise<{ ok: boolean; error?: string }> => {
    if (isGuest) {
      setData((prev) => {
        const nowIso = new Date().toISOString()
        const updated = {
          ...prev,
          books: prev.books.map((b) => {
            if (b.id !== id) return b
            const { personalReview, ...bookFields } = updates
            const nextBook: Book = { ...b, ...bookFields, updatedAt: nowIso }
            const existingCycles = Array.isArray(b.readingCycles) ? [...b.readingCycles] : []
            if (nextBook.status === 'finished' && (b.status !== 'finished' || personalReview !== undefined)) {
              const openIdx = existingCycles.findIndex((c) => !c.finishedAt)
              const ratingVal = hasRealBookRating(nextBook.rating) ? (nextBook.rating as number) : null
              const reviewVal = personalReview !== undefined ? normalizePersonalReview(personalReview) : null
              if (openIdx >= 0) {
                existingCycles[openIdx] = {
                  ...existingCycles[openIdx],
                  finishedAt: nextBook.dateFinished || formatLocalDateKey(new Date()),
                  rating: ratingVal,
                  ...(personalReview !== undefined ? { personalReview: reviewVal } : {}),
                  updatedAt: nowIso,
                }
              } else {
                const maxNum = existingCycles.reduce((m, c) => Math.max(m, c.cycleNumber), 0)
                existingCycles.push({
                  id: `guest-cycle-${Date.now()}`,
                  bookId: b.id,
                  cycleNumber: maxNum + 1,
                  startedAt: nextBook.dateStarted || null,
                  finishedAt: nextBook.dateFinished || formatLocalDateKey(new Date()),
                  rating: ratingVal,
                  personalReview: reviewVal,
                  createdAt: nowIso,
                  updatedAt: nowIso,
                })
              }
              nextBook.readingCycles = existingCycles
            }
            return nextBook
          }),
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
      return { ok: false, error: errMsg }
    }
  }

  const rereadBook = async (
    id: string
  ): Promise<{ ok: boolean; book?: Book; error?: string }> => {
    if (rereadInFlightRef.current.has(id)) {
      return { ok: false, error: 'A new reading cycle is already being started.' }
    }
    rereadInFlightRef.current.add(id)
    try {
      if (typeof window !== 'undefined') {
        try {
          localStorage.removeItem(`epub_cfi_${id}`)
        } catch {
          /* ignore */
        }
      }

      if (isGuest) {
        let createdBook: Book | undefined
        const today = formatLocalDateKey(new Date())
        const nowIso = new Date().toISOString()
        setData((prev) => {
          const updated = {
            ...prev,
            books: prev.books.map((b) => {
              if (b.id !== id) return b
              const existingCycles = Array.isArray(b.readingCycles) ? [...b.readingCycles] : []
              if (b.status === 'reading' || existingCycles.some((c) => !c.finishedAt)) {
                return b
              }
              let maxNum = existingCycles.reduce((m, c) => Math.max(m, c.cycleNumber), 0)
              if (b.status === 'finished' && existingCycles.length === 0) {
                maxNum = 1
                existingCycles.push({
                  id: `guest-cycle-${b.id}-1`,
                  bookId: b.id,
                  cycleNumber: 1,
                  startedAt: b.dateStarted || null,
                  finishedAt: b.dateFinished || today,
                  rating: hasRealBookRating(b.rating) ? (b.rating as number) : null,
                  personalReview: null,
                  createdAt: nowIso,
                  updatedAt: nowIso,
                })
              }
              existingCycles.push({
                id: `guest-cycle-${Date.now()}`,
                bookId: b.id,
                cycleNumber: maxNum + 1,
                startedAt: today,
                finishedAt: null,
                rating: null,
                personalReview: null,
                createdAt: nowIso,
                updatedAt: nowIso,
              })
              createdBook = {
                ...b,
                status: 'reading',
                dateStarted: today,
                dateFinished: null,
                progress: 0,
                lastCfi: null,
                lastOpenedAt: nowIso,
                readingCycles: existingCycles,
                updatedAt: nowIso,
              }
              return createdBook
            }),
          }
          persistGuestData(updated)
          return updated
        })
        return { ok: true, book: createdBook }
      }

      const res = await fetch(`/api/books/${id}/reread`, {
        method: 'POST',
      })
      const result = await res.json().catch(() => ({}))
      if (!res.ok || !result.success || !result.book) {
        const errMsg = result.message || 'Could not start a new reading cycle.'
        reportSaveError(errMsg)
        return { ok: false, error: errMsg }
      }
      const nextBook = result.book as Book
      setData((prev) => ({
        ...prev,
        books: prev.books.map((b) => (b.id === id ? { ...b, ...nextBook } : b)),
      }))
      clearReadingGoalsMemoryCache()
      return { ok: true, book: nextBook }
    } catch (error) {
      console.error('Error starting re-read:', error)
      const errMsg = 'Network error while starting a new reading cycle.'
      reportSaveError(errMsg)
      return { ok: false, error: errMsg }
    } finally {
      rereadInFlightRef.current.delete(id)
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
      } else {
        // Deleting a book cascades MonthlyPlannedBook in PostgreSQL; invalidate goals/plans RAM cache
        clearReadingGoalsMemoryCache()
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

  const addQuote = async (
    q: Omit<Quote, 'id' | 'createdAt'> & { createdAt?: string }
  ): Promise<Quote | null> => {
    if (isGuest) {
      const quote: Quote = {
        ...q,
        id: `guest-quote-${Date.now()}`,
        createdAt: q.createdAt || new Date().toISOString(),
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
      console.error('Error saving quote:', error)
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

  const addNote = async (
    n: Omit<Note, 'id' | 'createdAt' | 'updatedAt'> & { createdAt?: string }
  ): Promise<Note | null> => {
    if (isGuest) {
      const nowIso = new Date().toISOString()
      const note: Note = {
        ...n,
        id: `guest-note-${Date.now()}`,
        createdAt: n.createdAt || nowIso,
        updatedAt: nowIso,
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
      console.error('Error saving note:', error)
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
      const deterministicId = s.clientSessionKey
        ? `guest-session-${s.clientSessionKey}`
        : `guest-session-${Date.now()}`
      const session: ReadingSession = { ...s, id: deterministicId, seconds }
      setData((prev) => {
        const exists = prev.sessions.some((item) => item.id === session.id)
        const sessions = exists
          ? prev.sessions.map((item) => (item.id === session.id ? { ...item, ...session } : item))
          : [session, ...prev.sessions]
        const updated = { ...prev, sessions }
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
        const saved: ReadingSession = result.session
        setData((prev) => {
          const exists = prev.sessions.some((item) => item.id === saved.id)
          return {
            ...prev,
            sessions: exists
              ? prev.sessions.map((item) => (item.id === saved.id ? saved : item))
              : [saved, ...prev.sessions],
          }
        })
        return saved
      }
      reportSaveError(result.message || 'Failed to save reading session.')
      return null
    } catch (error) {
      console.error('Error saving reading session:', error)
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
        rereadBook,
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
