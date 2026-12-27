'use client'

import { useState } from 'react'
import { motion } from 'framer-motion'
import { CheckCircle2, Star, RotateCcw } from 'lucide-react'
import { useApp } from '@/lib/context'
import { Book } from '@/lib/store'
import BookDetailModal from './BookDetailModal'

interface FinishedBooksProps {
  embeddedInTabs?: boolean
}

export default function FinishedBooks({ embeddedInTabs = false }: FinishedBooksProps) {
  const { data, openReader, updateBook } = useApp()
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
    <section className="py-1 md:py-6 px-0 md:px-2 max-w-4xl mx-auto space-y-4 md:space-y-6">
      <header className="flex items-center justify-between">
        {embeddedInTabs ? (
          <>
            <p className="md:hidden text-[13px] text-[#81766D]">
              <span className="font-semibold text-[#38312B]">{finishedBooks.length}</span>{' '}
              {finishedBooks.length === 1 ? 'libro completado' : 'libros completados'}
            </p>
            <div className="hidden md:block">
              <h2 className="text-2xl font-bold text-neutral-900 tracking-tight flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center flex-shrink-0">
                  <CheckCircle2 size={17} className="text-emerald-600 stroke-[2.2]" />
                </span>
                <span>Libros Terminados</span>
              </h2>
              <p className="text-neutral-500 text-xs mt-0.5 ml-10.5">
                {finishedBooks.length} {finishedBooks.length === 1 ? 'libro completado' : 'libros completados'}
              </p>
            </div>
          </>
        ) : (
          <div>
            <h2 className="font-serif md:font-sans text-xl md:text-2xl font-semibold md:font-bold text-[#38312B] md:text-neutral-900 tracking-tight">
              Libros Terminados
            </h2>
            <p className="text-[#81766D] md:text-neutral-500 text-[13px] mt-0.5">
              {finishedBooks.length} {finishedBooks.length === 1 ? 'libro completado' : 'libros completados'}
            </p>
          </div>
        )}
      </header>

      {finishedBooks.length === 0 ? (
        <div className="text-center py-10 px-4 md:bg-neutral-50/60 md:rounded-3xl md:border md:border-dashed md:border-neutral-200">
          <CheckCircle2 size={24} className="text-[#6E9075] md:text-emerald-700 mx-auto mb-2.5 stroke-[1.6]" />
          <h3 className="font-serif md:font-sans text-base font-semibold md:font-bold text-[#38312B] md:text-neutral-900">
            Aún no has terminado ningún libro
          </h3>
          <p className="text-[13px] text-[#81766D] md:text-neutral-500 max-w-sm mx-auto mt-1 leading-relaxed">
            Los libros que completes aparecerán aquí con sus valoraciones y fechas.
          </p>
        </div>
      ) : (
        /* Mobile: clean flat editorial rows separated by fine dividers; Desktop (md+): preserved card grid */
        <div className="divide-y divide-[#EAE4DE] md:divide-y-0 md:grid md:grid-cols-2 lg:grid-cols-3 md:gap-4">
          {finishedBooks.map((book) => (
            <motion.div
              key={book.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="py-4 md:p-4 bg-transparent md:bg-white md:hover:bg-neutral-50 md:rounded-2xl md:border md:border-neutral-200/80 md:shadow-sm md:hover:shadow-md transition-all duration-200 flex flex-col justify-between group overflow-hidden"
            >
              <div className="flex gap-3.5 items-start">
                <div
                  onClick={() => setSelectedBook(book)}
                  className="w-16 h-24 rounded-lg bg-[#F6F2EE] md:bg-neutral-100 flex-shrink-0 overflow-hidden relative shadow-[0_3px_10px_rgba(56,49,43,0.1)] md:shadow-2xs cursor-pointer"
                >
                  {book.coverImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={book.coverImage} alt={book.title} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-[#A49A91]">📖</div>
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 mb-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#6E9075] md:hidden" />
                    <span className="text-[11.5px] md:text-xs font-medium text-[#4F6B56] md:bg-emerald-500/15 md:text-emerald-800 md:px-2.5 md:py-0.5 md:rounded-full">
                      Completado
                    </span>
                  </div>
                  <h4
                    onClick={() => setSelectedBook(book)}
                    className="font-serif md:font-sans text-[16px] md:text-sm font-semibold md:font-bold text-[#38312B] md:text-neutral-900 truncate cursor-pointer leading-snug tracking-tight"
                  >
                    {book.title}
                  </h4>
                  <p className="text-[13px] text-[#81766D] md:text-neutral-500 truncate mb-1.5">{book.author}</p>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-0.5 text-amber-500/80 md:text-amber-400">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Star
                          key={star}
                          size={12}
                          fill={(book.rating || 0) >= star ? 'currentColor' : 'none'}
                          className={(book.rating || 0) >= star ? 'text-amber-500/80 md:text-amber-400' : 'text-[#DDD5CC] md:text-neutral-200'}
                        />
                      ))}
                    </div>
                    {book.dateFinished && (
                      <p className="text-[11.5px] text-[#A49A91] md:text-neutral-400">
                        {new Date(book.dateFinished).toLocaleDateString()}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end md:justify-between gap-3 pt-2.5 mt-2 md:pt-3 md:mt-3 md:border-t md:border-neutral-100">
                <button
                  type="button"
                  onClick={() => setSelectedBook(book)}
                  className="min-h-[40px] px-2.5 text-[13px] text-[#81766D] md:text-neutral-700 active:text-[#38312B] font-medium md:font-semibold cursor-pointer transition-colors"
                >
                  Detalles
                </button>
                <button
                  type="button"
                  onClick={() => handleReread(book)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 text-[13px] text-[#38312B] bg-[#F6F2EE] border border-[#EAE4DE] md:border-transparent md:bg-neutral-900 md:hover:bg-neutral-800 md:text-white px-3.5 py-1.5 rounded-xl font-medium md:font-semibold transition-all cursor-pointer group/btn"
                  title="Releer este libro"
                >
                  <RotateCcw size={13} className="text-[#81766D] md:text-white group-hover/btn:-rotate-45 transition-transform" />
                  <span>Releer</span>
                </button>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {selectedBook && (
        <BookDetailModal book={selectedBook} onClose={() => setSelectedBook(null)} />
      )}
    </section>
  )
}
