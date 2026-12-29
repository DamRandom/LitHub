'use client'

import { useState, useEffect } from 'react'
import Image from 'next/image'
import { motion } from 'framer-motion'
import { Plus, ChevronRight, X, BookOpen, Play, AlertCircle } from 'lucide-react'
import { useApp } from '@/lib/context'
import { resolveAsyncViewState } from '@/lib/ui-state'
import AddBookModal from './AddBookModal'
import BookDetailModal from './BookDetailModal'
import { Book } from '@/lib/store'

export default function BooksToReadLater() {
  const { data, isLoadingData, hasLoadedData, loadError, refresh, openReader } = useApp()
  const [open, setOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [selectedBook, setSelectedBook] = useState<Book | null>(null)

  const pendingBooks = data.books.filter((b) => {
    if (b.status === 'finished' || b.status === 'abandoned') return false
    if (b.status === 'reading' && (b.lastOpenedAt || b.progress > 0)) return false
    return true
  })

  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [open])

  const closeModal = () => setOpen(false)

  return (
    <>
      <section id="want-to-read-section" className="py-6 sm:py-9 px-4 sm:px-6 max-w-5xl mx-auto w-full">
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
          className="space-y-4 sm:space-y-5 relative"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-serif md:font-sans text-xl md:text-3xl font-semibold md:font-bold text-[#38312B] md:text-neutral-900 tracking-tight">
                  Want to Read
                </h2>
                <span className="hidden md:inline-block text-xs font-medium bg-neutral-900/5 text-neutral-700 px-2.5 py-0.5 rounded-full border border-neutral-200/60">
                  {pendingBooks.length}
                </span>
              </div>
              <p className="text-[13px] text-[#81766D] md:text-neutral-500 mt-0.5">
                Books waiting on your reading list
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="min-h-[42px] md:min-h-[40px] flex items-center gap-1.5 bg-[#F6F2EE] md:bg-neutral-900 md:hover:bg-neutral-800 active:bg-[#EFE9E2] text-[#38312B] md:text-white border border-[#EAE4DE] md:border-transparent px-3.5 md:px-4 py-2 rounded-xl text-[13px] font-medium md:font-semibold transition-all cursor-pointer flex-shrink-0"
            >
              <Plus size={15} className="text-[#81766D] md:text-white" />
              <span>Add</span>
            </button>
          </div>

          {(() => {
            const viewState = resolveAsyncViewState({
              isLoading: isLoadingData,
              hasLoaded: hasLoadedData,
              error: loadError,
              itemCount: pendingBooks.length,
            })
            if (viewState === 'loading') {
              return (
                <div className="lithub-card rounded-2xl sm:rounded-3xl p-8 flex flex-col items-center justify-center gap-2.5">
                  <div className="w-6 h-6 border-2 border-[#38312B] md:border-neutral-800 border-t-transparent rounded-full animate-spin" />
                  <p className="text-xs text-[#81766D] md:text-neutral-500">Loading reading list…</p>
                </div>
              )
            }
            if (viewState === 'error') {
              return (
                <div className="lithub-card rounded-2xl sm:rounded-3xl p-6 text-center">
                  <AlertCircle size={22} className="text-[#8A2C2C] mx-auto mb-2 stroke-[1.7]" />
                  <p className="text-sm font-medium text-[#38312B] md:text-neutral-900">
                    {loadError}
                  </p>
                  <button
                    type="button"
                    onClick={() => refresh()}
                    className="mt-3 min-h-[40px] px-4 py-2 bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white rounded-xl text-xs font-medium cursor-pointer"
                  >
                    Try again
                  </button>
                </div>
              )
            }
            if (viewState === 'empty') {
              return (
                <div className="lithub-card rounded-2xl sm:rounded-3xl p-6 sm:p-10 text-center">
                  <div className="w-12 h-12 rounded-2xl bg-[#F6F2EE] md:bg-amber-500/10 text-[#81766D] md:text-amber-700 border border-[#EAE4DE] md:border-amber-500/20 flex items-center justify-center mx-auto mb-3">
                    <BookOpen size={22} className="stroke-[1.75]" />
                  </div>
                  <h3 className="font-serif md:font-sans text-base font-semibold md:font-bold text-[#38312B] md:text-neutral-900">
                    No books waiting yet
                  </h3>
                  <p className="text-[13px] text-[#81766D] md:text-neutral-500 max-w-sm mx-auto mt-1 mb-4 leading-relaxed">
                    Add physical or digital books you plan to read next.
                  </p>
                  <button
                    type="button"
                    onClick={() => setAddOpen(true)}
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white rounded-xl text-sm font-medium md:font-semibold hover:bg-neutral-800 transition cursor-pointer"
                  >
                    <Plus size={16} />
                    <span>Add book</span>
                  </button>
                </div>
              )
            }
            return (
            <>
              {/* MOBILE: Balanced 2-column warm editorial grid */}
              <div className="md:hidden space-y-3">
                <div className="grid grid-cols-2 gap-3.5">
                  {pendingBooks.slice(0, 4).map((book) => (
                    <div
                      key={book.id}
                      className="bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] p-2.5 shadow-[0_2px_10px_rgba(56,49,43,0.03)] flex flex-col justify-between gap-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedBook(book)}
                        className="text-left w-full flex flex-col gap-2 cursor-pointer"
                      >
                        <div className="relative w-full aspect-[2/3] rounded-xl overflow-hidden bg-[#F6F2EE] border border-[#EAE4DE]/60">
                          {book.coverImage ? (
                            <Image
                              src={book.coverImage}
                              alt={book.title}
                              fill
                              sizes="(max-width: 768px) 45vw, 200px"
                              className="object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center bg-[#F6F2EE]">
                              <BookOpen size={24} className="text-[#A49A91] mb-1.5 stroke-[1.5]" />
                              <span className="font-serif text-xs font-medium text-[#38312B] line-clamp-2">{book.title}</span>
                            </div>
                          )}
                        </div>
                        <div className="px-0.5">
                          <p className="font-serif text-[14.5px] font-semibold text-[#38312B] line-clamp-1 leading-snug">
                            {book.title}
                          </p>
                          <p className="text-xs text-[#81766D] truncate mt-0.5">
                            {book.author}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => openReader(book)}
                        className="w-full min-h-[40px] py-2 px-3 bg-[#38312B] active:bg-[#2B2520] text-[#FBF9F7] rounded-xl text-xs font-medium flex items-center justify-center transition cursor-pointer"
                      >
                        Read
                      </button>
                    </div>
                  ))}
                </div>

                {pendingBooks.length > 4 && (
                  <button
                    type="button"
                    onClick={() => setOpen(true)}
                    className="w-full min-h-[44px] py-2.5 px-4 bg-[#FFFFFF] border border-[#EAE4DE] text-[#38312B] rounded-xl text-sm font-medium flex items-center justify-center gap-1.5 active:bg-[#F6F2EE] transition cursor-pointer"
                  >
                    <span>View all ({pendingBooks.length})</span>
                    <ChevronRight size={16} className="text-[#81766D]" />
                  </button>
                )}
              </div>

              {/* DESKTOP (>= md): Preserved horizontal shelf */}
              <div className="hidden md:block relative">
                <div className="flex gap-4 overflow-x-auto no-scrollbar py-3 px-1 pr-10">
                  {pendingBooks.map((book) => (
                    <div
                      key={book.id}
                      className="book-spine-effect relative flex-shrink-0 w-36 lg:w-40 aspect-[2/3] overflow-hidden bg-neutral-100 cursor-pointer group"
                    >
                      <div onClick={() => setSelectedBook(book)} className="w-full h-full">
                        {book.coverImage ? (
                          <Image
                            src={book.coverImage}
                            alt={book.title}
                            fill
                            sizes="200px"
                            className="object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center bg-gradient-to-br from-neutral-100 to-neutral-200">
                            <BookOpen size={24} className="text-neutral-400 mb-1 stroke-[1.5]" />
                            <span className="text-xs font-semibold text-neutral-700 line-clamp-2">{book.title}</span>
                          </div>
                        )}
                      </div>

                      <div className="absolute inset-0 bg-neutral-950/60 backdrop-blur-xs opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex flex-col items-center justify-center gap-2 p-2.5 z-10">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            openReader(book)
                          }}
                          className="w-full py-1.5 px-2 bg-white text-neutral-900 rounded-xl text-xs font-bold shadow-md flex items-center justify-center gap-1.5 hover:bg-neutral-100 transition hover:scale-[1.02]"
                        >
                          <Play size={12} fill="currentColor" />
                          <span>Read</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setSelectedBook(book)
                          }}
                          className="w-full py-1.5 px-2 bg-white/20 hover:bg-white/30 text-white rounded-xl text-xs font-medium border border-white/20 transition"
                        >
                          Details
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {pendingBooks.length > 4 && (
                  <>
                    <div className="pointer-events-none absolute top-0 right-0 h-full w-24 bg-gradient-to-l from-white via-white/80 to-transparent" />
                    <button
                      type="button"
                      onClick={() => setOpen(true)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 bg-neutral-900 text-white hover:bg-neutral-800 p-2.5 rounded-full shadow-lg transition-transform hover:scale-105 z-10 cursor-pointer"
                      aria-label="View all books to read"
                    >
                      <ChevronRight size={18} />
                    </button>
                  </>
                )}
              </div>
            </>
            )
          })()}

          {open && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="All books to read"
              className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-[100] p-3 sm:p-4"
              onClick={closeModal}
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.97, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ duration: 0.25 }}
                className="bg-white rounded-2xl sm:rounded-3xl shadow-2xl border border-neutral-200/90 max-w-5xl w-full max-h-[90dvh] p-4 sm:p-7 relative overflow-hidden flex flex-col"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={closeModal}
                  className="absolute top-3 right-3 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 transition cursor-pointer"
                  aria-label="Close"
                >
                  <X size={20} />
                </button>

                <div className="flex items-center gap-2.5 mb-5 shrink-0 pr-10">
                  <h3 className="text-xl font-bold text-neutral-900 tracking-tight">
                    All books to read
                  </h3>
                  <span className="text-xs font-bold bg-neutral-900 text-white px-2.5 py-0.5 rounded-full">
                    {pendingBooks.length}
                  </span>
                </div>

                <div className="overflow-y-auto pr-1 flex-1 min-h-0">
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3.5 sm:gap-4">
                    {pendingBooks.map((book) => (
                      <div key={book.id} className="group relative flex flex-col">
                        <div
                          onClick={() => {
                            closeModal()
                            setSelectedBook(book)
                          }}
                          className="relative w-full aspect-[2/3] overflow-hidden rounded-xl shadow-sm cursor-pointer bg-neutral-100"
                        >
                          {book.coverImage ? (
                            <Image
                              src={book.coverImage}
                              alt={book.title}
                              fill
                              sizes="180px"
                              className="object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center bg-gradient-to-br from-neutral-100 to-neutral-200">
                              <BookOpen size={22} className="text-neutral-400 mb-1 stroke-[1.5]" />
                              <span className="text-xs font-semibold text-neutral-700 line-clamp-2">{book.title}</span>
                            </div>
                          )}
                        </div>
                        <p className="text-sm font-bold text-neutral-900 mt-2 truncate">{book.title}</p>
                        <p className="text-xs text-neutral-500 truncate mb-2">{book.author}</p>
                        <button
                          type="button"
                          onClick={() => {
                            closeModal()
                            openReader(book)
                          }}
                          className="w-full min-h-[38px] py-1.5 bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white rounded-xl text-xs font-medium md:font-semibold flex items-center justify-center"
                        >
                          Read
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </motion.div>
            </div>
          )}
        </motion.div>
      </section>

      <AddBookModal open={addOpen} onClose={() => setAddOpen(false)} />
      {selectedBook && (
        <BookDetailModal book={selectedBook} onClose={() => setSelectedBook(null)} />
      )}
    </>
  )
}
