'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowLeft,
  BookOpen,
  AlertCircle,
  Trash2,
} from 'lucide-react'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import BookDetailModal from '@/components/BookDetailModal'
import { useAuth } from '@/lib/auth-context'
import { useApp } from '@/lib/context'
import type { Book } from '@/lib/store'
import { combineLoadingFlags, resolveAsyncViewState } from '@/lib/ui-state'
import { formatLocalDateKey, parseLocalDateKey } from '@/lib/reading-streak'
import { computeDailyStats, formatReadingDuration } from '@/lib/statistics'
import { useReadingGoalsAndPlans } from '@/lib/use-reading-goals'

export default function DailyStatisticsPage() {
  const { isAuthenticated, isGuest, isLoading } = useAuth()
  const { data, isLoadingData, hasLoadedData, loadError, refresh } = useApp()
  const {
    dailyGoal,
    isLoading: goalsLoading,
    hasLoaded: goalsLoaded,
    saveGoal,
    deleteGoal,
  } = useReadingGoalsAndPlans()
  const router = useRouter()

  const todayKey = useMemo(() => formatLocalDateKey(new Date()), [])
  const [selectedBook, setSelectedBook] = useState<Book | null>(null)
  const [editingGoal, setEditingGoal] = useState(false)
  const [goalInput, setGoalInput] = useState('')
  const [goalSaving, setGoalSaving] = useState(false)
  const [goalError, setGoalError] = useState<string | null>(null)

  useEffect(() => {
    if (!isLoading && !isAuthenticated && !isGuest) {
      router.replace('/')
    }
  }, [isAuthenticated, isGuest, isLoading, router])

  const stats = useMemo(
    () => computeDailyStats(data.books, data.sessions, todayKey, dailyGoal),
    [data.books, data.sessions, todayKey, dailyGoal]
  )

  const handleSaveDailyGoal = async (e: React.FormEvent) => {
    e.preventDefault()
    const num = Number(goalInput)
    if (!Number.isInteger(num) || num < 1 || num > 100000) {
      setGoalError('Enter a whole number of pages (at least 1).')
      return
    }
    setGoalSaving(true)
    setGoalError(null)
    const res = await saveGoal({ scope: 'daily', periodKey: 'default', targetPages: num })
    setGoalSaving(false)
    if (!res.ok) {
      setGoalError(res.error || 'Could not save daily goal.')
      return
    }
    setEditingGoal(false)
  }

  const handleRemoveDailyGoal = async () => {
    setGoalSaving(true)
    await deleteGoal('daily', 'default')
    setGoalSaving(false)
    setEditingGoal(false)
  }

  if (
    combineLoadingFlags(isLoading, isLoadingData && !hasLoadedData, goalsLoading && !goalsLoaded) ||
    (!isAuthenticated && !isGuest)
  ) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 border-[3px] border-[#111111] md:border-neutral-900 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-[#525252] font-medium">Loading daily statistics...</p>
      </div>
    )
  }

  const viewState = resolveAsyncViewState({
    isLoading: isLoadingData,
    hasLoaded: hasLoadedData,
    error: loadError,
    itemCount: 1,
  })

  const formattedDate = (() => {
    const dt = parseLocalDateKey(todayKey)
    if (!dt) return todayKey
    return dt.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    })
  })()

  // Circular SVG ring parameters
  const ringRadius = 46
  const ringCircumference = 2 * Math.PI * ringRadius
  const goalPct = stats.goalProgress ? stats.goalProgress.percent : 0
  const ringOffset = ringCircumference * (1 - goalPct / 100)

  return (
    <div className="min-h-screen w-full flex flex-col">
      <Navbar />
      <main className="flex-1 w-full pt-5 md:pt-24 pb-24 md:pb-12 px-4 sm:px-6">
        <div className="max-w-4xl mx-auto space-y-5 md:lithub-card md:rounded-3xl md:p-8">
          <header className="space-y-3">
            <Link
              href="/stats"
              className="inline-flex items-center gap-1.5 min-h-[40px] -ml-1.5 px-1.5 text-[13.5px] font-medium text-[#525252] hover:text-[#111111] transition-colors"
            >
              <ArrowLeft size={16} className="stroke-[1.9]" />
              <span>Statistics</span>
            </Link>

            <div>
              <h1 className="font-serif md:font-sans text-[28px] md:text-2xl font-semibold md:font-bold text-[#111111] md:text-neutral-900 leading-[1.15] tracking-tight">
                Daily Statistics
              </h1>
              <p className="text-[#525252] md:text-neutral-500 text-[14px] md:text-[13px] mt-1">
                {formattedDate}
              </p>
            </div>
          </header>

          {viewState === 'error' ? (
            <div className="text-center py-12">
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
            <>
              {/* Daily Goal Circular Progress Card */}
              <section className="bg-[#FFFFFF] rounded-2xl border border-[#E5E5E5] lithub-surface p-4 sm:p-5">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
                      <svg className="w-24 h-24 -rotate-90" viewBox="0 0 112 112" aria-hidden="true">
                        <circle
                          cx="56"
                          cy="56"
                          r={ringRadius}
                          fill="none"
                          stroke="#F5F5F5"
                          strokeWidth="8"
                        />
                        {stats.goalProgress && (
                          <circle
                            cx="56"
                            cy="56"
                            r={ringRadius}
                            fill="none"
                            stroke="#111111"
                            strokeWidth="8"
                            strokeLinecap="round"
                            strokeDasharray={ringCircumference}
                            strokeDashoffset={ringOffset}
                            className="transition-all duration-500"
                          />
                        )}
                      </svg>
                      <span className="absolute font-serif text-[20px] font-semibold text-[#111111] tabular-nums">
                        {stats.goalProgress ? `${stats.goalProgress.percent}%` : '—'}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <h2 className="font-serif text-[18px] font-semibold text-[#111111]">
                        Daily Goal
                      </h2>
                      {stats.goalProgress ? (
                        <>
                          <p className="text-sm font-medium text-[#111111] tabular-nums">
                            {stats.goalProgress.completedPages} / {stats.goalProgress.targetPages} pages
                          </p>
                          <p className="text-xs text-[#525252] tabular-nums">
                            {stats.goalProgress.remainingPages === 0
                              ? 'Daily goal reached'
                              : `${stats.goalProgress.remainingPages} pages remaining`}
                          </p>
                        </>
                      ) : (
                        <p className="text-xs text-[#525252]">
                          Set a daily page target to track your daily progress.
                        </p>
                      )}
                    </div>
                  </div>

                  {!editingGoal && (
                    <button
                      type="button"
                      onClick={() => {
                        setGoalInput(dailyGoal?.targetPages ? String(dailyGoal.targetPages) : '')
                        setGoalError(null)
                        setEditingGoal(true)
                      }}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F4EFEA] border border-[#E5E5E5] text-xs font-medium text-[#111111] cursor-pointer shrink-0"
                    >
                      {dailyGoal ? 'Edit' : 'Set goal'}
                    </button>
                  )}
                </div>

                {editingGoal && (
                  <form onSubmit={handleSaveDailyGoal} className="mt-4 pt-4 border-t border-[#F0F0F0] space-y-2.5">
                    {goalError && <p className="text-xs text-[#111111]">{goalError}</p>}
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        max={100000}
                        required
                        value={goalInput}
                        onChange={(e) => setGoalInput(e.target.value)}
                        placeholder="Pages per day (e.g. 30)"
                        className="flex-1 min-w-[160px] min-h-[40px] px-3 rounded-xl border border-[#E5E5E5] bg-[#FAFAFA] text-sm text-[#111111]"
                      />
                      <button
                        type="submit"
                        disabled={goalSaving}
                        className="min-h-[40px] px-4 rounded-xl bg-[#111111] text-[#FFFFFF] text-xs font-medium cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingGoal(false)}
                        className="min-h-[40px] px-3 rounded-xl text-xs text-[#525252] cursor-pointer"
                      >
                        Cancel
                      </button>
                      {dailyGoal && (
                        <button
                          type="button"
                          onClick={handleRemoveDailyGoal}
                          aria-label="Delete daily goal"
                          className="min-h-[40px] px-2.5 rounded-xl text-xs text-[#111111] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 size={14} />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  </form>
                )}
              </section>

              {/* Daily Summary Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Pages Read', value: stats.pagesRead.toLocaleString('en-US') },
                  { label: 'Reading Time', value: formatReadingDuration(stats.totalSeconds) },
                  { label: 'Books Involved', value: String(stats.booksInvolved.length) },
                  { label: 'Sessions', value: String(stats.sessions.length) },
                ].map((m) => (
                  <div
                    key={m.label}
                    className="bg-[#FFFFFF] rounded-xl border border-[#E5E5E5] lithub-surface-sm p-3.5 flex flex-col items-center justify-center text-center"
                  >
                    <p className="font-serif text-[24px] font-semibold text-[#111111] tabular-nums leading-tight">
                      {m.value}
                    </p>
                    <p className="text-[11px] uppercase tracking-wider text-[#525252] mt-1">
                      {m.label}
                    </p>
                  </div>
                ))}
              </div>

              {/* Daily Reading Logs */}
              <section className="space-y-2.5">
                <h2 className="font-serif text-[19px] font-semibold text-[#111111]">
                  Reading Logs
                </h2>

                {stats.sessions.length === 0 ? (
                  <div className="bg-[#FFFFFF] rounded-2xl border border-[#E5E5E5] lithub-surface py-10 px-4 text-center">
                    <BookOpen size={22} className="text-[#737373] mx-auto mb-2 stroke-[1.6]" />
                    <p className="font-serif text-[16px] font-semibold text-[#111111]">
                      No reading recorded on this day
                    </p>
                    <p className="text-xs text-[#525252] mt-1">
                      Sessions logged from the reader or book details will appear here.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#E5E5E5] bg-[#FFFFFF] rounded-2xl border border-[#E5E5E5] lithub-surface px-4">
                    {stats.sessions.map((session) => {
                      const book = data.books.find((b) => b.id === session.bookId)
                      const timeStamp = session.endedAt || session.startedAt
                      const formattedTime = timeStamp
                        ? new Date(timeStamp).toLocaleTimeString('en-US', {
                            hour: 'numeric',
                            minute: '2-digit',
                          })
                        : null

                      return (
                        <button
                          key={session.id}
                          type="button"
                          disabled={!book}
                          onClick={() => book && setSelectedBook(book)}
                          className="w-full py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer disabled:cursor-default group"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-[60px] rounded-md bg-[#F5F5F5] overflow-hidden shrink-0">
                              {book?.coverImage ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={book.coverImage} alt={book.title} className="w-full h-full object-cover" />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-[#737373]">
                                  <BookOpen size={14} />
                                </div>
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="font-serif text-[15.5px] font-semibold text-[#111111] truncate group-hover:underline">
                                {book?.title || 'Book'}
                              </p>
                              <p className="text-xs text-[#525252] truncate">{book?.author || ''}</p>
                              {formattedTime && (
                                <p className="text-[11px] text-[#737373] mt-0.5">{formattedTime}</p>
                              )}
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
