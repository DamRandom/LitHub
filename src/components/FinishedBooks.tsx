'use client'

import { useState } from 'react'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { CheckCircle2, Star, RotateCcw, AlertCircle, ChevronRight, BookOpen } from 'lucide-react'
import { useApp } from '@/lib/context'
import { resolveAsyncViewState } from '@/lib/ui-state'
import { Book } from '@/lib/store'
import BookDetailModal from './BookDetailModal'

interface FinishedBooksProps {
  embeddedInTabs?: boolean
}

export default function FinishedBooks({ embeddedInTabs = false }: FinishedBooksProps) {
  const { data, isLoadingData, hasLoadedData, loadError, refresh, openReader, updateBook } = useApp()
  const [selectedBook, setSelectedBook] = useState<Book | null>(null)

  const finishedBooks = data.books.filter((b) => b.status === 'finished')

  const handleReread = async (book: Book) => {
    const now = new Date().toISOString()
    const resetUpdates: Partial<Book> = {
      status: 'reading',
      progress: 0,
      lastCfi: null,
      lastOpenedAt: now,
      dateStarted: now.slice(0, 10),
    }
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(`epub_cfi_${book.id}`)
      } catch {
        /* ignore */
      }
    }
    await updateBook(book.id, resetUpdates)
    openReader({ ...book, ...resetUpdates })
  }

  return (
    <section className="py-2 md:py-6 px-0 md:px-2 max-w-4xl mx-auto space-y-4 md:space-y-6">
      <header className="flex items-center justify-between gap-3">
        {embeddedInTabs ? (
          <div className="hidden md:block">
            <h2 className="text-2xl font-bold text-neutral-900 tracking-tight flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center flex-shrink-0">
                <CheckCircle2 size={17} className="text-emerald-600 stroke-[2.2]" />
              </span>
              <span>Finished Books</span>
            </h2>
            <p className="text-neutral-500 text-xs mt-0.5 ml-10.5">
              {finishedBooks.length} {finishedBooks.length === 1 ? 'completed book' : 'completed books'}
            </p>
          </div>
        ) : (
          <div>
            <h2 className="font-serif md:font-sans text-[21px] md:text-2xl font-semibold md:font-bold text-[#38312B] md:text-neutral-900 tracking-tight">
              Finished
            </h2>
          </div>
        )}

        {finishedBooks.length > 0 && (
          <Link
            href="/finished"
            className="inline-flex items-center gap-0.5 min-h-[36px] px-1 text-[13px] font-medium text-[#81766D] hover:text-[#38312B] md:text-neutral-500 md:hover:text-neutral-900 transition-colors shrink-0"
          >
            <span>View all</span>
            <ChevronRight size={14} className="text-[#A49A91] md:text-neutral-400" />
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
              <div className="w-6 h-6 border-2 border-[#38312B] md:border-neutral-800 border-t-transparent rounded-full animate-spin" />
              <p className="text-xs text-[#81766D] md:text-neutral-500">Loading finished books…</p>
            </div>
          )
        }
        if (viewState === 'error') {
          return (
            <div className="py-8 px-4 text-center">
              <AlertCircle size={20} className="text-[#8A2C2C] mx-auto mb-2 stroke-[1.7]" />
              <p className="text-xs text-[#81766D] md:text-neutral-500 mb-3">{loadError}</p>
              <button
                type="button"
                onClick={() => refresh()}
                className="min-h-[38px] px-4 py-1.5 bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white rounded-xl text-xs font-medium cursor-pointer"
              >
                Try again
              </button>
            </div>
          )
        }
        if (viewState === 'empty') {
          return (
            <div className="py-6 md:py-10 px-2 md:px-4 text-left md:text-center md:bg-neutral-50/60 md:rounded-3xl md:border md:border-dashed md:border-neutral-200">
              <CheckCircle2 size={24} className="hidden md:block text-emerald-700 mx-auto mb-2.5 stroke-[1.6]" />
              <p className="font-serif md:font-sans text-[15px] md:text-base font-medium md:font-bold text-[#38312B] md:text-neutral-900">
                No finished books yet
              </p>
              <p className="text-[13px] text-[#81766D] md:text-neutral-500 max-w-sm md:mx-auto mt-1 leading-relaxed">
                Books you complete will appear here.
              </p>
            </div>
          )
        }
        return (
        <>
          {/* MOBILE (< md): Horizontal editorial shelf (first books, smooth horizontal scroll) */}
          <div className="md:hidden flex gap-3.5 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1">
            {finishedBooks.slice(0, 8).map((book) => (
              <button
                key={book.id}
                type="button"
                onClick={() => setSelectedBook(book)}
                className="w-[106px] shrink-0 text-left flex flex-col gap-1.5 group cursor-pointer active:opacity-80 transition-opacity"
              >
                <div className="relative w-full aspect-[2/3] rounded-lg overflow-hidden bg-[#F6F2EE] border border-[#EAE4DE]/80 shadow-[0_2px_8px_rgba(56,49,43,0.08)]">
                  {book.coverImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={book.coverImage} alt={book.title} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center p-2 text-center bg-[#F6F2EE]">
                      <span className="font-serif text-[11px] text-[#81766D] line-clamp-3">
                        {book.title}
                      </span>
                    </div>
                  )}
                </div>
                <p className="font-serif text-[13.5px] font-semibold text-[#38312B] line-clamp-1 leading-snug">
                  {book.title}
                </p>
                <p className="text-[11.5px] text-[#81766D] truncate leading-tight -mt-0.5">
                  {book.author}
                </p>
              </button>
            ))}
          </div>

          {/* DESKTOP (>= md): Preserved card grid */}
          <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {finishedBooks.map((book) => (
              <motion.div
                key={book.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="p-4 bg-white hover:bg-neutral-50 rounded-2xl border border-neutral-200/80 shadow-sm hover:shadow-md transition-all duration-200 flex flex-col justify-between group overflow-hidden"
              >
                <div className="flex gap-3.5 items-start">
                  <div
                    onClick={() => setSelectedBook(book)}
                    className="w-16 h-24 rounded-lg bg-neutral-100 flex-shrink-0 overflow-hidden relative shadow-2xs cursor-pointer"
                  >
                    {book.coverImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={book.coverImage} alt={book.title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-neutral-400">
                        <BookOpen size={16} className="stroke-[1.6]" aria-hidden="true" />
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 mb-1">
                      <span className="text-xs font-medium bg-emerald-500/15 text-emerald-800 px-2.5 py-0.5 rounded-full">
                        Finished
                      </span>
                    </div>
                    <h4
                      onClick={() => setSelectedBook(book)}
                      className="text-sm font-bold text-neutral-900 truncate cursor-pointer leading-snug tracking-tight"
                    >
                      {book.title}
                    </h4>
                    <p className="text-[13px] text-neutral-500 truncate mb-1.5">{book.author}</p>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-0.5 text-amber-400">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Star
                            key={star}
                            size={12}
                            fill={(book.rating || 0) >= star ? 'currentColor' : 'none'}
                            className={(book.rating || 0) >= star ? 'text-amber-400' : 'text-neutral-200'}
                          />
                        ))}
                      </div>
                      {book.dateFinished && (
                        <p className="text-[11.5px] text-neutral-400">
                          {new Date(book.dateFinished).toLocaleDateString()}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-3 mt-3 border-t border-neutral-100">
                  <button
                    type="button"
                    onClick={() => setSelectedBook(book)}
                    className="min-h-[40px] px-2.5 text-[13px] text-neutral-700 font-semibold cursor-pointer transition-colors"
                  >
                    Details
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReread(book)}
                    className="min-h-[40px] inline-flex items-center gap-1.5 text-[13px] bg-neutral-900 hover:bg-neutral-800 text-white px-3.5 py-1.5 rounded-xl font-semibold transition-all cursor-pointer group/btn"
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
