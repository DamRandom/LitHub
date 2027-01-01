'use client'

import { useState } from 'react'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { Star, RotateCcw, AlertCircle, ChevronRight, BookOpen } from 'lucide-react'
import { useApp } from '@/lib/context'
import { hasRealBookRating } from '@/lib/finish-book'
import { resolveAsyncViewState } from '@/lib/ui-state'
import { Book } from '@/lib/store'
import BookDetailModal from './BookDetailModal'

interface FinishedBooksProps {
  embeddedInTabs?: boolean
}

export default function FinishedBooks({ embeddedInTabs = false }: FinishedBooksProps) {
  const { data, isLoadingData, hasLoadedData, loadError, refresh, openReader, rereadBook } = useApp()
  const [selectedBook, setSelectedBook] = useState<Book | null>(null)

  const finishedBooks = data.books.filter((b) => b.status === 'finished')

  const handleReread = async (book: Book) => {
    const res = await rereadBook(book.id)
    if (res.ok && res.book) {
      openReader(res.book)
    }
  }

  return (
    <section className="py-2 md:py-6 px-0 md:px-2 max-w-4xl mx-auto space-y-4 md:space-y-6">
      <header className="flex items-center justify-between gap-3">
        {embeddedInTabs ? (
          <div className="hidden md:block">
            <h2 className="font-serif text-2xl font-semibold text-[var(--lh-ink-primary)] tracking-tight">
              Finished Books
            </h2>
            <p className="text-[var(--lh-ink-tertiary)] text-xs mt-0.5 tabular-nums">
              {finishedBooks.length} {finishedBooks.length === 1 ? 'completed book' : 'completed books'}
            </p>
          </div>
        ) : (
          <div>
            <h2 className="font-serif text-[21px] md:text-2xl font-semibold text-[var(--lh-ink-primary)] tracking-tight">
              Finished
            </h2>
          </div>
        )}

        {finishedBooks.length > 0 && (
          <Link
            href="/finished"
            className="inline-flex items-center gap-0.5 min-h-[36px] px-1 text-[13px] font-medium text-[var(--lh-ink-tertiary)] hover:text-[var(--lh-ink-primary)] transition-colors shrink-0"
          >
            <span>View all</span>
            <ChevronRight size={14} className="text-[var(--lh-ink-muted)]" />
          </Link>
        )}
      </header>

      {(() => {
        const viewState = resolveAsyncViewState({
          isLoading: isLoadingData,
          hasLoaded: hasLoadedData,
          error: loadError,
          itemCount: finishedBooks.length,
        })
        if (viewState === 'loading') {
          return (
            <div className="py-10 flex flex-col items-center justify-center gap-2">
              <div className="w-6 h-6 border-2 border-neutral-900 border-t-transparent rounded-full animate-spin" />
              <p className="text-xs text-[var(--lh-ink-tertiary)]">Loading finished books…</p>
            </div>
          )
        }
        if (viewState === 'error') {
          return (
            <div className="py-8 px-4 text-center">
              <AlertCircle size={20} className="text-[var(--lh-ink-secondary)] mx-auto mb-2 stroke-[1.7]" />
              <p className="text-xs text-[var(--lh-ink-tertiary)] mb-3">{loadError}</p>
              <button
                type="button"
                onClick={() => refresh()}
                className="min-h-[38px] px-4 py-1.5 bg-neutral-900 text-white rounded-xl text-xs font-medium cursor-pointer"
              >
                Try again
              </button>
            </div>
          )
        }
        if (viewState === 'empty') {
          return (
            <div className="lh-inset lh-inset-divider rounded-t-xl rounded-b-none py-6 md:py-10 px-4 md:px-6 text-left md:text-center">
              <p className="font-serif text-[16px] font-semibold text-[var(--lh-ink-primary)]">
                No finished books yet
              </p>
              <p className="text-[13px] text-[var(--lh-ink-secondary)] max-w-sm md:mx-auto mt-1 leading-relaxed">
                Books you complete will appear here.
              </p>
            </div>
          )
        }
        return (
          <>
            {/* MOBILE (< md): Horizontal editorial shelf */}
            <div className="md:hidden flex gap-3.5 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1">
              {finishedBooks.slice(0, 8).map((book) => (
                <button
                  key={book.id}
                  type="button"
                  onClick={() => setSelectedBook(book)}
                  className="w-[106px] shrink-0 text-left flex flex-col gap-1.5 group cursor-pointer active:opacity-80 transition-opacity"
                >
                  <div className="relative w-full aspect-[2/3] rounded-none overflow-hidden bg-neutral-100 shadow-[0_3px_10px_rgba(0,0,0,0.09)]">
                    {book.coverImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={book.coverImage} alt={book.title} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center p-2 text-center bg-neutral-100">
                        <span className="font-serif text-[11px] text-[var(--lh-ink-secondary)] line-clamp-3">
                          {book.title}
                        </span>
                      </div>
                    )}
                  </div>
                  <p className="font-serif text-[13.5px] font-semibold text-[var(--lh-ink-primary)] line-clamp-1 leading-snug">
                    {book.title}
                  </p>
                  <p className="text-[11.5px] text-[var(--lh-ink-secondary)] truncate leading-tight -mt-0.5">
                    {book.author}
                  </p>
                </button>
              ))}
            </div>

            {/* DESKTOP (>= md): Monochrome elevated card grid */}
            <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-3 gap-4">
              {finishedBooks.map((book) => (
                <motion.div
                  key={book.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="lh-elevated-sm lh-elevated-interactive p-4 rounded-2xl flex flex-col justify-between group overflow-hidden"
                >
                  <div className="flex gap-3.5 items-start">
                    <div
                      onClick={() => setSelectedBook(book)}
                      className="w-16 h-24 rounded-none bg-neutral-100 flex-shrink-0 overflow-hidden relative shadow-[0_2px_8px_rgba(0,0,0,0.1)] cursor-pointer"
                    >
                      {book.coverImage ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={book.coverImage} alt={book.title} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-neutral-400">
                          <BookOpen size={16} className="stroke-[1.6]" aria-hidden="true" />
                        </div>
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <h4
                        onClick={() => setSelectedBook(book)}
                        className="font-serif text-[15px] font-semibold text-[var(--lh-ink-primary)] truncate cursor-pointer leading-snug tracking-tight"
                      >
                        {book.title}
                      </h4>
                      <p className="text-[13px] text-[var(--lh-ink-secondary)] truncate mb-2">{book.author}</p>

                      <div className="flex items-center justify-between gap-2 min-h-[16px]">
                        {hasRealBookRating(book.rating) && (
                          <div className="flex items-center gap-0.5 text-neutral-900" aria-label={`Rated ${book.rating} out of 5`}>
                            {[1, 2, 3, 4, 5].map((star) => (
                              <Star
                                key={star}
                                size={12}
                                fill={(book.rating || 0) >= star ? 'currentColor' : 'none'}
                                className={(book.rating || 0) >= star ? 'text-neutral-900' : 'text-neutral-300'}
                              />
                            ))}
                          </div>
                        )}
                        {book.dateFinished && (
                          <p className="text-[11.5px] text-[var(--lh-ink-muted)] tabular-nums">
                            {new Date(book.dateFinished).toLocaleDateString()}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-3 mt-3 border-t lh-divider-subtle">
                    <button
                      type="button"
                      onClick={() => setSelectedBook(book)}
                      className="min-h-[40px] px-2.5 text-[13px] text-[var(--lh-ink-secondary)] hover:text-[var(--lh-ink-primary)] font-medium cursor-pointer transition-colors"
                    >
                      Details
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReread(book)}
                      className="min-h-[40px] inline-flex items-center gap-1.5 text-[13px] bg-neutral-900 hover:bg-black text-white px-3.5 py-1.5 rounded-xl font-medium transition-all cursor-pointer group/btn"
                      title="Read this book again"
                    >
                      <RotateCcw size={13} className="text-white group-hover/btn:-rotate-45 transition-transform" />
                      <span>Read again</span>
                    </button>
                  </div>
                </motion.div>
              ))}
            </div>
          </>
        )
      })()}

      {selectedBook && (
        <BookDetailModal book={selectedBook} onClose={() => setSelectedBook(null)} />
      )}
    </section>
  )
}
