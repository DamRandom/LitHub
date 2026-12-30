'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  AlertCircle,
  Target,
  Plus,
  X,
  Trash2,
} from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import BookDetailModal from '@/components/BookDetailModal'
import { useAuth } from '@/lib/auth-context'
import { useApp } from '@/lib/context'
import type { Book } from '@/lib/store'
import { combineLoadingFlags, resolveAsyncViewState } from '@/lib/ui-state'
import {
  computeMonthlyStats,
  formatReadingDuration,
  getMonthKey,
  MONTH_FULL_NAMES,
} from '@/lib/statistics'
import { useReadingGoalsAndPlans } from '@/lib/use-reading-goals'

export default function MonthlyStatisticsPage() {
  const { isAuthenticated, isGuest, isLoading } = useAuth()
  const { data, isLoadingData, hasLoadedData, loadError, refresh } = useApp()
  const {
    getMonthlyGoal,
    plannedBooks,
    isLoading: goalsLoading,
    hasLoaded: goalsLoaded,
    saveGoal,
    deleteGoal,
    addPlannedBook,
    removePlannedBook,
  } = useReadingGoalsAndPlans()
  const router = useRouter()

  const now = useMemo(() => new Date(), [])
  const currentYear = now.getFullYear()
  const currentMonthIndex = now.getMonth()

  const [viewYear, setViewYear] = useState(currentYear)
  const [viewMonth, setViewMonth] = useState(currentMonthIndex)
  const [metric, setMetric] = useState<'pages' | 'minutes'>('pages')
  const [selectedBook, setSelectedBook] = useState<Book | null>(null)

  // Monthly goal form state
  const [editingGoal, setEditingGoal] = useState(false)
  const [pagesTargetInput, setPagesTargetInput] = useState('')
  const [booksTargetInput, setBooksTargetInput] = useState('')
  const [goalSaving, setGoalSaving] = useState(false)
  const [goalError, setGoalError] = useState<string | null>(null)

  // Planned book picker state
  const [addingPlanned, setAddingPlanned] = useState(false)
  const [selectedPlanBookId, setSelectedPlanBookId] = useState('')

  useEffect(() => {
    if (!isLoading && !isAuthenticated && !isGuest) {
      router.replace('/')
    }
  }, [isAuthenticated, isGuest, isLoading, router])

  const monthKey = getMonthKey(viewYear, viewMonth)
  const monthlyGoal = getMonthlyGoal(monthKey)

  const stats = useMemo(
    () => computeMonthlyStats(data.books, data.sessions, viewYear, viewMonth, monthlyGoal, now),
    [data.books, data.sessions, viewYear, viewMonth, monthlyGoal, now]
  )

  const monthPlannedEntries = useMemo(
    () => plannedBooks.filter((p) => p.monthKey === monthKey),
    [plannedBooks, monthKey]
  )

  const plannedBookIds = useMemo(
    () => new Set(monthPlannedEntries.map((p) => p.bookId)),
    [monthPlannedEntries]
  )

  const plannedBookObjects = useMemo(
    () =>
      monthPlannedEntries
        .map((entry) => data.books.find((b) => b.id === entry.bookId))
        .filter((b): b is Book => Boolean(b)),
    [monthPlannedEntries, data.books]
  )

  const availableToPlan = useMemo(
    () => data.books.filter((b) => !plannedBookIds.has(b.id)),
    [data.books, plannedBookIds]
  )

  const isCurrentMonth = viewYear === currentYear && viewMonth === currentMonthIndex

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1)
      setViewMonth(11)
    } else {
      setViewMonth((m) => m - 1)
    }
  }

  const handleNextMonth = () => {
    if (isCurrentMonth) return
    if (viewMonth === 11) {
      setViewYear((y) => y + 1)
      setViewMonth(0)
    } else {
      setViewMonth((m) => m + 1)
    }
  }

  const handleSaveMonthlyGoal = async (e: React.FormEvent) => {
    e.preventDefault()
    const tPages = pagesTargetInput.trim() ? Number(pagesTargetInput) : null
    const tBooks = booksTargetInput.trim() ? Number(booksTargetInput) : null
    if (tPages === null && tBooks === null) {
      setGoalError('Enter at least a page target or a books target.')
      return
    }
    if (tPages !== null && (!Number.isInteger(tPages) || tPages < 1)) {
      setGoalError('Page target must be a positive whole number.')
      return
    }
    if (tBooks !== null && (!Number.isInteger(tBooks) || tBooks < 1)) {
      setGoalError('Books target must be a positive whole number.')
      return
    }
    setGoalSaving(true)
    setGoalError(null)
    const res = await saveGoal({
      scope: 'monthly',
      periodKey: monthKey,
      targetPages: tPages,
      targetBooks: tBooks,
    })
    setGoalSaving(false)
    if (!res.ok) {
      setGoalError(res.error || 'Could not save monthly goal.')
      return
    }
    setEditingGoal(false)
  }

  const handleDeleteMonthlyGoal = async () => {
    setGoalSaving(true)
    await deleteGoal('monthly', monthKey)
    setGoalSaving(false)
    setEditingGoal(false)
  }

  const handleAddPlanned = async () => {
    if (!selectedPlanBookId) return
    await addPlannedBook(selectedPlanBookId, monthKey)
    setSelectedPlanBookId('')
    setAddingPlanned(false)
  }

  if (
    combineLoadingFlags(isLoading, isLoadingData && !hasLoadedData, goalsLoading && !goalsLoaded) ||
    (!isAuthenticated && !isGuest)
  ) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 border-[3px] border-[#38312B] md:border-neutral-900 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-[#81766D] font-medium">Loading monthly statistics...</p>
      </div>
    )
  }

  const viewState = resolveAsyncViewState({
    isLoading: isLoadingData,
    hasLoaded: hasLoadedData,
    error: loadError,
    itemCount: 1,
  })

  const hasChartData = stats.dailySeries.some((p) => (metric === 'pages' ? p.pages > 0 : p.minutes > 0))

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
                  Monthly Statistics
                </h1>
                <p className="text-[#81766D] md:text-neutral-500 text-[14px] md:text-[13px] mt-1">
                  {MONTH_FULL_NAMES[viewMonth]} {viewYear}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  aria-label="Previous month"
                  className="w-10 h-10 rounded-xl bg-[#F4EFEA]/80 md:bg-white border border-[#EAE4DE] flex items-center justify-center text-[#38312B] cursor-pointer"
                >
                  <ChevronLeft size={17} />
                </button>
                <span className="min-w-[136px] text-center font-serif text-[16px] font-semibold text-[#38312B]">
                  {MONTH_FULL_NAMES[viewMonth]} {viewYear}
                </span>
                <button
                  type="button"
                  disabled={isCurrentMonth}
                  onClick={handleNextMonth}
                  aria-label="Next month"
                  className="w-10 h-10 rounded-xl bg-[#F4EFEA]/80 md:bg-white border border-[#EAE4DE] disabled:opacity-35 flex items-center justify-center text-[#38312B] cursor-pointer"
                >
                  <ChevronRight size={17} />
                </button>
                {!isCurrentMonth && (
                  <button
                    type="button"
                    onClick={() => {
                      setViewYear(currentYear)
                      setViewMonth(currentMonthIndex)
                    }}
                    className="min-h-[40px] px-3 rounded-xl bg-[#38312B] text-[#FBF9F7] text-xs font-medium cursor-pointer"
                  >
                    Now
                  </button>
                )}
              </div>
            </div>
          </header>

          {viewState === 'error' ? (
            <div className="text-center py-12">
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
              {/* Daily Reading Chart with Pages / Time toggle */}
              <section className="bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-serif text-[18px] font-semibold text-[#38312B]">
                      Daily Reading Chart
                    </h2>
                    <p className="text-xs text-[#81766D]">
                      {metric === 'pages' ? 'Pages read per day' : 'Minutes read per day'}
                    </p>
                  </div>
                  <div className="inline-flex rounded-xl bg-[#F4EFEA] p-1 border border-[#EAE4DE]">
                    <button
                      type="button"
                      onClick={() => setMetric('pages')}
                      className={`px-3 py-1 rounded-lg text-xs font-medium transition cursor-pointer ${
                        metric === 'pages' ? 'bg-[#38312B] text-[#FBF9F7]' : 'text-[#81766D]'
                      }`}
                    >
                      Pages
                    </button>
                    <button
                      type="button"
                      onClick={() => setMetric('minutes')}
                      className={`px-3 py-1 rounded-lg text-xs font-medium transition cursor-pointer ${
                        metric === 'minutes' ? 'bg-[#38312B] text-[#FBF9F7]' : 'text-[#81766D]'
                      }`}
                    >
                      Time
                    </button>
                  </div>
                </div>

                {!hasChartData ? (
                  <p className="text-sm text-[#81766D] text-center py-10">
                    No reading sessions logged in {MONTH_FULL_NAMES[viewMonth]} {viewYear}.
                  </p>
                ) : (
                  <div className="h-56 sm:h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={stats.dailySeries} margin={{ top: 8, right: 6, left: -18, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EFEAE4" />
                        <XAxis
                          dataKey="label"
                          axisLine={false}
                          tickLine={false}
                          interval={4}
                          tick={{ fontSize: 11, fill: '#81766D' }}
                        />
                        <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#81766D' }} width={36} />
                        <Tooltip
                          cursor={{ fill: 'rgba(56,49,43,0.04)' }}
                          contentStyle={{
                            borderRadius: '12px',
                            border: '1px solid #EAE4DE',
                            fontSize: '12px',
                          }}
                          labelFormatter={(val) => `${MONTH_FULL_NAMES[viewMonth]} ${val}`}
                        />
                        <Bar
                          dataKey={metric}
                          name={metric === 'pages' ? 'Pages' : 'Minutes'}
                          fill="#38312B"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </section>

              {/* Monthly Summary KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {[
                  { label: 'Pages Read', value: String(stats.totalPages) },
                  { label: 'Reading Time', value: formatReadingDuration(stats.totalSeconds) },
                  { label: 'Books Finished', value: String(stats.finishedBooks.length) },
                  { label: 'Reading Days', value: String(stats.readingDays) },
                  { label: 'Daily Avg', value: `${stats.dailyAveragePages} p` },
                ].map((m) => (
                  <div key={m.label} className="bg-[#FFFFFF] rounded-xl border border-[#EAE4DE] p-3.5 text-center">
                    <p className="font-serif text-[22px] font-semibold text-[#38312B] tabular-nums leading-tight">
                      {m.value}
                    </p>
                    <p className="text-[11px] uppercase tracking-wider text-[#81766D] mt-1">
                      {m.label}
                    </p>
                  </div>
                ))}
              </div>

              {/* Monthly Goal Card */}
              <section className="bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-serif text-[18px] font-semibold text-[#38312B] flex items-center gap-1.5">
                    <Target size={16} className="text-[#81766D]" />
                    <span>Monthly Goal</span>
                  </h2>
                  {!editingGoal && (
                    <button
                      type="button"
                      onClick={() => {
                        setPagesTargetInput(monthlyGoal?.targetPages ? String(monthlyGoal.targetPages) : '')
                        setBooksTargetInput(monthlyGoal?.targetBooks ? String(monthlyGoal.targetBooks) : '')
                        setGoalError(null)
                        setEditingGoal(true)
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#F4EFEA] border border-[#EAE4DE] text-xs font-medium text-[#38312B] cursor-pointer"
                    >
                      {monthlyGoal ? 'Edit goal' : 'Set goal'}
                    </button>
                  )}
                </div>

                {!editingGoal && !monthlyGoal && (
                  <p className="text-xs text-[#81766D]">
                    No monthly goal set for {MONTH_FULL_NAMES[viewMonth]}. Set a pages or finished books target.
                  </p>
                )}

                {!editingGoal && monthlyGoal && (
                  <div className="space-y-3">
                    {stats.pagesGoalProgress && (
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs tabular-nums">
                          <span className="text-[#81766D]">Pages goal</span>
                          <span className="font-medium text-[#38312B]">
                            {stats.pagesGoalProgress.current} / {stats.pagesGoalProgress.target} ({stats.pagesGoalProgress.percent}%)
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-[#F3EFE8] overflow-hidden">
                          <div
                            className="h-full bg-[#38312B] rounded-full"
                            style={{ width: `${stats.pagesGoalProgress.percent}%` }}
                          />
                        </div>
                      </div>
                    )}
                    {stats.booksGoalProgress && (
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs tabular-nums">
                          <span className="text-[#81766D]">Books finished goal</span>
                          <span className="font-medium text-[#38312B]">
                            {stats.booksGoalProgress.current} / {stats.booksGoalProgress.target} ({stats.booksGoalProgress.percent}%)
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-[#F3EFE8] overflow-hidden">
                          <div
                            className="h-full bg-[#38312B] rounded-full"
                            style={{ width: `${stats.booksGoalProgress.percent}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {editingGoal && (
                  <form onSubmit={handleSaveMonthlyGoal} className="space-y-3 pt-2 border-t border-[#F0EAE4]">
                    {goalError && <p className="text-xs text-[#8A2C2C]">{goalError}</p>}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs text-[#81766D] mb-1">Target pages</label>
                        <input
                          type="number"
                          min={1}
                          value={pagesTargetInput}
                          onChange={(e) => setPagesTargetInput(e.target.value)}
                          placeholder="e.g. 500"
                          className="w-full min-h-[40px] px-3 rounded-xl border border-[#EAE4DE] bg-[#FAF8F5] text-sm text-[#38312B]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[#81766D] mb-1">Target books finished</label>
                        <input
                          type="number"
                          min={1}
                          value={booksTargetInput}
                          onChange={(e) => setBooksTargetInput(e.target.value)}
                          placeholder="e.g. 3"
                          className="w-full min-h-[40px] px-3 rounded-xl border border-[#EAE4DE] bg-[#FAF8F5] text-sm text-[#38312B]"
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={goalSaving}
                        className="min-h-[38px] px-4 rounded-xl bg-[#38312B] text-[#FBF9F7] text-xs font-medium cursor-pointer"
                      >
                        Save goal
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingGoal(false)}
                        className="min-h-[38px] px-3 rounded-xl text-xs text-[#81766D] cursor-pointer"
                      >
                        Cancel
                      </button>
                      {monthlyGoal && (
                        <button
                          type="button"
                          onClick={handleDeleteMonthlyGoal}
                          className="min-h-[38px] px-2.5 rounded-xl text-xs text-[#8A2C2C] inline-flex items-center gap-1 cursor-pointer ml-auto"
                        >
                          <Trash2 size={14} />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  </form>
                )}
              </section>

              {/* Planned Books for the Month (independent of global Book.status) */}
              <section className="bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-serif text-[18px] font-semibold text-[#38312B]">
                      Planned Books
                    </h2>
                    <p className="text-xs text-[#81766D]">
                      Books planned for {MONTH_FULL_NAMES[viewMonth]} (does not alter book status)
                    </p>
                  </div>
                  {availableToPlan.length > 0 && !addingPlanned && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPlanBookId(availableToPlan[0]?.id || '')
                        setAddingPlanned(true)
                      }}
                      className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#F4EFEA] border border-[#EAE4DE] text-xs font-medium text-[#38312B] cursor-pointer shrink-0"
                    >
                      <Plus size={13} />
                      <span>Add book</span>
                    </button>
                  )}
                </div>

                {addingPlanned && (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-[#F0EAE4]">
                    <select
                      value={selectedPlanBookId}
                      onChange={(e) => setSelectedPlanBookId(e.target.value)}
                      className="flex-1 min-h-[40px] px-3 rounded-xl border border-[#EAE4DE] bg-[#FAF8F5] text-sm text-[#38312B]"
                    >
                      {availableToPlan.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.title} — {b.author}
                        </option>
                      ))}
                    </select>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleAddPlanned}
                        className="min-h-[40px] px-4 rounded-xl bg-[#38312B] text-[#FBF9F7] text-xs font-medium cursor-pointer"
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddingPlanned(false)}
                        className="min-h-[40px] px-3 rounded-xl text-xs text-[#81766D] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {plannedBookObjects.length === 0 ? (
                  <p className="text-xs text-[#81766D] py-1">
                    No books planned for {MONTH_FULL_NAMES[viewMonth]} yet.
                  </p>
                ) : (
                  <div className="divide-y divide-[#EAE4DE]">
                    {plannedBookObjects.map((book) => (
                      <div key={book.id} className="py-2.5 flex items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => setSelectedBook(book)}
                          className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer group"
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
                          <div className="min-w-0">
                            <p className="font-serif text-[15px] font-semibold text-[#38312B] truncate group-hover:underline">
                              {book.title}
                            </p>
                            <p className="text-xs text-[#81766D] truncate">{book.author}</p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => removePlannedBook(book.id, monthKey)}
                          aria-label={`Remove ${book.title} from plan`}
                          className="w-9 h-9 rounded-xl flex items-center justify-center text-[#A49A91] hover:text-[#8A2C2C] cursor-pointer shrink-0"
                        >
                          <X size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Finished Books in Month */}
              {stats.finishedBooks.length > 0 && (
                <section className="space-y-2.5">
                  <h2 className="font-serif text-[19px] font-semibold text-[#38312B]">
                    Finished in {MONTH_FULL_NAMES[viewMonth]}
                  </h2>
                  <div className="divide-y divide-[#EAE4DE] bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] px-4">
                    {stats.finishedBooks.map((book) => (
                      <button
                        key={book.id}
                        type="button"
                        onClick={() => setSelectedBook(book)}
                        className="w-full py-3 flex items-center gap-3 text-left cursor-pointer group"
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
                </section>
              )}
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
