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
  computeReadingDurationDays,
  formatReadingDurationDays,
} from '@/lib/reading-lifecycle'
import {
  computeMonthCalendar,
  formatReadingDuration,
  MONTH_FULL_NAMES,
  WEEKDAY_ABBR,
  type CalendarActivityFilter,
} from '@/lib/statistics'

const FILTERS: { value: CalendarActivityFilter; label: string }[] = [
  { value: 'all', label: 'All Activity' },
  { value: 'reading', label: 'Reading Activity' },
  { value: 'finished', label: 'Finish Dates' },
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

  const navigateToMonth = (nextYear: number, nextMonth: number) => {
    setViewYear(nextYear)
    setViewMonth(nextMonth)
    if (nextYear === currentYear && nextMonth === currentMonthIndex) {
      setSelectedDateKey(todayKey)
    } else {
      const firstKey = `${nextYear}-${String(nextMonth + 1).padStart(2, '0')}-01`
      setSelectedDateKey(firstKey)
    }
  }

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      navigateToMonth(viewYear - 1, 11)
    } else {
      navigateToMonth(viewYear, viewMonth - 1)
    }
  }

  const handleNextMonth = () => {
    if (isCurrentMonthView) return
    if (viewMonth === 11) {
      navigateToMonth(viewYear + 1, 0)
    } else {
      navigateToMonth(viewYear, viewMonth + 1)
    }
  }

  const handleGoToday = () => {
    setViewYear(currentYear)
    setViewMonth(currentMonthIndex)
    setSelectedDateKey(todayKey)
  }

  if (
    combineLoadingFlags(isLoading, isLoadingData && !hasLoadedData) ||
    (!isAuthenticated && !isGuest)
  ) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 border-[3px] border-[#111111] md:border-neutral-900 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-[#525252] font-medium">Loading book calendar...</p>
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
        <div className="max-w-5xl mx-auto space-y-5 md:lithub-card md:rounded-3xl md:p-8">
          <header className="space-y-3.5">
            <Link
              href="/stats"
              className="inline-flex items-center gap-1.5 min-h-[40px] -ml-1.5 px-1.5 text-[13.5px] font-medium text-[#525252] hover:text-[#111111] transition-colors"
            >
              <ArrowLeft size={16} className="stroke-[1.9]" />
              <span>Statistics</span>
            </Link>

            <div>
              <h1 className="font-serif md:font-sans text-[28px] md:text-2xl font-semibold md:font-bold text-[#111111] md:text-neutral-900 leading-[1.15] tracking-tight">
                Book Calendar
              </h1>
              <p className="text-[#525252] md:text-neutral-500 text-[14px] md:text-[13px] mt-1">
                Your daily reading journey
              </p>
            </div>

            {/* Month navigation + Today + Compact filter */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  aria-label="Previous month"
                  className="w-9 h-9 rounded-xl bg-[#F4EFEA]/80 md:bg-white border border-[#E5E5E5] flex items-center justify-center text-[#111111] cursor-pointer"
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="min-w-[146px] text-center font-serif text-[17px] font-semibold text-[#111111] tabular-nums">
                  {MONTH_FULL_NAMES[viewMonth]} {viewYear}
                </span>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  disabled={isCurrentMonthView}
                  aria-label="Next month"
                  className="w-9 h-9 rounded-xl bg-[#F4EFEA]/80 md:bg-white border border-[#E5E5E5] disabled:opacity-35 flex items-center justify-center text-[#111111] cursor-pointer"
                >
                  <ChevronRight size={16} />
                </button>
                <button
                  type="button"
                  onClick={handleGoToday}
                  disabled={isCurrentMonthView && selectedDateKey === todayKey}
                  className="ml-1 min-h-[36px] px-3 rounded-xl bg-[#F4EFEA] border border-[#E5E5E5] disabled:opacity-45 text-xs font-medium text-[#111111] cursor-pointer"
                >
                  Today
                </button>
              </div>

              <div
                className="inline-flex items-center rounded-xl bg-[#F4EFEA]/80 border border-[#E5E5E5] p-1 self-start sm:self-auto"
                role="tablist"
                aria-label="Calendar activity filter"
              >
                {FILTERS.map((f) => {
                  const active = filter === f.value
                  return (
                    <button
                      key={f.value}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setFilter(f.value)}
                      className={`min-h-[32px] px-2.5 sm:px-3 py-1 rounded-lg text-[12px] transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#111111] text-[#FFFFFF] font-medium'
                          : 'text-[#525252] hover:text-[#111111]'
                      }`}
                    >
                      {f.label}
                    </button>
                  )
                })}
              </div>
            </div>
          </header>

          {viewState === 'error' ? (
            <div className="text-center py-12 px-4">
              <AlertCircle size={22} className="text-[#111111] mx-auto mb-2" />
              <p className="text-sm text-[#111111] mb-3">{loadError}</p>
              <button
                type="button"
                onClick={() => refresh()}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#111111] text-[#FFFFFF] text-xs font-medium cursor-pointer"
              >
                Try again
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-5 items-start">
              {/* Real 7-column Monthly Calendar Grid */}
              <div className="bg-[#FFFFFF] rounded-2xl border border-[#E5E5E5] lithub-surface p-2.5 sm:p-4">
                <div className="grid grid-cols-7 gap-1 mb-1.5">
                  {WEEKDAY_ABBR.map((d) => (
                    <div
                      key={d}
                      className="text-center text-[11px] font-medium text-[#525252] py-1"
                    >
                      {d}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-1">
                  {cells.map((cell) => {
                    const isSelected = cell.dateKey === selectedDateKey
                    const visibleFinished = cell.displayBooks.slice(0, 2)
                    const extraFinished = cell.displayBooks.length > 2 ? cell.displayBooks.length - 2 : 0
                    const showReadingDot =
                      cell.isCurrentMonth &&
                      (cell.hasReadingActivity || cell.hasStartedBooks) &&
                      (filter === 'all' || filter === 'reading')
                    const showFinishedCovers =
                      cell.isCurrentMonth &&
                      visibleFinished.length > 0 &&
                      (filter === 'all' || filter === 'finished')

                    return (
                      <button
                        key={cell.dateKey}
                        type="button"
                        disabled={!cell.isCurrentMonth || cell.isFuture}
                        onClick={() => setSelectedDateKey(cell.dateKey)}
                        aria-label={`${cell.dateKey}${cell.isVisibleUnderFilter ? ', has reading activity' : ''}`}
                        aria-pressed={isSelected}
                        className={`relative min-h-[68px] sm:min-h-[86px] rounded-xl p-1 sm:p-1.5 flex flex-col items-center justify-between border transition-colors ${
                          !cell.isCurrentMonth
                            ? 'bg-[#FAFAFA]/60 border-transparent text-[#C8BFB6] cursor-default'
                            : cell.isFuture
                            ? 'bg-[#FFFFFF] border-transparent text-[#C8BFB6] cursor-default'
                            : isSelected
                            ? 'bg-[#F4EFEA] border-[#111111] cursor-pointer'
                            : cell.isToday
                            ? 'bg-[#FAFAFA] border-[#111111]/40 hover:bg-[#F4EFEA]/70 cursor-pointer'
                            : 'bg-[#FFFFFF] border-[#F0F0F0]/80 hover:bg-[#FAFAFA] cursor-pointer'
                        }`}
                      >
                        {/* Day Number + Discreet Reading Dot */}
                        <div className="w-full flex items-center justify-between px-0.5">
                          <span
                            className={`text-[11px] sm:text-[12px] leading-none tabular-nums ${
                              !cell.isCurrentMonth || cell.isFuture
                                ? 'text-[#C8BFB6]'
                                : cell.isToday
                                ? 'font-bold text-[#111111]'
                                : 'font-medium text-[#404040]'
                            }`}
                          >
                            {cell.dayNumber}
                          </span>
                          {showReadingDot && (
                            <span
                              title="Reading activity"
                              className="w-1.5 h-1.5 rounded-full bg-[#525252]"
                            />
                          )}
                        </div>

                        {/* Finished Book Cover Thumbnail(s) — ONLY when book finished on this date */}
                        {showFinishedCovers ? (
                          <div className="relative flex items-center justify-center w-full mt-1">
                            <div className="flex items-center justify-center -space-x-2">
                              {visibleFinished.map((b) => (
                                <div
                                  key={b.id}
                                  className="relative w-7 h-[42px] sm:w-8 sm:h-12 rounded-[4px] overflow-hidden bg-[#F5F5F5] border border-[#E5E5E5] shadow-2xs shrink-0"
                                >
                                  {b.coverImage ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={b.coverImage}
                                      alt={b.title}
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <div className="w-full h-full flex items-center justify-center text-[#737373]">
                                      <BookOpen size={10} />
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                            {extraFinished > 0 && (
                              <span className="absolute -bottom-0.5 right-0 bg-[#111111] text-[#FFFFFF] text-[9px] font-semibold px-1 rounded leading-tight tabular-nums">
                                +{extraFinished}
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="h-[42px] sm:h-12" />
                        )}
                      </button>
                    )
                  })}
                </div>

                {/* Compact Legend */}
                <div className="flex items-center gap-5 pt-3 mt-3 border-t border-[#F0F0F0] text-[11.5px] text-[#525252]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#525252]" />
                    Reading activity
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-3.5 rounded-[2px] bg-[#111111]" />
                    Book finished
                  </span>
                </div>
              </div>

              {/* Contextual Day Details Panel (Right sidebar on desktop, bottom panel on mobile) */}
              <aside
                aria-label="Selected date details"
                className="bg-[#FFFFFF] rounded-2xl border border-[#E5E5E5] lithub-surface p-4 sm:p-5 space-y-4"
              >
                <div>
                  <h2 className="font-serif text-[19px] font-semibold text-[#111111] leading-snug">
                    {formattedSelectedDate}
                  </h2>
                  {selectedCell &&
                    (selectedCell.hasReadingActivity ||
                      selectedCell.hasStartedBooks ||
                      selectedCell.hasFinishedBooks) && (
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#525252] tabular-nums mt-1.5">
                      <span>{selectedCell.pagesRead} pages</span>
                      <span className="text-[#D4D4D4]">·</span>
                      <span>{formatReadingDuration(selectedCell.totalSeconds)}</span>
                      <span className="text-[#D4D4D4]">·</span>
                      <span>
                        {selectedCell.sessions.length}{' '}
                        {selectedCell.sessions.length === 1 ? 'session' : 'sessions'}
                      </span>
                    </div>
                  )}
                </div>

                {!selectedCell ||
                (!selectedCell.hasReadingActivity &&
                  !selectedCell.hasStartedBooks &&
                  !selectedCell.hasFinishedBooks) ? (
                  <div className="py-6 border-t border-[#F0F0F0] text-center">
                    <p className="text-[13.5px] text-[#525252]">
                      No reading activity recorded on this day.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4 border-t border-[#F0F0F0] pt-4">
                    {selectedCell.startedBooks.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#525252] flex items-center gap-1.5">
                          <BookOpen size={13} className="text-[#525252]" />
                          Books started
                        </p>
                        <div className="divide-y divide-[#E5E5E5]">
                          {selectedCell.startedBooks.map((book) => (
                            <button
                              key={book.id}
                              type="button"
                              onClick={() => setSelectedBook(book)}
                              className="w-full py-2.5 flex items-center gap-3 text-left cursor-pointer group"
                            >
                              <div className="w-9 h-[54px] rounded bg-[#F5F5F5] overflow-hidden shrink-0">
                                {book.coverImage ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img src={book.coverImage} alt={book.title} className="w-full h-full object-cover" />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-[#737373]">
                                    <BookOpen size={13} />
                                  </div>
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="font-serif text-[15px] font-semibold text-[#111111] truncate group-hover:underline">
                                  {book.title}
                                </p>
                                <p className="text-xs text-[#525252] truncate">{book.author}</p>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedCell.finishedBooks.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#525252] flex items-center gap-1.5">
                          <CheckCircle2 size={13} className="text-[#111111]" />
                          Books finished
                        </p>
                        <div className="divide-y divide-[#E5E5E5]">
                          {selectedCell.finishedBooks.map((book) => {
                            const durLabel = formatReadingDurationDays(
                              computeReadingDurationDays(book.dateStarted, book.dateFinished)
                            )
                            return (
                              <button
                                key={book.id}
                                type="button"
                                onClick={() => setSelectedBook(book)}
                                className="w-full py-2.5 flex items-center gap-3 text-left cursor-pointer group"
                              >
                                <div className="w-9 h-[54px] rounded bg-[#F5F5F5] overflow-hidden shrink-0">
                                  {book.coverImage ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={book.coverImage} alt={book.title} className="w-full h-full object-cover" />
                                  ) : (
                                    <div className="w-full h-full flex items-center justify-center text-[#737373]">
                                      <BookOpen size={13} />
                                    </div>
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="font-serif text-[15px] font-semibold text-[#111111] truncate group-hover:underline">
                                    {book.title}
                                  </p>
                                  <p className="text-xs text-[#525252] truncate">
                                    {book.author}
                                    {durLabel ? ` · ${durLabel}` : ''}
                                  </p>
                                </div>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}

                    {selectedCell.sessions.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#525252] flex items-center gap-1.5">
                          <Clock size={13} className="text-[#525252]" />
                          Reading sessions
                        </p>
                        <div className="divide-y divide-[#E5E5E5]">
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
                                  <div className="w-9 h-[54px] rounded bg-[#F5F5F5] overflow-hidden shrink-0">
                                    {book?.coverImage ? (
                                      // eslint-disable-next-line @next/next/no-img-element
                                      <img src={book.coverImage} alt={book.title} className="w-full h-full object-cover" />
                                    ) : (
                                      <div className="w-full h-full flex items-center justify-center text-[#737373]">
                                        <BookOpen size={13} />
                                      </div>
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="font-serif text-[15px] font-semibold text-[#111111] truncate group-hover:underline">
                                      {book?.title || 'Book'}
                                    </p>
                                    <p className="text-xs text-[#525252] truncate">
                                      {book?.author || ''}
                                    </p>
                                  </div>
                                </div>
                                <div className="text-right text-xs text-[#525252] tabular-nums shrink-0">
                                  <p className="font-medium text-[#111111]">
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
              </aside>
            </div>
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
