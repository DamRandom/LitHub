'use client'

import Link from 'next/link'
import { motion } from 'framer-motion'
import { useApp } from '@/lib/context'
import { useState } from 'react'
import { Plus, BookOpen, Clock, ChevronRight } from 'lucide-react'
import BookDetailModal from './BookDetailModal'
import AddBookModal from './AddBookModal'
import { Book } from '@/lib/store'
import { getOtherBooksInProgress, getReadingBooksSorted } from '@/lib/reading-list'

export default function ContinueReading() {
  const { data, openReader, isLoadingData } = useApp()
  const [selectedBook, setSelectedBook] = useState<Book | null>(null)
  const [addOpen, setAddOpen] = useState(false)

  const sortedReadingBooks = getReadingBooksSorted(data.books)
  const featuredBook = sortedReadingBooks[0] || null
  const {
    visibleBooks: visibleOtherBooks,
    hasMore: hasMoreOtherBooks,
  } = getOtherBooksInProgress(data.books, featuredBook?.id)
  const wantToReadCount = data.books.filter((b) => b.status === 'unread').length

  if (isLoadingData) {
    return (
      <section className="flex flex-col items-center justify-center px-4 sm:px-6 pt-4 md:pt-8 max-w-5xl mx-auto w-full">
        <div className="lh-elevated rounded-2xl md:rounded-3xl p-10 w-full flex flex-col items-center justify-center gap-3 min-h-[220px]">
          <div className="w-7 h-7 border-[2.5px] border-neutral-900 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-[var(--lh-ink-tertiary)] font-medium">Loading books...</p>
        </div>
      </section>
    )
  }

  return (
    <>
      <section className="flex flex-col items-center justify-center px-4 sm:px-6 pt-3 md:pt-8 max-w-5xl mx-auto w-full">
        {featuredBook ? (
          <>
            {/* MOBILE EDITORIAL READING CARD (< md) — Strict monochrome elevated surface */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
              className="md:hidden w-full lh-elevated rounded-2xl p-5 flex flex-col items-center overflow-hidden"
            >
              {/* 1. Centered Cover (184–200px, 2:3, straight corners) */}
              <button
                type="button"
                onClick={() => openReader(featuredBook)}
                aria-label={`Continue reading ${featuredBook.title}`}
                className="relative w-[184px] sm:w-[200px] aspect-[2/3] rounded-none overflow-hidden bg-neutral-100 shadow-[0_8px_22px_-4px_rgba(0,0,0,0.16),0_2px_6px_-2px_rgba(0,0,0,0.08)] cursor-pointer mb-5 flex-shrink-0"
              >
                {featuredBook.coverImage?.trim() ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={featuredBook.coverImage}
                    alt={featuredBook.title}
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-neutral-100">
                    <BookOpen size={34} className="text-neutral-400 mb-2 stroke-[1.5]" />
                    <span className="font-serif text-sm text-[var(--lh-ink-primary)] line-clamp-2">
                      {featuredBook.title}
                    </span>
                  </div>
                )}
              </button>

              {/* 2–4. Left-aligned Editorial Hierarchy */}
              <div className="w-full text-left">
                <h1 className="font-serif text-[22px] font-semibold text-[var(--lh-ink-primary)] leading-snug tracking-tight w-full whitespace-nowrap overflow-hidden text-ellipsis">
                  {featuredBook.title}
                </h1>

                <p className="text-[15.5px] font-medium text-[var(--lh-ink-secondary)] mt-1 w-full whitespace-nowrap overflow-hidden text-ellipsis">
                  {featuredBook.author}
                </p>

                {featuredBook.description && (
                  <p className="text-[14.5px] leading-[1.55] text-[var(--lh-ink-secondary)] text-justify line-clamp-3 mt-3">
                    {featuredBook.description}
                  </p>
                )}
              </div>

              {/* 5. Progress */}
              <div className="w-full mt-4 pt-4 border-t lh-divider-subtle text-left space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[12.5px] text-[var(--lh-ink-tertiary)] font-medium">Reading progress</span>
                  <span className="text-[13px] font-semibold text-[var(--lh-ink-primary)] tabular-nums">
                    {featuredBook.progress}%
                  </span>
                </div>
                <div className="w-full bg-neutral-200/80 rounded-full h-1.5 overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${featuredBook.progress}%` }}
                    transition={{ duration: 0.6, ease: 'easeOut' }}
                    className="h-full bg-neutral-900 rounded-full"
                  />
                </div>
              </div>

              {/* 6 & 7. Actions */}
              <div className="w-full space-y-1.5 mt-4">
                <button
                  type="button"
                  onClick={() => openReader(featuredBook)}
                  className="w-full min-h-[46px] bg-neutral-900 active:bg-black text-white text-[14px] font-medium px-5 py-2.5 rounded-xl transition-colors flex items-center justify-center cursor-pointer"
                >
                  Continue
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedBook(featuredBook)}
                  className="w-full min-h-[40px] text-[13px] font-medium text-[var(--lh-ink-tertiary)] active:text-[var(--lh-ink-primary)] rounded-xl transition-colors flex items-center justify-center cursor-pointer"
                >
                  View details
                </button>
              </div>
            </motion.div>

            {/* DESKTOP HERO (>= md) — Strict monochrome elevated surface */}
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: 'easeOut' }}
              className="hidden md:flex lh-elevated rounded-3xl p-8 md:p-10 w-full flex-row gap-10 relative overflow-hidden"
            >
              <div className="flex-shrink-0 w-1/3 flex justify-center items-center">
                <div className="book-spine-effect relative w-full aspect-[2/3] max-w-[240px] rounded-none overflow-hidden bg-neutral-100">
                  {featuredBook.coverImage?.trim() ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={featuredBook.coverImage}
                      alt={featuredBook.title}
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-neutral-100 flex flex-col items-center justify-center p-4 text-center">
                      <BookOpen size={44} className="text-neutral-400 mb-2 stroke-[1.5]" />
                      <span className="font-serif text-xs font-semibold text-neutral-700">{featuredBook.title}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-col justify-between w-full relative z-10">
                <div>
                  {featuredBook.lastOpenedAt && (
                    <div className="flex items-center gap-1.5 mb-2.5 text-[11px] text-[var(--lh-ink-muted)]">
                      <Clock size={12} />
                      <span>Last read: {new Date(featuredBook.lastOpenedAt).toLocaleDateString()}</span>
                    </div>
                  )}

                  <h1 className="font-serif text-3xl md:text-4xl font-semibold text-[var(--lh-ink-primary)] mb-1.5 leading-tight tracking-tight">
                    {featuredBook.title}
                  </h1>
                  <h2 className="text-base text-[var(--lh-ink-tertiary)] mb-4 font-normal tracking-wide">
                    by <span className="text-[var(--lh-ink-primary)] font-medium">{featuredBook.author}</span>
                  </h2>

                  <p className="text-[var(--lh-ink-secondary)] text-base leading-relaxed line-clamp-4 mb-4 font-normal">
                    {featuredBook.description || 'No description available for this book.'}
                  </p>

                  {featuredBook.tags && featuredBook.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-5">
                      {featuredBook.tags.slice(0, 4).map((tag) => (
                        <span
                          key={tag}
                          className="text-xs font-medium bg-neutral-100 hover:bg-neutral-200/70 text-[var(--lh-ink-secondary)] px-3 py-1 rounded-full transition-colors"
                        >
                          #{tag.replace(/^#/, '')}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-4 pt-5 border-t lh-divider-subtle">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-[var(--lh-ink-tertiary)] font-medium">Reading progress</span>
                    <span className="text-sm font-semibold text-[var(--lh-ink-primary)] tabular-nums">{featuredBook.progress}%</span>
                  </div>
                  <div className="w-full bg-neutral-200/70 rounded-full h-2 overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${featuredBook.progress}%` }}
                      transition={{ duration: 0.8, ease: 'easeOut' }}
                      className="h-full bg-neutral-900 rounded-full"
                    />
                  </div>
                  {featuredBook.pages > 0 && (
                    <p className="text-[11px] text-[var(--lh-ink-muted)] mt-2 font-medium tabular-nums">
                      ~{Math.round((featuredBook.pages * featuredBook.progress) / 100)} of {featuredBook.pages} pages
                    </p>
                  )}

                  <div className="flex items-center gap-3 mt-6">
                    <button
                      type="button"
                      onClick={() => openReader(featuredBook)}
                      className="bg-neutral-900 hover:bg-black text-white text-sm font-medium px-6 py-3 rounded-xl shadow-[0_6px_18px_-4px_rgba(0,0,0,0.28)] transition-all flex items-center justify-center active:scale-[0.98] cursor-pointer"
                    >
                      Continue reading
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedBook(featuredBook)}
                      className="lh-elevated-sm hover:bg-neutral-50 text-[var(--lh-ink-primary)] text-sm font-medium px-5 py-3 rounded-xl transition-all active:scale-[0.99] cursor-pointer flex items-center justify-center"
                    >
                      View details
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </>
        ) : data.books.length > 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            className="lh-inset lh-inset-divider rounded-t-2xl rounded-b-none p-6 md:p-10 w-full flex flex-col items-center justify-center text-center"
          >
            <span className="lh-label mb-2">
              No active read
            </span>
            <h2 className="font-serif text-xl md:text-3xl font-semibold text-[var(--lh-ink-primary)] mb-2 tracking-tight">
              Pick your next book
            </h2>
            <p className="text-[var(--lh-ink-secondary)] text-sm max-w-md mb-5 leading-relaxed">
              You have {wantToReadCount} {wantToReadCount === 1 ? 'book' : 'books'} in <strong className="font-semibold text-[var(--lh-ink-primary)]">Want to Read</strong>. Open one to start reading and track your progress here.
            </p>
            <div className="flex flex-col sm:flex-row w-full sm:w-auto items-stretch sm:items-center justify-center gap-2.5">
              <a
                href="#want-to-read-section"
                className="min-h-[46px] inline-flex items-center justify-center bg-neutral-900 hover:bg-black text-white px-5 py-2.5 rounded-xl text-sm font-medium transition"
              >
                <span>View Reading List</span>
              </a>
              <button
                type="button"
                onClick={() => setAddOpen(true)}
                className="lh-elevated-sm min-h-[44px] inline-flex items-center justify-center text-[var(--lh-ink-primary)] hover:bg-neutral-50 px-4 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer"
              >
                <span>Add book</span>
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            className="lh-inset lh-inset-divider rounded-t-2xl rounded-b-none p-8 md:p-12 w-full flex flex-col items-center justify-center text-center"
          >
            <h2 className="font-serif text-xl md:text-3xl font-semibold text-[var(--lh-ink-primary)] mb-2 tracking-tight">
              Your library is empty
            </h2>
            <p className="text-[var(--lh-ink-secondary)] text-sm max-w-md mb-5 leading-relaxed">
              Add your first physical, PDF, or EPUB book to track your reading, quotes, and notes.
            </p>
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="min-h-[46px] w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-neutral-900 hover:bg-black text-white px-6 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer"
            >
              <Plus size={16} />
              <span>Add my first book</span>
            </button>
          </motion.div>
        )}

        {/* Clean, borderless editorial list for Other Books in Progress (max 3 on Dashboard) */}
        {visibleOtherBooks.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.08 }}
            className="w-full mt-6 md:mt-7"
          >
            <div className="mb-2">
              <h3 className="font-serif text-[19px] md:text-xl font-semibold text-[var(--lh-ink-primary)] tracking-tight leading-snug">
                Other Books in Progress
              </h3>
              <p className="text-[13px] text-[var(--lh-ink-tertiary)] mt-0.5">
                Tap any book to view details
              </p>
            </div>

            <div className="divide-y divide-black/[0.06]">
              {visibleOtherBooks.map((other) => (
                <button
                  type="button"
                  key={other.id}
                  onClick={() => setSelectedBook(other)}
                  aria-label={`View details for ${other.title}`}
                  className="w-full py-3.5 flex items-center gap-3.5 text-left cursor-pointer active:opacity-80 transition-opacity group"
                >
                  <div className="w-11 h-[66px] rounded-none bg-neutral-100 overflow-hidden flex-shrink-0 relative shadow-[0_2px_8px_rgba(0,0,0,0.1)]">
                    {other.coverImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={other.coverImage} alt={other.title} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-neutral-400">
                        <BookOpen size={15} />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-serif text-[16px] font-semibold text-[var(--lh-ink-primary)] leading-snug truncate group-hover:underline decoration-neutral-300">
                      {other.title}
                    </p>
                    <p className="text-[13px] text-[var(--lh-ink-secondary)] truncate mt-0.5 mb-2">
                      {other.author}
                    </p>
                    <div className="flex items-center gap-2.5">
                      <div className="flex-1 bg-neutral-200/80 rounded-full h-1.5 overflow-hidden">
                        <div
                          className="bg-neutral-900 h-full rounded-full transition-all"
                          style={{ width: `${other.progress}%` }}
                        />
                      </div>
                      <span className="text-[12px] font-medium text-[var(--lh-ink-tertiary)] tabular-nums shrink-0">
                        {other.progress}%
                      </span>
                    </div>
                  </div>
                  <ChevronRight
                    size={16}
                    className="text-neutral-300 group-hover:text-neutral-600 flex-shrink-0 group-hover:translate-x-0.5 transition-all"
                  />
                </button>
              ))}
            </div>

            {hasMoreOtherBooks && (
              <div className="pt-2 border-t lh-divider-subtle">
                <Link
                  href="/reading"
                  className="inline-flex items-center gap-1 min-h-[40px] text-[13.5px] font-medium text-[var(--lh-ink-primary)] hover:underline decoration-neutral-300 transition-colors"
                >
                  <span>View all books</span>
                  <ChevronRight size={15} className="text-[var(--lh-ink-tertiary)]" />
                </Link>
              </div>
            )}
          </motion.div>
        )}
      </section>

      <AddBookModal open={addOpen} onClose={() => setAddOpen(false)} />
      {selectedBook && (
        <BookDetailModal book={selectedBook} onClose={() => setSelectedBook(null)} />
      )}
    </>
  )
}
