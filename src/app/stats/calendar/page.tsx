'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  Clock,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import BookDetailModal from '@/components/BookDetailModal'
import { useAuth } from '@/lib/auth-context'
import { useApp } from '@/lib/context'
import type { Book } from '@/lib/store'
import { combineLoadingFlags, resolveAsyncViewState } from '@/lib/ui-state'
import { formatLocalDateKey, parseLocalDateKey } from '@/lib/reading-streak'
import {
  computeMonthCalendar,
  formatReadingDuration,
  MONTH_FULL_NAMES,
  WEEKDAY_ABBR,
  type CalendarActivityFilter,
} from '@/lib/statistics'

const FILTERS: { value: CalendarActivityFilter; label: string }[] = [
  { value: 'all', label: 'All activity' },
  { value: 'reading', label: 'Reading activity' },
  { value: 'finished', label: 'Finish dates' },
]

export default function BookCalendarPage() {
  const { isAuthenticated, isGuest, isLoading } = useAuth()
  const { data, isLoadingData, hasLoadedData, loadError, refresh } = useApp()
  const router = useRouter()

  const now = useMemo(() => new Date(), [])
  const currentYear = now.getFullYear()
  const currentMonthIndex = now.getMonth()
  const todayKey = formatLocalDateKey(now)

  const [viewYear, setViewYear] = useState(currentYear)
  const [viewMonth, setViewMonth] = useState(currentMonthIndex)
  const [filter, setFilter] = useState<CalendarActivityFilter>('all')
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey)
  const [selectedBook, setSelectedBook] = useState<Book | null>(null)

  useEffect(() => {
    if (!isLoading && !isAuthenticated && !isGuest) {
      router.replace('/')
    }
  }, [isAuthenticated, isGuest, isLoading, router])

  const cells = useMemo(
    () => computeMonthCalendar(data.books, data.sessions, viewYear, viewMonth, filter, now),
    [data.books, data.sessions, viewYear, viewMonth, filter, now]
  )

  const selectedCell = useMemo(
    () => cells.find((c) => c.dateKey === selectedDateKey) || null,
    [cells, selectedDateKey]
  )

  const isCurrentMonthView = viewYear === currentYear && viewMonth === currentMonthIndex

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1)
      setViewMonth(11)
    } else {
      setViewMonth((m) => m - 1)
    }
  }

  const handleNextMonth = () => {
    if (isCurrentMonthView) return
    if (viewMonth === 11) {
      setViewYear((y) => y + 1)
      setViewMonth(0)
    } else {
      setViewMonth((m) => m + 1)
    }
  }

  if (
    combineLoadingFlags(isLoading, isLoadingData && !hasLoadedData) ||
    (!isAuthenticated && !isGuest)
  ) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 border-[3px] border-[#38312B] md:border-neutral-900 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-[#81766D] font-medium">Loading book calendar...</p>
      </div>
    )
  }

  const viewState = resolveAsyncViewState({
    isLoading: isLoadingData,
    hasLoaded: hasLoadedData,
    error: loadError,
    itemCount: 1,
  })

  const formattedSelectedDate = (() => {
    const dt = parseLocalDateKey(selectedDateKey)
    if (!dt) return selectedDateKey
    return dt.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    })
  })()

  return (
    <div className="min-h-screen w-full flex flex-col">
      <Navbar />
      <main className="flex-1 w-full pt-5 md:pt-24 pb-24 md:pb-12 px-4 sm:px-6">
        <div className="max-w-4xl mx-auto space-y-5 md:lithub-card md:rounded-3xl md:p-8">
          <header className="space-y-3">
            <Link
              href="/stats"
              className="inline-flex items-center gap-1.5 min-h-[40px] -ml-1.5 px-1.5 text-[13.5px] font-medium text-[#81766D] hover:text-[#38312B] transition-colors"
            >
              <ArrowLeft size={16} className="stroke-[1.9]" />
              <span>Statistics</span>
            </Link>

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <h1 className="font-serif md:font-sans text-[28px] md:text-2xl font-semibold md:font-bold text-[#38312B] md:text-neutral-900 leading-[1.15] tracking-tight">
                  Book Calendar
                </h1>
                <p className="text-[#81766D] md:text-neutral-500 text-[14px] md:text-[13px] mt-1">
                  How was your month with books?
                </p>
              </div>

              {/* Month Navigation */}
              <div className="flex items-center justify-between sm:justify-end gap-2">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  aria-label="Previous month"
                  className="w-10 h-10 rounded-xl bg-[#F4EFEA]/80 md:bg-white border border-[#EAE4DE] flex items-center justify-center text-[#38312B] cursor-pointer"
                >
                  <ChevronLeft size={17} />
                </button>
                <span className="min-w-[144px] text-center font-serif md:font-sans text-[16px] font-semibold text-[#38312B] tabular-nums">
                  {MONTH_FULL_NAMES[viewMonth]} {viewYear}
                </span>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  disabled={isCurrentMonthView}
                  aria-label="Next month"
                  className="w-10 h-10 rounded-xl bg-[#F4EFEA]/80 md:bg-white border border-[#EAE4DE] disabled:opacity-35 flex items-center justify-center text-[#38312B] cursor-pointer"
                >
                  <ChevronRight size={17} />
                </button>
              </div>
            </div>

            {/* Activity Filter */}
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Calendar activity filter">
              {FILTERS.map((f) => {
                const active = filter === f.value
                return (
                  <button
                    key={f.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilter(f.value)}
                    className={`min-h-[36px] px-3 py-1.5 rounded-xl text-[12.5px] transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#38312B] text-[#FBF9F7] font-medium'
                        : 'bg-[#F4EFEA]/80 text-[#81766D] border border-[#EAE4DE] hover:text-[#38312B]'
                    }`}
                  >
                    {f.label}
                  </button>
                )
              })}
            </div>
          </header>

          {viewState === 'error' ? (
            <div className="text-center py-12 px-4">
              <AlertCircle size={22} className="text-[#8A2C2C] mx-auto mb-2" />
              <p className="text-sm text-[#38312B] mb-3">{loadError}</p>
              <button
                type="button"
                onClick={() => refresh()}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#38312B] text-[#FBF9F7] text-xs font-medium cursor-pointer"
              >
                Try again
              </button>
            </div>
          ) : (
            <>
              {/* Calendar Grid */}
              <div className="bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] p-2.5 sm:p-4">
                <div className="grid grid-cols-7 gap-1 mb-2">
                  {WEEKDAY_ABBR.map((d) => (
                    <div
                      key={d}
                      className="text-center text-[11px] font-medium text-[#81766D] py-1"
                    >
                      {d}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-1">
                  {cells.map((cell) => {
                    const isSelected = cell.dateKey === selectedDateKey
                    const primaryCover = cell.displayBooks.find((b) => b.coverImage)?.coverImage
                    const extraCount = cell.displayBooks.length > 1 ? cell.displayBooks.length - 1 : 0

                    return (
                      <button
                        key={cell.dateKey}
                        type="button"
                        disabled={!cell.isCurrentMonth || cell.isFuture}
                        onClick={() => setSelectedDateKey(cell.dateKey)}
                        aria-label={`${cell.dateKey}${cell.isVisibleUnderFilter ? ', has activity' : ''}`}
                        className={`relative min-h-[62px] sm:min-h-[76px] rounded-xl p-1 flex flex-col items-center justify-between transition-colors ${
                          !cell.isCurrentMonth
                            ? 'opacity-20 cursor-default'
                            : cell.isFuture
                            ? 'opacity-40 cursor-default'
                            : isSelected
                            ? 'bg-[#F4EFEA] ring-[1.5px] ring-[#38312B] cursor-pointer'
                            : 'hover:bg-[#FAF8F5] cursor-pointer'
                        }`}
                      >
                        <div className="w-full flex items-center justify-between px-0.5">
                          <span
                            className={`text-[11px] leading-none tabular-nums ${
                              cell.isToday
                                ? 'font-bold text-[#38312B]'
                                : 'font-normal text-[#81766D]'
                            }`}
                          >
                            {cell.dayNumber}
                          </span>
                          {cell.isVisibleUnderFilter && (
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                cell.hasFinishedBooks ? 'bg-[#38312B]' : 'bg-[#81766D]'
                              }`}
                            />
                          )}
                        </div>

                        {cell.isVisibleUnderFilter && cell.displayBooks.length > 0 ? (
                          <div className="relative w-7 h-10 sm:w-8 sm:h-11 rounded overflow-hidden bg-[#F3EFE8] border border-[#EAE4DE] shadow-2xs">
                            {primaryCover ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={primaryCover}
                                alt={cell.displayBooks[0].title}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-[#A49A91]">
                                <BookOpen size={11} />
                              </div>
                            )}
                            {extraCount > 0 && (
                              <span className="absolute bottom-0 right-0 bg-[#38312B]/90 text-[#FBF9F7] text-[9px] font-semibold px-1 leading-tight rounded-tl">
                                +{extraCount}
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="h-10 sm:h-11" />
                        )}
                      </button>
                    )
                  })}
                </div>

                {/* Compact Legend */}
                <div className="flex items-center gap-4 pt-3 mt-3 border-t border-[#F0EAE4] text-[11.5px] text-[#81766D]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#81766D]" />
                    Reading session
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#38312B]" />
                    Book finished
                  </span>
                </div>
              </div>

              {/* Contextual Day Detail Panel */}
              <section
                aria-label="Selected day details"
                className="bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-serif text-[19px] font-semibold text-[#38312B]">
                    {formattedSelectedDate}
                  </h2>
                  {selectedCell && (selectedCell.hasReadingActivity || selectedCell.hasFinishedBooks) && (
                    <div className="flex items-center gap-3 text-xs text-[#81766D] tabular-nums">
                      <span>{selectedCell.pagesRead} pages</span>
                      <span>·</span>
                      <span>{formatReadingDuration(selectedCell.totalSeconds)}</span>
                      <span>·</span>
                      <span>{selectedCell.sessions.length} sessions</span>
                    </div>
                  )}
                </div>

                {!selectedCell || (!selectedCell.hasReadingActivity && !selectedCell.hasFinishedBooks) ? (
                  <p className="text-[13.5px] text-[#81766D] py-2">
                    No recorded reading activity on this day.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {/* Books finished on this date */}
                    {selectedCell.finishedBooks.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#81766D] flex items-center gap-1.5">
                          <CheckCircle2 size={13} className="text-[#38312B]" />
                          Finished on this day
                        </p>
                        <div className="divide-y divide-[#EAE4DE]">
                          {selectedCell.finishedBooks.map((book) => (
                            <button
                              key={book.id}
                              type="button"
                              onClick={() => setSelectedBook(book)}
                              className="w-full py-2.5 flex items-center gap-3 text-left cursor-pointer group"
                            >
                              <div className="w-9 h-[54px] rounded bg-[#F6F2EE] overflow-hidden shrink-0">
                                {book.coverImage ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img src={book.coverImage} alt={book.title} className="w-full h-full object-cover" />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-[#A49A91]">
                                    <BookOpen size={13} />
                                  </div>
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="font-serif text-[15px] font-semibold text-[#38312B] truncate group-hover:underline">
                                  {book.title}
                                </p>
                                <p className="text-xs text-[#81766D] truncate">{book.author}</p>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Sessions recorded on this date */}
                    {selectedCell.sessions.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#81766D] flex items-center gap-1.5">
                          <Clock size={13} className="text-[#81766D]" />
                          Reading sessions
                        </p>
                        <div className="divide-y divide-[#EAE4DE]">
                          {selectedCell.sessions.map((session) => {
                            const book = data.books.find((b) => b.id === session.bookId)
                            return (
                              <button
                                key={session.id}
                                type="button"
                                disabled={!book}
                                onClick={() => book && setSelectedBook(book)}
                                className="w-full py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer disabled:cursor-default group"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="w-9 h-[54px] rounded bg-[#F6F2EE] overflow-hidden shrink-0">
                                    {book?.coverImage ? (
                                      // eslint-disable-next-line @next/next/no-img-element
                                      <img src={book.coverImage} alt={book.title} className="w-full h-full object-cover" />
                                    ) : (
                                      <div className="w-full h-full flex items-center justify-center text-[#A49A91]">
                                        <BookOpen size={13} />
                                      </div>
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="font-serif text-[15px] font-semibold text-[#38312B] truncate group-hover:underline">
                                      {book?.title || 'Book'}
                                    </p>
                                    <p className="text-xs text-[#81766D] truncate">
                                      {book?.author || ''}
                                    </p>
                                  </div>
                                </div>
                                <div className="text-right text-xs text-[#81766D] tabular-nums shrink-0">
                                  <p className="font-medium text-[#38312B]">
                                    {formatReadingDuration(session.seconds ?? session.minutes * 60)}
                                  </p>
                                  <p>{session.pagesRead} pages</p>
                                </div>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </main>
      <Footer />

      {selectedBook && (
        <BookDetailModal
          book={data.books.find((b) => b.id === selectedBook.id) || selectedBook}
          onClose={() => setSelectedBook(null)}
        />
      )}
    </div>
  )
}
