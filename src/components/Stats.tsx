'use client'

import { useState, useMemo } from 'react'
import Link from 'next/link'
import { useApp } from '@/lib/context'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import {
  BookOpen,
  Clock,
  Calendar,
  Trophy,
  AlertCircle,
  ChevronRight,
  CalendarDays,
  Sun,
  BarChart3,
  TrendingUp,
} from 'lucide-react'
import { resolveAsyncViewState } from '@/lib/ui-state'
import { formatLocalDateKey } from '@/lib/reading-streak'
import {
  computeAnnualStats,
  computeDailyStats,
  computeMonthCalendar,
  computeMonthlyStats,
  formatReadingDuration,
  getAvailableYears,
  getMonthKey,
} from '@/lib/statistics'
import { useReadingGoalsAndPlans } from '@/lib/use-reading-goals'

interface StatsProps {
  embeddedInTabs?: boolean
}

export default function Stats({ embeddedInTabs = false }: StatsProps) {
  const { data, isLoadingData, hasLoadedData, loadError, refresh } = useApp()
  const { dailyGoal, getMonthlyGoal } = useReadingGoalsAndPlans()

  const now = useMemo(() => new Date(), [])
  const currentYear = now.getFullYear()
  const currentMonthIndex = now.getMonth()
  const todayKey = formatLocalDateKey(now)
  const currentMonthKey = getMonthKey(currentYear, currentMonthIndex)

  const [year, setYear] = useState(currentYear)

  const years = useMemo(
    () => getAvailableYears(data.books, data.sessions, now),
    [data.books, data.sessions, now]
  )

  const annual = useMemo(
    () => computeAnnualStats(data.books, data.sessions, year, 'all', now),
    [data.books, data.sessions, year, now]
  )

  const todayStats = useMemo(
    () => computeDailyStats(data.books, data.sessions, todayKey, dailyGoal),
    [data.books, data.sessions, todayKey, dailyGoal]
  )

  const currentMonthGoal = getMonthlyGoal(currentMonthKey)
  const monthStats = useMemo(
    () =>
      computeMonthlyStats(
        data.books,
        data.sessions,
        currentYear,
        currentMonthIndex,
        currentMonthGoal,
        now
      ),
    [data.books, data.sessions, currentYear, currentMonthIndex, currentMonthGoal, now]
  )

  const calendarPreviewCells = useMemo(
    () =>
      computeMonthCalendar(
        data.books,
        data.sessions,
        currentYear,
        currentMonthIndex,
        'all',
        now
      ).filter((c) => c.isCurrentMonth),
    [data.books, data.sessions, currentYear, currentMonthIndex, now]
  )

  const statsViewState = resolveAsyncViewState({
    isLoading: isLoadingData,
    hasLoaded: hasLoadedData,
    error: loadError,
    itemCount: data.books.length + data.sessions.length + 1,
  })

  if (statsViewState === 'loading') {
    return (
      <section className="py-12 max-w-4xl mx-auto flex flex-col items-center justify-center gap-2.5">
        <div className="w-6 h-6 border-2 border-[#38312B] md:border-neutral-800 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-[#81766D] md:text-neutral-500">Loading statistics…</p>
      </section>
    )
  }

  if (statsViewState === 'error') {
    return (
      <section className="py-12 max-w-4xl mx-auto text-center px-4">
        <AlertCircle size={22} className="text-[#8A2C2C] mx-auto mb-2 stroke-[1.7]" />
        <h3 className="font-serif md:font-sans text-base font-semibold text-[#38312B] md:text-neutral-900">
          Could not load statistics
        </h3>
        <p className="text-[13px] text-[#81766D] md:text-neutral-500 mt-1 mb-4">{loadError}</p>
        <button
          type="button"
          onClick={() => refresh()}
          className="min-h-[40px] px-4 py-2 bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white rounded-xl text-xs font-medium cursor-pointer"
        >
          Try again
        </button>
      </section>
    )
  }

  const maxAnnualMonthMinutes = Math.max(1, ...annual.monthlySeries.map((m) => m.minutes))

  return (
    <section className="py-1 md:py-4 px-0 md:px-2 max-w-4xl mx-auto space-y-5 md:space-y-6">
      <header className="flex items-center justify-between gap-3">
        {embeddedInTabs ? (
          <>
            <p className="md:hidden text-[13px] text-[#81766D]">Reading summary</p>
            <div className="hidden md:block">
              <h2 className="text-2xl font-bold text-neutral-900 tracking-tight">Statistics</h2>
              <p className="text-neutral-500 text-[13px] mt-0.5">
                Your reading progress &amp; milestones
              </p>
            </div>
          </>
        ) : (
          <div>
            <h1 className="font-serif md:font-sans text-[28px] md:text-2xl font-semibold md:font-bold text-[#38312B] md:text-neutral-900 leading-[1.15] tracking-tight">
              Statistics
            </h1>
            <p className="text-[#81766D] md:text-neutral-500 text-[14px] md:text-[13px] mt-1 md:mt-0.5 leading-snug">
              Your reading progress &amp; milestones
            </p>
          </div>
        )}
        <select
          value={year}
          aria-label="Filter year"
          onChange={(e) => setYear(Number(e.target.value))}
          className="min-h-[40px] bg-[#F4EFEA]/80 md:bg-white border border-[#EAE4DE] md:border-neutral-200/90 text-sm font-medium md:font-semibold rounded-xl px-3.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#A49A91] text-[#38312B] md:text-neutral-800 cursor-pointer"
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </header>

      {/* 4 Primary KPIs for selected year */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#FFFFFF] rounded-xl md:rounded-2xl p-3.5 md:p-5 border border-[#EAE4DE] md:border-neutral-200/80 md:shadow-2xs flex flex-col items-center text-center">
          <Trophy size={16} className="text-[#81766D] md:hidden mb-1.5 stroke-[1.7]" />
          <div className="hidden md:flex w-11 h-11 rounded-2xl bg-amber-500/10 text-amber-600 border border-amber-500/20 items-center justify-center mb-2.5">
            <Trophy size={18} className="stroke-[1.8]" />
          </div>
          <p className="font-serif md:font-sans text-2xl sm:text-3xl font-semibold md:font-extrabold text-[#38312B] md:text-neutral-900 tracking-tight mb-0.5 tabular-nums">
            {annual.totalBooksFinished}
          </p>
          <p className="text-[11.5px] md:text-xs text-[#81766D] md:text-neutral-500 font-medium md:font-semibold uppercase tracking-wider">
            Books read
          </p>
        </div>

        <div className="bg-[#FFFFFF] rounded-xl md:rounded-2xl p-3.5 md:p-5 border border-[#EAE4DE] md:border-neutral-200/80 md:shadow-2xs flex flex-col items-center text-center">
          <BookOpen size={16} className="text-[#81766D] md:hidden mb-1.5 stroke-[1.7]" />
          <div className="hidden md:flex w-11 h-11 rounded-2xl bg-indigo-500/10 text-indigo-600 border border-indigo-500/20 items-center justify-center mb-2.5">
            <BookOpen size={18} className="stroke-[1.8]" />
          </div>
          <p className="font-serif md:font-sans text-2xl sm:text-3xl font-semibold md:font-extrabold text-[#38312B] md:text-neutral-900 tracking-tight mb-0.5 tabular-nums">
            {annual.totalPages}
          </p>
          <p className="text-[11.5px] md:text-xs text-[#81766D] md:text-neutral-500 font-medium md:font-semibold uppercase tracking-wider">
            Pages read
          </p>
        </div>

        <div className="bg-[#FFFFFF] rounded-xl md:rounded-2xl p-3.5 md:p-5 border border-[#EAE4DE] md:border-neutral-200/80 md:shadow-2xs flex flex-col items-center text-center">
          <Clock size={16} className="text-[#4F6B56] md:hidden mb-1.5 stroke-[1.7]" />
          <div className="hidden md:flex w-11 h-11 rounded-2xl bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 items-center justify-center mb-2.5">
            <Clock size={18} className="stroke-[1.8]" />
          </div>
          <p className="font-serif md:font-sans text-2xl sm:text-3xl font-semibold md:font-extrabold text-[#38312B] md:text-neutral-900 tracking-tight mb-0.5 tabular-nums">
            {formatReadingDuration(annual.totalSeconds)}
          </p>
          <p className="text-[11.5px] md:text-xs text-[#81766D] md:text-neutral-500 font-medium md:font-semibold uppercase tracking-wider">
            Total time
          </p>
        </div>

        <div className="bg-[#FFFFFF] rounded-xl md:rounded-2xl p-3.5 md:p-5 border border-[#EAE4DE] md:border-neutral-200/80 md:shadow-2xs flex flex-col items-center text-center">
          <Calendar size={16} className="text-[#81766D] md:hidden mb-1.5 stroke-[1.7]" />
          <div className="hidden md:flex w-11 h-11 rounded-2xl bg-violet-500/10 text-violet-600 border border-violet-500/20 items-center justify-center mb-2.5">
            <Calendar size={18} className="stroke-[1.8]" />
          </div>
          <p className="font-serif md:font-sans text-2xl sm:text-3xl font-semibold md:font-extrabold text-[#38312B] md:text-neutral-900 tracking-tight mb-0.5 tabular-nums">
            {annual.activeMonths}
          </p>
          <p className="text-[11.5px] md:text-xs text-[#81766D] md:text-neutral-500 font-medium md:font-semibold uppercase tracking-wider">
            Active months
          </p>
        </div>
      </div>

      {/* 4 Dedicated Statistics Preview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
        {/* 1. Book Calendar Preview */}
        <Link
          href="/stats/calendar"
          className="bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] md:border-neutral-200/80 p-4 sm:p-5 flex flex-col justify-between gap-3.5 hover:border-[#D8CFC6] md:hover:border-neutral-300 active:bg-[#FAF8F5] transition-colors group"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <CalendarDays size={18} className="text-[#81766D] shrink-0 stroke-[1.7]" />
              <div className="min-w-0">
                <h3 className="font-serif md:font-sans text-[17px] md:text-base font-semibold text-[#38312B] md:text-neutral-900 leading-snug">
                  Book Calendar
                </h3>
                <p className="text-[12.5px] text-[#81766D] md:text-neutral-500 mt-0.5 truncate">
                  How was your month with books?
                </p>
              </div>
            </div>
            <ChevronRight size={16} className="text-[#C4BBB2] shrink-0 mt-1 group-hover:translate-x-0.5 transition-transform" />
          </div>

          <div
            className="grid grid-cols-7 gap-1 pt-1"
            aria-label={`${monthStats.monthName} activity preview`}
          >
            {calendarPreviewCells.slice(0, 28).map((cell) => (
              <span
                key={cell.dateKey}
                className={`h-2.5 rounded-full transition-colors ${
                  cell.hasFinishedBooks
                    ? 'bg-[#38312B]'
                    : cell.hasReadingActivity
                    ? 'bg-[#81766D]/75'
                    : cell.isToday
                    ? 'bg-[#EAE4DE] ring-1 ring-[#38312B]/50'
                    : 'bg-[#F3EFE8]'
                }`}
              />
            ))}
          </div>
        </Link>

        {/* 2. Daily Statistics Preview */}
        <Link
          href="/stats/daily"
          className="bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] md:border-neutral-200/80 p-4 sm:p-5 flex flex-col justify-between gap-3.5 hover:border-[#D8CFC6] md:hover:border-neutral-300 active:bg-[#FAF8F5] transition-colors group"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <Sun size={18} className="text-[#81766D] shrink-0 stroke-[1.7]" />
              <div className="min-w-0">
                <h3 className="font-serif md:font-sans text-[17px] md:text-base font-semibold text-[#38312B] md:text-neutral-900 leading-snug">
                  Daily Statistics
                </h3>
                <p className="text-[12.5px] text-[#81766D] md:text-neutral-500 mt-0.5">
                  Today&apos;s reading activity
                </p>
              </div>
            </div>
            <ChevronRight size={16} className="text-[#C4BBB2] shrink-0 mt-1 group-hover:translate-x-0.5 transition-transform" />
          </div>

          <div className="flex items-end justify-between gap-3 pt-1">
            <div className="flex items-baseline gap-4">
              <div>
                <p className="font-serif text-[22px] font-semibold text-[#38312B] leading-none tabular-nums">
                  {todayStats.pagesRead}
                </p>
                <p className="text-[11.5px] text-[#81766D] mt-1">pages</p>
              </div>
              <div>
                <p className="font-serif text-[22px] font-semibold text-[#38312B] leading-none tabular-nums">
                  {formatReadingDuration(todayStats.totalSeconds)}
                </p>
                <p className="text-[11.5px] text-[#81766D] mt-1">time</p>
              </div>
            </div>

            {todayStats.goalProgress && (
              <span className="text-[12px] font-medium text-[#38312B] bg-[#F3EFE8] border border-[#EAE4DE] px-2.5 py-1 rounded-full tabular-nums shrink-0">
                {todayStats.goalProgress.percent}% goal
              </span>
            )}
          </div>
        </Link>

        {/* 3. Monthly Statistics Preview */}
        <Link
          href="/stats/monthly"
          className="bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] md:border-neutral-200/80 p-4 sm:p-5 flex flex-col justify-between gap-3.5 hover:border-[#D8CFC6] md:hover:border-neutral-300 active:bg-[#FAF8F5] transition-colors group"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <BarChart3 size={18} className="text-[#81766D] shrink-0 stroke-[1.7]" />
              <div className="min-w-0">
                <h3 className="font-serif md:font-sans text-[17px] md:text-base font-semibold text-[#38312B] md:text-neutral-900 leading-snug">
                  Monthly Statistics
                </h3>
                <p className="text-[12.5px] text-[#81766D] md:text-neutral-500 mt-0.5">
                  {monthStats.monthName} {monthStats.year}
                </p>
              </div>
            </div>
            <ChevronRight size={16} className="text-[#C4BBB2] shrink-0 mt-1 group-hover:translate-x-0.5 transition-transform" />
          </div>

          <div className="space-y-2 pt-1">
            <div className="flex items-center gap-3 text-[13px] text-[#38312B] tabular-nums">
              <span className="font-semibold">{monthStats.totalPages}</span>
              <span className="text-[#81766D] -ml-2">pages</span>
              <span className="text-[#D8CFC6]">·</span>
              <span className="font-semibold">{formatReadingDuration(monthStats.totalSeconds)}</span>
              <span className="text-[#D8CFC6]">·</span>
              <span className="font-semibold">{monthStats.finishedBooks.length}</span>
              <span className="text-[#81766D] -ml-2">finished</span>
            </div>

            {(monthStats.pagesGoalProgress || monthStats.booksGoalProgress) && (
              <div className="w-full h-1.5 rounded-full bg-[#F3EFE8] overflow-hidden">
                <div
                  className="h-full bg-[#38312B] rounded-full transition-all"
                  style={{
                    width: `${
                      (monthStats.pagesGoalProgress || monthStats.booksGoalProgress)!.percent
                    }%`,
                  }}
                />
              </div>
            )}
          </div>
        </Link>

        {/* 4. Annual Statistics Preview */}
        <Link
          href={`/stats/annual?year=${year}`}
          className="bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] md:border-neutral-200/80 p-4 sm:p-5 flex flex-col justify-between gap-3.5 hover:border-[#D8CFC6] md:hover:border-neutral-300 active:bg-[#FAF8F5] transition-colors group"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <TrendingUp size={18} className="text-[#81766D] shrink-0 stroke-[1.7]" />
              <div className="min-w-0">
                <h3 className="font-serif md:font-sans text-[17px] md:text-base font-semibold text-[#38312B] md:text-neutral-900 leading-snug">
                  Annual Statistics
                </h3>
                <p className="text-[12.5px] text-[#81766D] md:text-neutral-500 mt-0.5 tabular-nums">
                  {year} · {annual.totalBooksFinished} finished · {annual.totalPages} pages
                </p>
              </div>
            </div>
            <ChevronRight size={16} className="text-[#C4BBB2] shrink-0 mt-1 group-hover:translate-x-0.5 transition-transform" />
          </div>

          <div className="flex items-end gap-1 h-7 pt-1" aria-hidden="true">
            {annual.monthlySeries.map((m) => {
              const heightPct = m.minutes > 0 ? Math.max(18, Math.round((m.minutes / maxAnnualMonthMinutes) * 100)) : 12
              return (
                <div key={m.name} className="flex-1 h-full flex items-end">
                  <span
                    className={`w-full rounded-t-sm transition-all ${
                      m.minutes > 0 ? 'bg-[#38312B]' : 'bg-[#EFEAE4]'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
              )
            })}
          </div>
        </Link>
      </div>

      {/* Preserved Monthly Reading Time Chart */}
      <div className="bg-[#FFFFFF] rounded-xl md:rounded-3xl p-4 md:p-7 border border-[#EAE4DE] md:border-neutral-200/80 md:shadow-2xs space-y-4 relative overflow-hidden">
        <div className="hidden md:block pointer-events-none absolute -top-20 -right-20 w-56 h-56 bg-amber-400/5 rounded-full blur-3xl" />
        <div className="flex items-center justify-between relative">
          <div>
            <h3 className="font-serif md:font-sans text-[17px] md:text-base font-semibold md:font-bold text-[#38312B] md:text-neutral-900 tracking-tight">
              Monthly reading time
            </h3>
            <p className="text-xs text-[#81766D] md:text-neutral-500 mt-0.5">
              Minutes of reading per month
            </p>
          </div>
          <span className="text-xs font-semibold text-[#38312B] md:text-neutral-600 bg-[#F4EFEA] md:bg-neutral-100 border border-[#EAE4DE] md:border-neutral-200/70 px-3 py-1 rounded-xl tabular-nums">
            {year}
          </span>
        </div>
        <div className="h-60 sm:h-72 w-full relative">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={annual.monthlySeries} margin={{ top: 10, right: 8, left: -14, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EFEAE4" />
              <XAxis
                dataKey="name"
                axisLine={false}
                tickLine={false}
                interval={0}
                tick={{ fontSize: 11, fill: '#81766D', fontWeight: 500 }}
                dy={8}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: '#81766D', fontWeight: 500 }}
                width={38}
              />
              <Tooltip
                cursor={{ fill: 'rgba(56,49,43,0.04)', radius: 8 }}
                contentStyle={{
                  borderRadius: '14px',
                  border: '1px solid #EAE4DE',
                  boxShadow: '0 12px 28px -8px rgba(56,49,43,0.12)',
                  padding: '10px 14px',
                  background: 'rgba(255,255,255,0.98)',
                }}
                labelStyle={{ fontWeight: '600', color: '#38312B', marginBottom: '4px', fontSize: '12px' }}
                itemStyle={{ fontSize: '12px', color: '#81766D' }}
              />
              <Bar dataKey="minutes" fill="#38312B" radius={[6, 6, 0, 0]} name="Minutes" maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  )
}
