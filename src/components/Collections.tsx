'use client'

import { useState, useMemo, useRef, useEffect, useCallback } from 'react'
import Image from 'next/image'
import { motion } from 'framer-motion'
import {
  FolderPlus,
  BookOpen,
  Plus,
  SlidersHorizontal,
  ArrowLeft,
  ChevronRight,
  Check,
  ArrowUp,
  ArrowDown,
  AlertCircle,
} from 'lucide-react'
import SearchInput from './ui/SearchInput'
import BookDetailModal from './BookDetailModal'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth-context'
import type { Book, Collection } from '@/lib/store'
import {
  filterAndSortCollections,
  getBooksForCollection,
  getCollectionAuthorsLabel,
  type CollectionSortDirection,
  type CollectionSortField,
} from '@/lib/collections'
import { resolveAsyncViewState } from '@/lib/ui-state'

interface CollectionsProps {
  embeddedInTabs?: boolean
}

const SORT_OPTIONS: { label: string; value: CollectionSortField }[] = [
  { label: 'Name', value: 'name' },
  { label: 'Date created', value: 'added' },
  { label: 'Books count', value: 'books' },
  { label: 'Author', value: 'author' },
]

export default function Collections({ embeddedInTabs = false }: CollectionsProps) {
  const { data, isLoadingData, hasLoadedData, loadError, refresh, addCollection } = useApp()
  const { isAuthenticated } = useAuth()

  const [search, setSearch] = useState('')
  const [sortField, setSortField] = useState<CollectionSortField>('name')
  const [sortDir, setSortDir] = useState<CollectionSortDirection>('asc')
  const [filterOpen, setFilterOpen] = useState(false)
  const filterPopoverRef = useRef<HTMLDivElement>(null)

  const [newColName, setNewColName] = useState('')
  const [showAdd, setShowAdd] = useState(false)

  // Dedicated collection detail state (preserves list search & sort when navigating back)
  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(null)
  const [remoteBooks, setRemoteBooks] = useState<Book[] | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailLoaded, setDetailLoaded] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const detailReqSeqRef = useRef<number>(0)
  const [selectedBook, setSelectedBook] = useState<Book | null>(null)

  const books = data.books
  const collections = data.collections
  const organizedCount = books.filter((b) => b.sagaId).length

  const activeCollection: Collection | null = useMemo(
    () => (activeCollectionId ? collections.find((c) => c.id === activeCollectionId) ?? null : null),
    [activeCollectionId, collections]
  )

  // Close filter popover on outside click or Escape
  useEffect(() => {
    if (!filterOpen) return
    const handleOutside = (e: MouseEvent) => {
      if (filterPopoverRef.current && !filterPopoverRef.current.contains(e.target as Node)) {
        setFilterOpen(false)
      }
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFilterOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [filterOpen])

  const fetchCollectionDetail = useCallback(
    async (collectionId: string) => {
      if (!isAuthenticated) {
        setRemoteBooks(null)
        setDetailLoading(false)
        setDetailLoaded(true)
        setDetailError(null)
        return
      }

      const reqId = ++detailReqSeqRef.current
      setDetailLoading(true)
      setDetailError(null)

      try {
        const res = await fetch(`/api/collections/${encodeURIComponent(collectionId)}`, {
          cache: 'no-store',
        })
        if (reqId !== detailReqSeqRef.current) return
        if (!res.ok) {
          setDetailError('Could not load books for this collection.')
          setDetailLoaded(true)
          setDetailLoading(false)
          return
        }
        const payload = await res.json()
        if (reqId !== detailReqSeqRef.current) return
        if (payload?.success && Array.isArray(payload.books)) {
          setRemoteBooks(payload.books as Book[])
          setDetailError(null)
        } else {
          setDetailError('Could not load books for this collection.')
        }
      } catch {
        if (reqId !== detailReqSeqRef.current) return
        setDetailError('Network error while loading collection books.')
      } finally {
        if (reqId === detailReqSeqRef.current) {
          setDetailLoaded(true)
          setDetailLoading(false)
        }
      }
    },
    [isAuthenticated]
  )

  // Verify & sync books for the opened collection via secure GET /api/collections/[id]
  useEffect(() => {
    if (!activeCollectionId) {
      detailReqSeqRef.current += 1
      setRemoteBooks(null)
      setDetailLoading(false)
      setDetailLoaded(false)
      setDetailError(null)
      return
    }
    fetchCollectionDetail(activeCollectionId)
  }, [activeCollectionId, fetchCollectionDetail])

  const handleCreateCollection = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newColName.trim()) return
    addCollection(newColName.trim())
    setNewColName('')
    setShowAdd(false)
  }

  const handleOpenCollection = (col: Collection) => {
    setFilterOpen(false)
    setRemoteBooks(null)
    setActiveCollectionId(col.id)
  }

  const handleBackToCollections = () => {
    setActiveCollectionId(null)
    setRemoteBooks(null)
    setSelectedBook(null)
  }

  const filteredAndSortedCollections = useMemo(
    () => filterAndSortCollections(collections, books, { search, sortField, sortDir }),
    [collections, books, search, sortField, sortDir]
  )

  // Dedicated Collection Detail View
  if (activeCollection) {
    const contextBooks = getBooksForCollection(books, activeCollection.id)
    // Prefer context books so live edits (progress/status/delete/collection change) reflect immediately;
    // use server-verified remoteBooks if context hasn't populated yet.
    const collectionBooks = contextBooks.length > 0 || !remoteBooks ? contextBooks : remoteBooks
    const detailViewState = resolveAsyncViewState({
      isLoading: isLoadingData || detailLoading,
      hasLoaded: hasLoadedData && (!isAuthenticated || detailLoaded || contextBooks.length > 0),
      error: detailError || loadError,
      itemCount: collectionBooks.length,
    })

    return (
      <section className="py-1 md:py-4 px-0 md:px-2 max-w-4xl mx-auto space-y-5">
        <header className="space-y-3">
          <button
            type="button"
            onClick={handleBackToCollections}
            className="inline-flex items-center gap-1.5 min-h-[40px] -ml-1.5 px-1.5 text-[13.5px] font-medium text-[#81766D] hover:text-[#38312B] md:text-neutral-500 md:hover:text-neutral-900 transition-colors cursor-pointer"
          >
            <ArrowLeft size={16} className="stroke-[1.9]" />
            <span>Collections</span>
          </button>

          <div>
            <h1 className="font-serif md:font-sans text-[28px] md:text-2xl font-semibold md:font-bold text-[#38312B] md:text-neutral-900 leading-[1.15] tracking-tight">
              {activeCollection.name}
            </h1>
            {detailViewState !== 'loading' && (
              <p className="text-[#81766D] md:text-neutral-500 text-[14px] md:text-[13px] mt-1 tabular-nums">
                {collectionBooks.length} {collectionBooks.length === 1 ? 'book' : 'books'}
              </p>
            )}
          </div>
        </header>

        {detailViewState === 'loading' ? (
          <div className="py-14 flex flex-col items-center justify-center gap-2.5">
            <div className="w-6 h-6 border-2 border-[#38312B] md:border-neutral-800 border-t-transparent rounded-full animate-spin" />
            <p className="text-xs text-[#81766D] md:text-neutral-500">Loading books…</p>
          </div>
        ) : detailViewState === 'error' ? (
          <div className="text-center py-12 px-4 border-t border-[#EAE4DE] md:border md:border-neutral-200 md:rounded-2xl">
            <AlertCircle size={22} className="text-[#8A2C2C] mx-auto mb-2 stroke-[1.7]" />
            <p className="text-sm font-medium text-[#38312B] md:text-neutral-900">
              {detailError || loadError || 'Could not load this collection.'}
            </p>
            <button
              type="button"
              onClick={() => fetchCollectionDetail(activeCollection.id)}
              className="mt-4 min-h-[40px] px-4 py-2 rounded-xl bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white text-xs font-medium cursor-pointer"
            >
              Try again
            </button>
          </div>
        ) : detailViewState === 'empty' ? (
          <div className="text-center py-12 px-4 border-t border-[#EAE4DE] md:border md:border-dashed md:border-neutral-200 md:rounded-2xl md:bg-neutral-50/50">
            <BookOpen size={24} className="text-[#A49A91] mx-auto mb-2.5 stroke-[1.6]" />
            <h2 className="font-serif md:font-sans text-[17px] font-semibold text-[#38312B] md:text-neutral-900">
              No books in this collection
            </h2>
            <p className="text-[13.5px] text-[#81766D] md:text-neutral-500 max-w-xs mx-auto mt-1 leading-relaxed">
              Assign books to <span className="text-[#38312B] font-medium">{activeCollection.name}</span> from any book&apos;s details.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#EAE4DE] md:divide-y-0 md:grid md:grid-cols-2 md:gap-4">
            {collectionBooks.map((book) => {
              const validCover = book.coverImage && book.coverImage.trim() !== '' ? book.coverImage : null
              const statusLabel =
                book.status === 'finished'
                  ? 'Finished'
                  : book.status === 'reading'
                  ? book.progress > 0
                    ? `Reading · ${book.progress}%`
                    : 'Reading'
                  : 'Want to read'

              return (
                <button
                  key={book.id}
                  type="button"
                  onClick={() => setSelectedBook(book)}
                  className="w-full py-4 md:p-4 md:bg-white md:hover:bg-neutral-50 md:border md:border-neutral-200/80 md:rounded-2xl md:shadow-2xs flex items-center gap-4 text-left cursor-pointer active:opacity-80 transition-all group"
                >
                  <div className="relative w-14 h-[84px] rounded-md overflow-hidden bg-[#F6F2EE] md:bg-neutral-100 shrink-0 shadow-[0_3px_10px_rgba(56,49,43,0.12)]">
                    {validCover ? (
                      <Image
                        src={validCover}
                        alt={book.title}
                        fill
                        sizes="64px"
                        className="object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[#A49A91]">
                        <BookOpen size={16} />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <h2 className="font-serif md:font-sans text-[18px] md:text-[15.5px] font-semibold text-[#38312B] md:text-neutral-900 leading-snug truncate group-hover:underline decoration-[#C4BBB2]">
                      {book.title}
                    </h2>
                    {book.author && (
                      <p className="text-[13.5px] text-[#81766D] md:text-neutral-500 truncate mt-0.5">
                        {book.author}
                      </p>
                    )}
                    <p className="text-[12px] text-[#A49A91] md:text-neutral-400 mt-1 tabular-nums">
                      {statusLabel}
                    </p>
                  </div>
                </button>
              )
            })}
          </div>
        )}

        {selectedBook && (
          <BookDetailModal
            book={books.find((b) => b.id === selectedBook.id) || selectedBook}
            onClose={() => setSelectedBook(null)}
          />
        )}
      </section>
    )
  }

  const isNonDefaultSort = sortField !== 'name' || sortDir !== 'asc'
  const listViewState = resolveAsyncViewState({
    isLoading: isLoadingData,
    hasLoaded: hasLoadedData,
    error: loadError,
    itemCount: filteredAndSortedCollections.length,
  })

  return (
    <section className="py-1 md:py-4 px-0 md:px-2 max-w-4xl mx-auto space-y-4 md:space-y-5">
      <header className="space-y-3.5">
        {/* Compact metadata bar on mobile when embedded in Tabs; full editorial title on standalone or desktop */}
        <div className="flex items-center justify-between gap-3">
          {embeddedInTabs ? (
            <>
              <div className="md:hidden flex items-baseline gap-2 min-w-0">
                <span className="text-[13.5px] font-semibold text-[#38312B]">
                  {collections.length} {collections.length === 1 ? 'collection' : 'collections'}
                </span>
                <span className="text-xs text-[#A49A91]">
                  · {organizedCount} {organizedCount === 1 ? 'book' : 'books'}
                </span>
              </div>
              <div className="hidden md:block">
                <div className="flex items-center gap-2">
                  <h2 className="text-2xl font-bold text-neutral-900 tracking-tight">Collections</h2>
                  <span className="text-xs font-semibold bg-neutral-900/5 text-neutral-700 px-2.5 py-0.5 rounded-full border border-neutral-200/60">
                    {collections.length}
                  </span>
                </div>
                <p className="text-neutral-500 text-[13px] mt-0.5">
                  {organizedCount} {organizedCount === 1 ? 'book' : 'books'} organized
                </p>
              </div>
            </>
          ) : (
            <div>
              <div className="flex items-baseline md:items-center gap-2">
                <h1 className="font-serif md:font-sans text-[28px] md:text-2xl font-semibold md:font-bold text-[#38312B] md:text-neutral-900 leading-[1.15] tracking-tight">
                  Collections
                </h1>
                <span className="text-[13px] md:text-xs font-medium text-[#81766D] md:text-neutral-700 md:bg-neutral-900/5 md:px-2.5 md:py-0.5 md:rounded-full md:border md:border-neutral-200/60 tabular-nums">
                  ({collections.length})
                </span>
              </div>
              <p className="text-[#81766D] md:text-neutral-500 text-[14px] md:text-[13px] mt-1 md:mt-0.5 leading-snug">
                {organizedCount} {organizedCount === 1 ? 'book' : 'books'} organized
              </p>
            </div>
          )}

          {/* Discreet inline + New on mobile; standard button on desktop */}
          <button
            type="button"
            onClick={() => setShowAdd(!showAdd)}
            className="min-h-[40px] flex items-center gap-1 text-[#38312B] md:bg-neutral-900 md:hover:bg-neutral-800 md:text-white px-2 md:px-4 py-1.5 md:py-2 rounded-xl text-[13px] font-medium md:font-semibold transition-colors cursor-pointer flex-shrink-0"
          >
            <Plus size={15} className="md:hidden text-[#81766D]" />
            <FolderPlus size={15} className="hidden md:inline" />
            <span>New</span>
          </button>
        </div>

        {/* Single-row Search + compact Sliders filter popover */}
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search collections…"
            />
          </div>

          <div className="relative shrink-0" ref={filterPopoverRef}>
            <button
              type="button"
              onClick={() => setFilterOpen((o) => !o)}
              aria-label="Sort and filter collections"
              aria-expanded={filterOpen}
              aria-haspopup="menu"
              className={`relative w-[42px] h-[42px] flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                filterOpen || isNonDefaultSort
                  ? 'bg-[#EFE9E2] md:bg-neutral-100 border-[#D8CFC6] md:border-neutral-300 text-[#38312B] md:text-neutral-900'
                  : 'bg-[#F4EFEA]/70 md:bg-white border-[#EAE4DE]/80 md:border-neutral-200/90 text-[#81766D] md:text-neutral-600 hover:bg-[#EFE9E2] md:hover:bg-neutral-50'
              }`}
            >
              <SlidersHorizontal size={16} className="stroke-[1.8]" />
              {isNonDefaultSort && (
                <span
                  aria-hidden="true"
                  className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-[#38312B] md:bg-neutral-900"
                />
              )}
            </button>

            {filterOpen && (
              <div
                role="menu"
                aria-label="Sort options"
                className="absolute right-0 top-full mt-2 w-56 bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200/90 rounded-2xl shadow-[0_12px_32px_rgba(56,49,43,0.12)] p-2 z-40 animate-fadeIn"
              >
                <div className="px-2.5 pt-1 pb-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#A49A91] md:text-neutral-400">
                    Sort by
                  </p>
                </div>

                <div className="space-y-0.5">
                  {SORT_OPTIONS.map((opt) => {
                    const active = sortField === opt.value
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          setSortField(opt.value)
                          setFilterOpen(false)
                        }}
                        className={`w-full min-h-[38px] px-2.5 py-1.5 rounded-xl text-[13.5px] flex items-center justify-between transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#F4EFEA] md:bg-neutral-100 text-[#38312B] md:text-neutral-900 font-semibold'
                            : 'text-[#81766D] md:text-neutral-600 hover:bg-[#FAF7F4] md:hover:bg-neutral-50 font-normal'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {active && <Check size={14} className="text-[#38312B] md:text-neutral-900" />}
                      </button>
                    )
                  })}
                </div>

                <div className="my-2 border-t border-[#F0EAE4] md:border-neutral-100" />

                <div className="px-2.5 pb-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#A49A91] md:text-neutral-400">
                    Order
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-1.5 px-1 pb-1">
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={sortDir === 'asc'}
                    onClick={() => {
                      setSortDir('asc')
                      setFilterOpen(false)
                    }}
                    className={`min-h-[36px] px-2.5 rounded-xl text-[12.5px] flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                      sortDir === 'asc'
                        ? 'bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white font-medium'
                        : 'bg-[#F4EFEA]/70 md:bg-neutral-100 text-[#81766D] md:text-neutral-600 hover:bg-[#EFE9E2]'
                    }`}
                  >
                    <ArrowUp size={13} />
                    <span>Ascending</span>
                  </button>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={sortDir === 'desc'}
                    onClick={() => {
                      setSortDir('desc')
                      setFilterOpen(false)
                    }}
                    className={`min-h-[36px] px-2.5 rounded-xl text-[12.5px] flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                      sortDir === 'desc'
                        ? 'bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white font-medium'
                        : 'bg-[#F4EFEA]/70 md:bg-neutral-100 text-[#81766D] md:text-neutral-600 hover:bg-[#EFE9E2]'
                    }`}
                  >
                    <ArrowDown size={13} />
                    <span>Descending</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {showAdd && (
        <form
          onSubmit={handleCreateCollection}
          className="py-3 md:p-4 md:bg-white md:rounded-2xl border-y md:border border-[#EAE4DE] md:border-neutral-200/90 md:shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 animate-fadeIn"
        >
          <input
            type="text"
            required
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
            placeholder="Name of the new series or collection..."
            className="flex-1 min-h-[42px] px-3.5 py-2 bg-white md:bg-neutral-50 border border-[#EAE4DE] md:border-neutral-200/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400 text-[#38312B] md:text-neutral-800"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 sm:flex-none min-h-[42px] px-5 py-2 bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white rounded-xl text-sm font-medium md:font-semibold transition cursor-pointer"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="min-h-[42px] px-4 py-2 text-[#81766D] md:text-neutral-600 rounded-xl text-sm font-medium transition cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {listViewState === 'loading' ? (
        <div className="py-14 flex flex-col items-center justify-center gap-2.5">
          <div className="w-6 h-6 border-2 border-[#38312B] md:border-neutral-800 border-t-transparent rounded-full animate-spin" />
          <p className="text-xs text-[#81766D] md:text-neutral-500">Loading collections…</p>
        </div>
      ) : listViewState === 'error' ? (
        <div className="text-center py-12 px-4 md:bg-neutral-50/60 md:rounded-3xl md:border md:border-neutral-200">
          <AlertCircle size={22} className="text-[#8A2C2C] mx-auto mb-2 stroke-[1.7]" />
          <h3 className="font-serif md:font-sans text-base font-semibold text-[#38312B] md:text-neutral-900">
            Could not load collections
          </h3>
          <p className="text-[13px] text-[#81766D] md:text-neutral-500 max-w-sm mx-auto mt-1 mb-4 leading-relaxed">
            {loadError}
          </p>
          <button
            type="button"
            onClick={() => refresh()}
            className="min-h-[40px] inline-flex items-center px-4 py-2 bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white rounded-xl text-xs font-medium transition cursor-pointer"
          >
            Try again
          </button>
        </div>
      ) : listViewState === 'empty' ? (
        <div className="text-center py-10 px-4 md:bg-neutral-50/60 md:rounded-3xl md:border md:border-dashed md:border-neutral-200">
          <BookOpen size={24} className="text-[#A49A91] md:text-amber-700 mx-auto mb-2.5 stroke-[1.6]" />
          <h3 className="font-serif md:font-sans text-base font-semibold md:font-bold text-[#38312B] md:text-neutral-900">
            {search.trim() ? 'No matching collections' : 'No collections created'}
          </h3>
          <p className="text-[13px] text-[#81766D] md:text-neutral-500 max-w-sm mx-auto mt-1 mb-4 leading-relaxed">
            {search.trim()
              ? 'Try a different collection name or author.'
              : 'Create collections or series to organize your books by themes or sagas.'}
          </p>
          {!search.trim() && (
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white rounded-xl text-sm font-medium transition cursor-pointer"
            >
              <FolderPlus size={15} />
              <span>Create my first collection</span>
            </button>
          )}
        </div>
      ) : (
        /* Mobile: clean light editorial rows with subtle dividers; Desktop (md+): interactive cards */
        <div className="divide-y divide-[#EAE4DE] md:divide-y-0 md:space-y-3">
          {filteredAndSortedCollections.map((col) => {
            const colBooks = getBooksForCollection(books, col.id)
            const authorsLabel = getCollectionAuthorsLabel(colBooks)
            const primaryBook = colBooks.find((b) => b.coverImage && b.coverImage.trim() !== '') || colBooks[0]
            const coverSrc =
              primaryBook?.coverImage && primaryBook.coverImage.trim() !== ''
                ? primaryBook.coverImage
                : null

            return (
              <motion.div
                key={col.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
              >
                <button
                  type="button"
                  onClick={() => handleOpenCollection(col)}
                  className="w-full text-left py-4 md:p-4 bg-transparent md:bg-white md:hover:bg-neutral-50 md:rounded-2xl md:border md:border-neutral-200/80 md:shadow-2xs md:hover:shadow-sm transition-all duration-150 flex items-center gap-4 cursor-pointer active:opacity-80 group"
                >
                  {/* Representative Cover (consistent 2:3 ratio) */}
                  <div className="relative w-14 h-[84px] md:w-16 md:h-24 rounded-md overflow-hidden shrink-0 bg-[#F6F2EE] md:bg-neutral-100 shadow-[0_3px_10px_rgba(56,49,43,0.12)] md:shadow-sm">
                    {coverSrc ? (
                      <Image
                        src={coverSrc}
                        alt={col.name}
                        fill
                        sizes="72px"
                        className="object-cover"
                      />
                    ) : (
                      <div className="w-full h-full border border-dashed border-[#D8CFC6] md:border-neutral-300 rounded-md flex items-center justify-center text-[#A49A91]">
                        <BookOpen size={16} className="stroke-[1.6]" />
                      </div>
                    )}
                  </div>

                  {/* Vertically centered editorial text block + right-aligned book count */}
                  <div className="flex-1 min-w-0 flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h2 className="font-serif md:font-sans text-[18px] md:text-base font-semibold md:font-bold text-[#38312B] md:text-neutral-900 tracking-tight leading-snug line-clamp-2 group-hover:underline decoration-[#C4BBB2]">
                        {col.name}
                      </h2>
                      {authorsLabel && (
                        <p className="text-[13.5px] text-[#81766D] md:text-neutral-500 mt-0.5 truncate">
                          {authorsLabel}
                        </p>
                      )}
                    </div>

                    <div className="shrink-0 flex items-center gap-1 text-[12.5px] text-[#81766D] md:text-neutral-500 tabular-nums">
                      <span>
                        {colBooks.length} {colBooks.length === 1 ? 'book' : 'books'}
                      </span>
                      <ChevronRight size={15} className="text-[#C4BBB2] md:text-neutral-400" />
                    </div>
                  </div>
                </button>
              </motion.div>
            )
          })}
        </div>
      )}
    </section>
  )
}
