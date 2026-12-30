'use client'

import Image from 'next/image'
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
        <div className="lithub-card rounded-2xl md:rounded-3xl p-10 w-full flex flex-col items-center justify-center gap-3 min-h-[220px]">
          <div className="w-7 h-7 border-[2.5px] border-[#38312B] md:border-neutral-900 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-[#81766D] md:text-neutral-500 font-medium">Loading books...</p>
        </div>
      </section>
    )
  }

  return (
    <>
      <section className="flex flex-col items-center justify-center px-4 sm:px-6 pt-3 md:pt-8 max-w-5xl mx-auto w-full">
        {featuredBook ? (
          <>
            {/* MOBILE EDITORIAL READING CARD V4 (< md) — Centered cover + left-aligned typography */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
              className="md:hidden w-full bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] shadow-[0_2px_12px_rgba(56,49,43,0.04)] p-5 flex flex-col items-center overflow-hidden"
            >
              {/* 1. Centered Cover (184–200px, 2:3) */}
              <button
                type="button"
                onClick={() => openReader(featuredBook)}
                aria-label={`Continue reading ${featuredBook.title}`}
                className="relative w-[184px] sm:w-[200px] aspect-[2/3] rounded-xl overflow-hidden bg-[#F6F2EE] shadow-[0_6px_18px_rgba(56,49,43,0.12)] border border-[#EAE4DE]/80 cursor-pointer mb-5 flex-shrink-0"
              >
                {featuredBook.coverImage ? (
                  featuredBook.coverImage.startsWith('data:') ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={featuredBook.coverImage}
                      alt={featuredBook.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Image
                      src={featuredBook.coverImage}
                      alt={featuredBook.title}
                      fill
                      sizes="210px"
                      className="object-cover"
                      priority
                    />
                  )
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-[#F6F2EE]">
                    <BookOpen size={34} className="text-[#A49A91] mb-2 stroke-[1.5]" />
                    <span className="font-serif text-sm text-[#38312B] line-clamp-2">
                      {featuredBook.title}
                    </span>
                  </div>
                )}
              </button>

              {/* 2–4. Left-aligned Editorial Hierarchy: Title, Author, Justified Description */}
              <div className="w-full text-left">
                <h1 className="font-serif text-[22px] font-semibold text-[#38312B] leading-snug tracking-tight w-full whitespace-nowrap overflow-hidden text-ellipsis">
                  {featuredBook.title}
                </h1>

                <p className="text-[15.5px] font-medium text-[#81766D] mt-1 w-full whitespace-nowrap overflow-hidden text-ellipsis">
                  {featuredBook.author}
                </p>

                {featuredBook.description && (
                  <p className="text-[14.5px] leading-[1.55] text-[#81766D] text-justify line-clamp-3 mt-3">
                    {featuredBook.description}
                  </p>
                )}
              </div>

              {/* 5. Progress — Reading progress, percentage, bar (no page count) */}
              <div className="w-full mt-4 pt-4 border-t border-[#F0EAE4] text-left space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[12.5px] text-[#81766D] font-medium">Reading progress</span>
                  <span className="text-[13px] font-semibold text-[#38312B] tabular-nums">
                    {featuredBook.progress}%
                  </span>
                </div>
                <div className="w-full bg-[#EAE4DE] rounded-full h-1.5 overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${featuredBook.progress}%` }}
                    transition={{ duration: 0.6, ease: 'easeOut' }}
                    className="h-full bg-[#38312B] rounded-full"
                  />
                </div>
              </div>

              {/* 6 & 7. Actions: Text-only Espresso Primary + Discreet Secondary */}
              <div className="w-full space-y-1.5 mt-4">
                <button
                  type="button"
                  onClick={() => openReader(featuredBook)}
                  className="w-full min-h-[46px] bg-[#38312B] active:bg-[#2B2520] text-[#FBF9F7] text-[14px] font-medium px-5 py-2.5 rounded-xl transition-colors flex items-center justify-center cursor-pointer"
                >
                  Continue
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedBook(featuredBook)}
                  className="w-full min-h-[40px] text-[13px] font-medium text-[#81766D] active:text-[#38312B] rounded-xl transition-colors flex items-center justify-center cursor-pointer"
                >
                  View details
                </button>
              </div>
            </motion.div>

            {/* DESKTOP HERO (>= md) — Preserved */}
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: 'easeOut' }}
              className="hidden md:flex lithub-card rounded-3xl p-8 md:p-10 w-full flex-row gap-10 relative overflow-hidden ring-1 ring-black/[0.03]"
            >
              <div className="absolute -top-24 -left-24 w-80 h-80 bg-amber-400/[0.04] rounded-full blur-3xl pointer-events-none" />
              <div className="absolute -bottom-24 -right-24 w-80 h-80 bg-indigo-500/[0.03] rounded-full blur-3xl pointer-events-none" />

              <div className="flex-shrink-0 w-1/3 flex justify-center items-center">
                <div className="book-spine-effect relative w-full aspect-[2/3] max-w-[240px] overflow-hidden bg-neutral-200">
                  {featuredBook.coverImage ? (
                    featuredBook.coverImage.startsWith('data:') ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={featuredBook.coverImage}
                        alt={featuredBook.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Image
                        src={featuredBook.coverImage}
                        alt={featuredBook.title}
                        fill
                        sizes="350px"
                        className="object-cover"
                        priority
                      />
                    )
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-neutral-100 via-neutral-200 to-neutral-300 flex flex-col items-center justify-center p-4 text-center">
                      <BookOpen size={44} className="text-neutral-400 mb-2 stroke-[1.5]" />
                      <span className="text-xs font-semibold text-neutral-700">{featuredBook.title}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-col justify-between w-full relative z-10">
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    <span className="text-[11px] font-bold bg-emerald-500/15 text-emerald-800 border border-emerald-500/25 px-3 py-1 rounded-full uppercase tracking-wider flex items-center gap-1.5 shadow-2xs">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                      Reading now
                    </span>
                    {featuredBook.format && (
                      <span className="text-[11px] font-semibold bg-white text-neutral-700 border border-neutral-200/90 px-2.5 py-0.5 rounded-full uppercase tracking-wide shadow-2xs">
                        {featuredBook.format === 'physical' ? 'Physical Book' : featuredBook.format.toUpperCase()}
                      </span>
                    )}
                    {featuredBook.lastOpenedAt && (
                      <span className="text-[11px] text-neutral-400 flex items-center gap-1 ml-auto">
                        <Clock size={12} />
                        Last read: {new Date(featuredBook.lastOpenedAt).toLocaleDateString()}
                      </span>
                    )}
                  </div>

                  <h1 className="text-3xl md:text-4xl font-extrabold text-neutral-900 mb-1.5 leading-tight tracking-tight">
                    {featuredBook.title}
                  </h1>
                  <h2 className="text-base text-neutral-500 mb-4 font-medium tracking-wide">
                    by <span className="text-neutral-800 font-semibold">{featuredBook.author}</span>
                  </h2>

                  <p className="text-neutral-600 text-base leading-relaxed line-clamp-4 mb-4 font-normal">
                    {featuredBook.description || 'No description available for this book.'}
                  </p>

                  {featuredBook.tags && featuredBook.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-5">
                      {featuredBook.tags.slice(0, 4).map((tag) => (
                        <span
                          key={tag}
                          className="text-xs font-medium bg-neutral-100 hover:bg-neutral-200/70 text-neutral-600 px-3 py-1 rounded-full border border-neutral-200/60 transition-colors"
                        >
                          #{tag.replace(/^#/, '')}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-4 pt-5 border-t border-neutral-200/80">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-neutral-500 font-medium">Reading progress</span>
                    <span className="text-sm font-bold text-neutral-900">{featuredBook.progress}%</span>
                  </div>
                  <div className="w-full bg-neutral-200/70 rounded-full h-2.5 overflow-hidden p-0.5 shadow-inner">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${featuredBook.progress}%` }}
                      transition={{ duration: 0.8, ease: 'easeOut' }}
                      className="h-full bg-gradient-to-r from-neutral-900 via-neutral-800 to-neutral-700 rounded-full"
                    />
                  </div>
                  {featuredBook.pages > 0 && (
                    <p className="text-[11px] text-neutral-400 mt-2 font-medium">
                      ~{Math.round((featuredBook.pages * featuredBook.progress) / 100)} of {featuredBook.pages} pages
                    </p>
                  )}

                  <div className="flex items-center gap-3 mt-6">
                    <button
                      type="button"
                      onClick={() => openReader(featuredBook)}
                      className="bg-neutral-900 hover:bg-neutral-800 text-white text-sm font-semibold px-6 py-3 rounded-2xl shadow-[0_8px_20px_-4px_rgba(0,0,0,0.25)] hover:shadow-[0_12px_24px_-4px_rgba(0,0,0,0.3)] transition-all flex items-center justify-center gap-2 hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
                    >
                      <BookOpen size={16} />
                      <span>{featuredBook.progress > 0 ? 'Continue' : 'Start reading'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedBook(featuredBook)}
                      className="bg-white hover:bg-neutral-50 text-neutral-800 border border-neutral-200 hover:border-neutral-300 text-sm font-semibold px-5 py-3 rounded-2xl shadow-2xs transition-all hover:scale-[1.01] active:scale-[0.99] cursor-pointer flex items-center justify-center"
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
            className="lithub-card rounded-2xl md:rounded-3xl p-6 md:p-10 w-full flex flex-col items-center justify-center text-center"
          >
            <div className="w-12 h-12 rounded-2xl bg-[#F6F2EE] md:bg-neutral-100 text-[#81766D] md:text-neutral-700 flex items-center justify-center mb-3">
              <BookOpen size={22} className="stroke-[1.7]" />
            </div>
            <span className="text-xs font-medium text-[#81766D] md:text-neutral-600 uppercase tracking-wider mb-1.5">
              No active read
            </span>
            <h2 className="font-serif md:font-sans text-xl md:text-3xl font-semibold md:font-bold text-[#38312B] md:text-neutral-900 mb-2">
              Pick your next book
            </h2>
            <p className="text-[#81766D] md:text-neutral-500 text-sm max-w-md mb-5 leading-relaxed">
              You have {wantToReadCount} {wantToReadCount === 1 ? 'book' : 'books'} in <strong>Want to Read</strong>. Open one to start reading and track your progress here.
            </p>
            <div className="flex flex-col sm:flex-row w-full sm:w-auto items-stretch sm:items-center justify-center gap-2.5">
              <a
                href="#want-to-read-section"
                className="min-h-[46px] inline-flex items-center justify-center gap-2 bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white px-5 py-2.5 rounded-xl text-sm font-medium transition"
              >
                <BookOpen size={15} />
                <span>View Want to Read</span>
              </a>
              <button
                type="button"
                onClick={() => setAddOpen(true)}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 border border-[#EAE4DE] md:border-neutral-300 text-[#38312B] md:text-neutral-800 px-4 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer"
              >
                <Plus size={15} />
                <span>Add book</span>
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            className="lithub-card rounded-2xl md:rounded-3xl p-8 md:p-12 w-full flex flex-col items-center justify-center text-center"
          >
            <div className="w-12 h-12 rounded-2xl bg-[#F6F2EE] md:bg-neutral-100 text-[#81766D] md:text-neutral-500 flex items-center justify-center mb-3">
              <BookOpen size={24} className="stroke-[1.6]" />
            </div>
            <h2 className="font-serif md:font-sans text-xl md:text-3xl font-semibold md:font-bold text-[#38312B] md:text-neutral-900 mb-2">
              Your library is empty
            </h2>
            <p className="text-[#81766D] md:text-neutral-500 text-sm max-w-md mb-5 leading-relaxed">
              Add your first physical, PDF, or EPUB book to track your reading, quotes, and notes.
            </p>
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="min-h-[46px] w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white px-6 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer"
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
              <h3 className="font-serif md:font-sans text-[19px] md:text-lg font-semibold md:font-bold text-[#38312B] md:text-neutral-900 tracking-tight leading-snug">
                Other Books in Progress
              </h3>
              <p className="text-[13px] text-[#81766D] md:text-neutral-500 mt-0.5">
                Tap any book to view details
              </p>
            </div>

            <div className="divide-y divide-[#EAE4DE] md:divide-neutral-200/80">
              {visibleOtherBooks.map((other) => (
                <button
                  type="button"
                  key={other.id}
                  onClick={() => setSelectedBook(other)}
                  aria-label={`View details for ${other.title}`}
                  className="w-full py-3.5 flex items-center gap-3.5 text-left cursor-pointer active:opacity-80 transition-opacity group"
                >
                  <div className="w-11 h-[66px] rounded-md bg-[#F6F2EE] md:bg-neutral-100 overflow-hidden flex-shrink-0 relative shadow-[0_2px_8px_rgba(56,49,43,0.1)]">
                    {other.coverImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={other.coverImage} alt={other.title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[#A49A91]">
                        <BookOpen size={15} />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-serif md:font-sans text-[16px] md:text-[15px] font-semibold text-[#38312B] md:text-neutral-900 leading-snug truncate group-hover:underline decoration-[#C4BBB2]">
                      {other.title}
                    </p>
                    <p className="text-[13px] text-[#81766D] md:text-neutral-500 truncate mt-0.5 mb-2">
                      {other.author}
                    </p>
                    <div className="flex items-center gap-2.5">
                      <div className="flex-1 bg-[#EAE4DE] md:bg-neutral-200/80 rounded-full h-1.5 overflow-hidden">
                        <div
                          className="bg-[#38312B] md:bg-neutral-800 h-full rounded-full transition-all"
                          style={{ width: `${other.progress}%` }}
                        />
                      </div>
                      <span className="text-[12px] font-medium text-[#81766D] md:text-neutral-600 tabular-nums shrink-0">
                        {other.progress}%
                      </span>
                    </div>
                  </div>
                  <ChevronRight
                    size={16}
                    className="text-[#C4BBB2] md:text-neutral-400 flex-shrink-0 group-hover:translate-x-0.5 transition-transform"
                  />
                </button>
              ))}
            </div>

            {hasMoreOtherBooks && (
              <div className="pt-2 border-t border-[#EAE4DE] md:border-neutral-200/80">
                <Link
                  href="/reading"
                  className="inline-flex items-center gap-1 min-h-[40px] text-[13.5px] font-medium text-[#38312B] md:text-neutral-900 hover:underline decoration-[#C4BBB2] transition-colors"
                >
                  <span>View all books</span>
                  <ChevronRight size={15} className="text-[#81766D] md:text-neutral-500" />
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
