'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, BookOpen, AlertCircle } from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import BookDetailModal from '@/components/BookDetailModal'
import { useAuth } from '@/lib/auth-context'
import { useApp } from '@/lib/context'
import type { Book } from '@/lib/store'
import { combineLoadingFlags, resolveAsyncViewState } from '@/lib/ui-state'
import {
  computeAnnualStats,
  formatReadingDuration,
  getAvailableYears,
  getBookFinishedLocalDateKey,
  type AnnualFormatFilter,
} from '@/lib/statistics'

const FORMAT_OPTIONS: { value: AnnualFormatFilter; label: string }[] = [
  { value: 'all', label: 'All formats' },
  { value: 'epub', label: 'EPUB' },
  { value: 'pdf', label: 'PDF' },
  { value: 'physical', label: 'Physical' },
]

export default function AnnualStatisticsPage() {
  const { isAuthenticated, isGuest, isLoading } = useAuth()
  const { data, isLoadingData, hasLoadedData, loadError, refresh } = useApp()
  const router = useRouter()

  const now = useMemo(() => new Date(), [])
  const [year, setYear] = useState(now.getFullYear())
  const [formatFilter, setFormatFilter] = useState<AnnualFormatFilter>('all')
  const [secondaryMetric, setSecondaryMetric] = useState<'pages' | 'minutes'>('pages')
  const [selectedBook, setSelectedBook] = useState<Book | null>(null)

  useEffect(() => {
    if (!isLoading && !isAuthenticated && !isGuest) {
      router.replace('/')
    }
  }, [isAuthenticated, isGuest, isLoading, router])

  const years = useMemo(
    () => getAvailableYears(data.books, data.sessions, now),
    [data.books, data.sessions, now]
  )

  const stats = useMemo(
    () => computeAnnualStats(data.books, data.sessions, year, formatFilter, now),
    [data.books, data.sessions, year, formatFilter, now]
  )

  if (
    combineLoadingFlags(isLoading, isLoadingData && !hasLoadedData) ||
    (!isAuthenticated && !isGuest)
  ) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 border-[3px] border-[#38312B] md:border-neutral-900 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-[#81766D] font-medium">Loading annual statistics...</p>
      </div>
    )
  }

  const viewState = resolveAsyncViewState({
    isLoading: isLoadingData,
    hasLoaded: hasLoadedData,
    error: loadError,
    itemCount: 1,
  })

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
                  Annual Statistics
                </h1>
                <p className="text-[#81766D] md:text-neutral-500 text-[14px] md:text-[13px] mt-1">
                  Your complete reading year in review ({year})
                </p>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={formatFilter}
                  aria-label="Filter by book format"
                  onChange={(e) => setFormatFilter(e.target.value as AnnualFormatFilter)}
                  className="min-h-[40px] bg-[#F4EFEA]/80 md:bg-white border border-[#EAE4DE] text-xs font-medium rounded-xl px-3 py-1.5 text-[#38312B] cursor-pointer"
                >
                  {FORMAT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <select
                  value={year}
                  aria-label="Select year"
                  onChange={(e) => setYear(Number(e.target.value))}
                  className="min-h-[40px] bg-[#F4EFEA]/80 md:bg-white border border-[#EAE4DE] text-xs font-semibold rounded-xl px-3.5 py-1.5 text-[#38312B] cursor-pointer"
                >
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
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
              {/* Annual Indicators */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {[
                  { label: 'Books Finished', value: String(stats.totalBooksFinished) },
                  { label: 'Pages Read', value: String(stats.totalPages) },
                  { label: 'Reading Time', value: formatReadingDuration(stats.totalSeconds) },
                  { label: 'Avg Books/Mo', value: String(stats.avgBooksPerMonth) },
                  { label: 'Best Streak', value: `${stats.bestStreakInYear}d` },
                  {
                    label: 'Most Active',
                    value: stats.mostActiveMonth ? stats.mostActiveMonth.name.slice(0, 3) : '—',
                  },
                ].map((m) => (
                  <div key={m.label} className="bg-[#FFFFFF] rounded-xl border border-[#EAE4DE] lithub-surface-sm p-3.5 text-center">
                    <p className="font-serif text-[22px] font-semibold text-[#38312B] tabular-nums leading-tight">
                      {m.value}
                    </p>
                    <p className="text-[10.5px] uppercase tracking-wider text-[#81766D] mt-1">
                      {m.label}
                    </p>
                  </div>
                ))}
              </div>

              {/* Primary Annual Chart: Books Finished per Month */}
              <section className="bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] lithub-surface p-4 sm:p-5 space-y-3">
                <div>
                  <h2 className="font-serif text-[18px] font-semibold text-[#38312B]">
                    Books Finished by Month
                  </h2>
                  <p className="text-xs text-[#81766D]">Monthly completions during {year}</p>
                </div>
                <div className="h-52 sm:h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stats.monthlySeries} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EFEAE4" />
                      <XAxis dataKey="name" axisLine={false} tickLine={false} interval={0} tick={{ fontSize: 11, fill: '#81766D' }} />
                      <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#81766D' }} width={34} />
                      <Tooltip
                        cursor={{ fill: 'rgba(56,49,43,0.04)' }}
                        contentStyle={{ borderRadius: '12px', border: '1px solid #EAE4DE', fontSize: '12px' }}
                      />
                      <Bar dataKey="books" name="Books finished" fill="#38312B" radius={[5, 5, 0, 0]} maxBarSize={32} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              {/* Secondary Chart: Pages / Reading Time per Month */}
              <section className="bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] lithub-surface p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-serif text-[18px] font-semibold text-[#38312B]">
                      {secondaryMetric === 'pages' ? 'Pages Read by Month' : 'Reading Time by Month'}
                    </h2>
                    <p className="text-xs text-[#81766D]">
                      {secondaryMetric === 'pages' ? 'Pages logged per month' : 'Minutes read per month'}
                    </p>
                  </div>
                  <div className="inline-flex rounded-xl bg-[#F4EFEA] p-1 border border-[#EAE4DE]">
                    <button
                      type="button"
                      onClick={() => setSecondaryMetric('pages')}
                      className={`px-3 py-1 rounded-lg text-xs font-medium cursor-pointer ${
                        secondaryMetric === 'pages' ? 'bg-[#38312B] text-[#FBF9F7]' : 'text-[#81766D]'
                      }`}
                    >
                      Pages
                    </button>
                    <button
                      type="button"
                      onClick={() => setSecondaryMetric('minutes')}
                      className={`px-3 py-1 rounded-lg text-xs font-medium cursor-pointer ${
                        secondaryMetric === 'minutes' ? 'bg-[#38312B] text-[#FBF9F7]' : 'text-[#81766D]'
                      }`}
                    >
                      Time
                    </button>
                  </div>
                </div>
                <div className="h-52 sm:h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stats.monthlySeries} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EFEAE4" />
                      <XAxis dataKey="name" axisLine={false} tickLine={false} interval={0} tick={{ fontSize: 11, fill: '#81766D' }} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#81766D' }} width={36} />
                      <Tooltip
                        cursor={{ fill: 'rgba(56,49,43,0.04)' }}
                        contentStyle={{ borderRadius: '12px', border: '1px solid #EAE4DE', fontSize: '12px' }}
                      />
                      <Bar
                        dataKey={secondaryMetric}
                        name={secondaryMetric === 'pages' ? 'Pages' : 'Minutes'}
                        fill="#81766D"
                        radius={[5, 5, 0, 0]}
                        maxBarSize={32}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              {/* Year-over-Year Comparison (ONLY when previous year has real data) */}
              {stats.comparison && (
                <section className="bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] lithub-surface p-4 sm:p-5 space-y-3">
                  <h2 className="font-serif text-[18px] font-semibold text-[#38312B]">
                    Compared to {stats.comparison.previousYear}
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[
                      { label: 'Books Finished', delta: stats.comparison.books, unit: '' },
                      { label: 'Pages Read', delta: stats.comparison.pages, unit: 'p' },
                      { label: 'Reading Minutes', delta: stats.comparison.minutes, unit: 'm' },
                    ].map(({ label, delta, unit }) => {
                      const sign = delta.diff > 0 ? '+' : ''
                      return (
                        <div key={label} className="rounded-xl bg-[#FAF8F5] border border-[#EAE4DE] p-3.5">
                          <p className="text-[11px] uppercase tracking-wider text-[#81766D]">{label}</p>
                          <p className="font-serif text-[20px] font-semibold text-[#38312B] tabular-nums mt-1">
                            {sign}
                            {delta.diff}
                            {unit}
                            {delta.percentChange !== null && (
                              <span className="text-xs font-sans font-normal text-[#81766D] ml-1.5">
                                ({sign}
                                {delta.percentChange}%)
                              </span>
                            )}
                          </p>
                          <p className="text-[11.5px] text-[#A49A91] tabular-nums mt-0.5">
                            {stats.comparison?.previousYear}: {delta.previous}
                            {unit} → {year}: {delta.current}
                            {unit}
                          </p>
                        </div>
                      )
                    })}
                  </div>
                </section>
              )}

              {/* Finished Books in Selected Year */}
              <section className="space-y-2.5">
                <h2 className="font-serif text-[19px] font-semibold text-[#38312B]">
                  Finished Books ({stats.finishedBooks.length})
                </h2>

                {stats.finishedBooks.length === 0 ? (
                  <div className="bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] lithub-surface py-10 px-4 text-center">
                    <BookOpen size={22} className="text-[#A49A91] mx-auto mb-2 stroke-[1.6]" />
                    <p className="font-serif text-[16px] font-semibold text-[#38312B]">
                      No finished books recorded in {year}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#EAE4DE] bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] lithub-surface px-4">
                    {stats.finishedBooks.map((book) => {
                      const finDate = getBookFinishedLocalDateKey(book)
                      return (
                        <button
                          key={book.id}
                          type="button"
                          onClick={() => setSelectedBook(book)}
                          className="w-full py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer group"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-[60px] rounded-md bg-[#F6F2EE] overflow-hidden shrink-0">
                              {book.coverImage ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={book.coverImage} alt={book.title} className="w-full h-full object-cover" />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-[#A49A91]">
                                  <BookOpen size={14} />
                                </div>
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="font-serif text-[15.5px] font-semibold text-[#38312B] truncate group-hover:underline">
                                {book.title}
                              </p>
                              <p className="text-xs text-[#81766D] truncate">{book.author}</p>
                            </div>
                          </div>
                          {finDate && (
                            <span className="text-xs text-[#A49A91] tabular-nums shrink-0">
                              {finDate}
                            </span>
                          )}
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
