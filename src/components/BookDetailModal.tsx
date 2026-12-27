'use client'

import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X, Star, BookOpen, Heart, Trash2 } from 'lucide-react'
import { useApp } from '@/lib/context'
import { Book } from '@/lib/store'
import NotesList from './NotesList'
import QuotesList from './QuotesList'
import SessionLogger from './SessionLogger'

interface Props {
  book: Book
  onClose: () => void
}

const STATUS_LABELS: Record<Book['status'], string> = {
  reading: 'Reading',
  finished: 'Finished',
  unread: 'To Read',
  abandoned: 'Abandoned',
}

const STATUS_COLORS: Record<Book['status'], string> = {
  reading: 'bg-blue-100 text-blue-700',
  finished: 'bg-green-100 text-green-700',
  unread: 'bg-gray-100 text-gray-600',
  abandoned: 'bg-red-100 text-red-700',
}

type Tab = 'info' | 'notes' | 'quotes' | 'sessions'

export default function BookDetailModal({ book, onClose }: Props) {
  const { updateBook, deleteBook, data, openReader } = useApp()
  const [activeTab, setActiveTab] = useState<Tab>('info')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const collection = data.collections.find((c) => c.id === book.sagaId)
  const quotes = data.quotes.filter((q) => q.bookId === book.id)
  const notes = data.notes.filter((n) => n.bookId === book.id)

  function handleStatusChange(status: Book['status']) {
    const updates: Partial<Book> = { status }
    if (status === 'reading' && !book.dateStarted) {
      updates.dateStarted = new Date().toISOString().slice(0, 10)
    }
    if (status === 'finished') {
      updates.progress = 100
      if (!book.dateFinished) updates.dateFinished = new Date().toISOString().slice(0, 10)
    }
    updateBook(book.id, updates)
  }

  function handleToggleFavorite() {
    updateBook(book.id, { favorite: !book.favorite })
  }

  function handleDelete() {
    deleteBook(book.id)
    onClose()
  }

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: 'info', label: 'Info' },
    { key: 'notes', label: 'Notes', count: notes.length },
    { key: 'quotes', label: 'Quotes', count: quotes.length },
    { key: 'sessions', label: 'Sessions' },
  ]

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 bg-neutral-950/60 backdrop-blur-md flex items-center justify-center z-[100] p-2.5 sm:p-4 animate-fadeIn"
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          className="bg-[#FBF9F7] md:bg-white/95 md:backdrop-blur-2xl rounded-2xl sm:rounded-3xl shadow-[0_25px_60px_-15px_rgba(0,0,0,0.28)] border border-[#EAE4DE] md:border-neutral-200/90 max-w-2xl w-full max-h-[94dvh] sm:max-h-[90vh] flex flex-col overflow-hidden md:ring-1 md:ring-black/5"
          onClick={(e) => e.stopPropagation()}
        >
          {/* MOBILE EDITORIAL HEADER (< md) */}
          <div className="md:hidden p-4 pb-4 border-b border-[#EAE4DE] bg-[#FFFFFF] shrink-0">
            <div className="flex gap-4 items-start">
              {/* Left column: Cover + Continue action directly beneath */}
              <div className="w-[104px] flex-shrink-0 flex flex-col gap-2.5">
                <div className="w-full aspect-[2/3] rounded-xl overflow-hidden bg-[#F6F2EE] border border-[#EAE4DE]/80 shadow-[0_4px_14px_rgba(56,49,43,0.1)]">
                  {book.coverImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={book.coverImage} alt={book.title} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center p-2 text-center bg-[#F6F2EE]">
                      <span className="font-serif text-xs text-[#81766D] line-clamp-3">{book.title}</span>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onClose()
                    openReader(book)
                  }}
                  className="w-full min-h-[42px] px-3 py-2 bg-[#38312B] active:bg-[#2B2520] text-[#FBF9F7] rounded-xl text-[13px] font-medium transition-colors flex items-center justify-center cursor-pointer"
                >
                  Continue
                </button>
              </div>

              {/* Right column: Actions + Editorial Hierarchy (Title > Collection > Author) + Plain Status + Read-only Progress */}
              <div className="flex-1 min-w-0 flex flex-col">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h2 className="font-serif text-[20px] font-semibold text-[#38312B] leading-snug tracking-tight line-clamp-2">
                      {book.title}
                    </h2>
                    {collection && (
                      <p className="text-[14.5px] font-medium text-[#5A5047] mt-1 leading-snug truncate">
                        {collection.name}
                      </p>
                    )}
                    <p className="text-[13px] font-normal text-[#81766D] mt-0.5 truncate">
                      {book.author}
                    </p>
                  </div>

                  <div className="flex items-center gap-0.5 flex-shrink-0 -mr-1 -mt-1">
                    <button
                      type="button"
                      onClick={handleToggleFavorite}
                      aria-label={book.favorite ? 'Remove from favorites' : 'Add to favorites'}
                      className={`min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full transition cursor-pointer ${
                        book.favorite ? 'text-red-500' : 'text-[#A49A91] active:text-[#38312B]'
                      }`}
                    >
                      <Heart size={17} fill={book.favorite ? 'currentColor' : 'none'} />
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      aria-label="Close"
                      className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[#A49A91] active:text-[#38312B] transition cursor-pointer"
                    >
                      <X size={18} />
                    </button>
                  </div>
                </div>

                {/* Plain text status (no pill, no border, no button look) */}
                <p className="text-[13px] font-medium text-[#38312B] mt-3">
                  {STATUS_LABELS[book.status]}
                </p>

                {/* Read-only reading progress (no pencil, no manual edit) */}
                {book.status === 'reading' && (
                  <div className="mt-2.5 space-y-1.5">
                    <div className="flex items-center gap-2.5">
                      <div className="flex-1 bg-[#EAE4DE] rounded-full h-1.5 overflow-hidden">
                        <div
                          className="h-full bg-[#38312B] rounded-full transition-all"
                          style={{ width: `${book.progress}%` }}
                        />
                      </div>
                      <span className="text-[12.5px] font-medium text-[#38312B] tabular-nums flex-shrink-0">
                        {book.progress}%
                      </span>
                    </div>
                  </div>
                )}

                {/* Rating (when finished) */}
                {book.status === 'finished' && (
                  <div className="flex items-center gap-1 mt-2.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        type="button"
                        key={star}
                        onClick={() => updateBook(book.id, { rating: star })}
                        aria-label={`Rate ${star} out of 5`}
                        className={`p-0.5 transition cursor-pointer ${
                          (book.rating || 0) >= star ? 'text-[#38312B]' : 'text-[#DDD5CC]'
                        }`}
                      >
                        <Star size={14} fill="currentColor" />
                      </button>
                    ))}
                    <span className="text-[11.5px] text-[#81766D] ml-1">
                      {book.rating ? `${book.rating}/5` : 'Not rated'}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* DESKTOP HEADER (>= md) — Preserved */}
          <div className="hidden md:flex gap-5 p-6 pb-5 border-b border-neutral-100 bg-neutral-50/40 shrink-0">
            <div className="book-spine-effect flex-shrink-0 w-24 h-36 rounded-lg overflow-hidden bg-neutral-100 shadow-md">
              {book.coverImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={book.coverImage} alt={book.title} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-3xl">📖</div>
              )}
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-xl font-bold text-neutral-900 leading-tight tracking-tight line-clamp-2">{book.title}</h2>
                  <p className="text-xs text-neutral-500 mt-0.5 font-medium truncate">by <span className="text-neutral-800 font-semibold">{book.author}</span></p>
                  {collection && (
                    <span className="inline-block text-[10px] font-semibold bg-neutral-100 text-neutral-600 px-2 py-0.5 rounded-full mt-1 border border-neutral-200/60 truncate max-w-[180px]">
                      {collection.name}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleFavorite}
                    aria-label={book.favorite ? 'Remove from favorites' : 'Add to favorites'}
                    className={`p-1.5 rounded-full transition cursor-pointer ${book.favorite ? 'text-red-500' : 'text-gray-300 hover:text-gray-500'}`}
                  >
                    <Heart size={16} fill={book.favorite ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close"
                    className="p-1.5 rounded-full text-gray-400 hover:text-gray-700 transition cursor-pointer"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              {/* Status */}
              <div className="flex flex-wrap gap-2 mt-3">
                {(Object.keys(STATUS_LABELS) as Book['status'][]).map((s) => (
                  <button
                    type="button"
                    key={s}
                    onClick={() => handleStatusChange(s)}
                    className={`text-xs font-medium px-2.5 py-1 rounded-full transition cursor-pointer ${
                      book.status === s
                        ? STATUS_COLORS[s] + ' ring-2 ring-offset-1 ring-current'
                        : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                    }`}
                  >
                    {STATUS_LABELS[s]}
                  </button>
                ))}
              </div>

              {/* Read-only Progress */}
              {book.status === 'reading' && (
                <div className="mt-3">
                  <div className="flex items-center gap-2">
                    <div className="flex-1 bg-gray-200 rounded-full h-2">
                      <div
                        className="h-full bg-gray-800 rounded-full transition-all"
                        style={{ width: `${book.progress}%` }}
                      />
                    </div>
                    <span className="text-xs text-gray-600 font-medium tabular-nums">
                      {book.progress}%
                    </span>
                  </div>
                </div>
              )}

              {/* Rating */}
              {book.status === 'finished' && (
                <div className="flex items-center gap-1 mt-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      type="button"
                      key={star}
                      onClick={() => updateBook(book.id, { rating: star })}
                      className={`transition cursor-pointer ${(book.rating || 0) >= star ? 'text-neutral-900' : 'text-neutral-200 hover:text-neutral-400'}`}
                    >
                      <Star size={14} fill="currentColor" />
                    </button>
                  ))}
                  <span className="text-[11px] text-gray-400 ml-1">
                    {book.rating ? `${book.rating}/5` : 'Not rated'}
                  </span>
                </div>
              )}

              {/* Action: Open Reader */}
              <div className="mt-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose()
                    openReader(book)
                  }}
                  className="flex items-center gap-2 px-4 py-2 bg-neutral-900 hover:bg-neutral-800 text-white rounded-xl text-xs font-semibold shadow-sm hover:shadow-md hover:scale-[1.02] active:scale-[0.98] transition-all cursor-pointer"
                >
                  <BookOpen size={13} />
                  <span>{book.progress > 0 ? 'Continue' : 'Read book'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* MOBILE INTERNAL NAVIGATION (< md): Uniform 4-column tabs, subtle dot on Quotes only */}
          <div className="md:hidden grid grid-cols-4 border-b border-[#EAE4DE] bg-[#FFFFFF] px-2 shrink-0">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.key
              const showQuoteDot = tab.key === 'quotes' && quotes.length > 0
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`relative min-h-[44px] flex items-center justify-center text-[13px] border-b-2 transition-colors -mb-px cursor-pointer ${
                    isActive
                      ? 'border-[#38312B] text-[#38312B] font-semibold'
                      : 'border-transparent text-[#81766D] font-normal active:text-[#38312B]'
                  }`}
                >
                  <span className="relative inline-flex items-center">
                    {tab.label}
                    {showQuoteDot && (
                      <span
                        aria-label="Has saved quotes"
                        className="absolute -top-0.5 -right-2.5 w-1.5 h-1.5 rounded-full bg-[#38312B]"
                      />
                    )}
                  </span>
                </button>
              )
            })}
          </div>

          {/* DESKTOP TABS (>= md) — Preserved */}
          <div className="hidden md:flex border-b border-neutral-100 px-6 gap-2 pt-2 bg-neutral-50/20 overflow-x-auto no-scrollbar shrink-0">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-all -mb-px cursor-pointer shrink-0 ${
                  activeTab === tab.key
                    ? 'border-neutral-900 text-neutral-900'
                    : 'border-transparent text-neutral-400 hover:text-neutral-700'
                }`}
              >
                {tab.label}
                {tab.count !== undefined && tab.count > 0 && (
                  <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full ${
                    activeTab === tab.key ? 'bg-neutral-900 text-white' : 'bg-neutral-100 text-neutral-500'
                  }`}>
                    {tab.count}
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* Tab content */}
          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
            {activeTab === 'info' && (
              <div className="space-y-4">
                {book.description && (
                  <div>
                    <h3 className="text-[11px] md:text-xs font-semibold text-[#81766D] md:text-gray-500 uppercase tracking-wide mb-1.5">
                      Synopsis
                    </h3>
                    <p className="text-[14px] text-[#38312B]/90 md:text-gray-700 leading-relaxed">
                      {book.description}
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  {book.pages > 0 && (
                    <div className="bg-[#FFFFFF] md:bg-gray-50 border border-[#EAE4DE]/80 md:border-transparent rounded-xl p-3">
                      <p className="text-xs text-[#81766D] md:text-gray-500">Pages</p>
                      <p className="font-semibold text-[#38312B] md:text-gray-900">{book.pages}</p>
                    </div>
                  )}
                  {book.format && (
                    <div className="bg-[#FFFFFF] md:bg-gray-50 border border-[#EAE4DE]/80 md:border-transparent rounded-xl p-3">
                      <p className="text-xs text-[#81766D] md:text-gray-500">Format</p>
                      <p className="font-semibold text-[#38312B] md:text-gray-900 capitalize">{book.format}</p>
                    </div>
                  )}
                  {book.dateStarted && (
                    <div className="bg-[#FFFFFF] md:bg-gray-50 border border-[#EAE4DE]/80 md:border-transparent rounded-xl p-3">
                      <p className="text-xs text-[#81766D] md:text-gray-500">Started</p>
                      <p className="font-semibold text-[#38312B] md:text-gray-900">{book.dateStarted}</p>
                    </div>
                  )}
                  {book.dateFinished && (
                    <div className="bg-[#FFFFFF] md:bg-gray-50 border border-[#EAE4DE]/80 md:border-transparent rounded-xl p-3">
                      <p className="text-xs text-[#81766D] md:text-gray-500">Finished</p>
                      <p className="font-semibold text-[#38312B] md:text-gray-900">{book.dateFinished}</p>
                    </div>
                  )}
                  {book.publisher && (
                    <div className="bg-[#FFFFFF] md:bg-gray-50 border border-[#EAE4DE]/80 md:border-transparent rounded-xl p-3 col-span-2">
                      <p className="text-xs text-[#81766D] md:text-gray-500">Publisher</p>
                      <p className="font-semibold text-[#38312B] md:text-gray-900">{book.publisher}</p>
                    </div>
                  )}
                  {book.isbn && (
                    <div className="bg-[#FFFFFF] md:bg-gray-50 border border-[#EAE4DE]/80 md:border-transparent rounded-xl p-3 col-span-2">
                      <p className="text-xs text-[#81766D] md:text-gray-500">ISBN</p>
                      <p className="font-medium text-[#38312B]/90 md:text-gray-700 text-sm">{book.isbn}</p>
                    </div>
                  )}
                </div>

                {book.tags && book.tags.length > 0 && (
                  <div>
                    <h3 className="text-[11px] md:text-xs font-semibold text-[#81766D] md:text-gray-500 uppercase tracking-wide mb-1.5">
                      Tags
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {book.tags.map((tag) => (
                        <span key={tag} className="text-xs bg-[#F6F2EE] md:bg-gray-100 text-[#81766D] md:text-gray-600 px-2.5 py-1 rounded-full">
                          #{tag}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* MOBILE (< md): Discreet descriptive digital-book info block without redundant Open reader button */}
                <div className="md:hidden pt-3 border-t border-[#EAE4DE]">
                  <p className="text-[13px] font-medium text-[#38312B]">
                    {book.fileUrl || book.filePath
                      ? `Digital book (${book.format?.toUpperCase() || 'EBOOK'})`
                      : 'No file attached'}
                  </p>
                  <p className="text-[12.5px] text-[#81766D] mt-0.5 leading-relaxed">
                    {book.fileUrl || book.filePath
                      ? 'Available for full-screen reading with automatic progress sync.'
                      : 'Use Continue to open the reader and attach an .epub or .pdf file.'}
                  </p>
                </div>

                {/* DESKTOP (>= md): Preserved digital book block */}
                <div className="hidden md:flex bg-gray-50 border border-gray-100 rounded-xl p-4 items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-gray-900">
                      {book.fileUrl || book.filePath ? `Digital book (${book.format?.toUpperCase() || 'EBOOK'})` : 'No file attached'}
                    </p>
                    <p className="text-[11px] text-gray-500">
                      {book.fileUrl || book.filePath
                        ? 'You can read this book full screen and save your progress.'
                        : 'Open the reader to select and upload an .epub or .pdf file.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose()
                      openReader(book)
                    }}
                    className="flex items-center gap-2 bg-gray-900 hover:bg-gray-800 text-white text-xs font-semibold px-4 py-2 rounded-xl transition cursor-pointer"
                  >
                    <BookOpen size={14} />
                    <span>Open reader</span>
                  </button>
                </div>

                {/* Delete */}
                <div className="pt-4 border-t border-[#EAE4DE] md:border-gray-100">
                  {!confirmDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="flex items-center gap-1.5 text-red-600 md:text-red-500 hover:text-red-700 text-sm transition cursor-pointer"
                    >
                      <Trash2 size={14} />
                      Delete book
                    </button>
                  ) : (
                    <div className="flex items-center gap-3">
                      <span className="text-sm text-red-600 font-medium">Are you sure?</span>
                      <button
                        type="button"
                        onClick={handleDelete}
                        className="bg-red-500 text-white text-xs px-3 py-1.5 rounded-lg hover:bg-red-600 transition cursor-pointer"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="text-xs text-[#81766D] md:text-gray-500 hover:text-gray-700 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'notes' && <NotesList bookId={book.id} />}
            {activeTab === 'quotes' && <QuotesList bookId={book.id} />}
            {activeTab === 'sessions' && <SessionLogger bookId={book.id} />}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  )
}
