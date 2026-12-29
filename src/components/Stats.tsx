'use client'

import { useState, useMemo } from 'react'
import { useApp } from '@/lib/context'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { BookOpen, Clock, Calendar, Trophy, AlertCircle } from 'lucide-react'
import { resolveAsyncViewState } from '@/lib/ui-state'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

interface StatsProps {
  embeddedInTabs?: boolean
}

export default function Stats({ embeddedInTabs = false }: StatsProps) {
  const { data, isLoadingData, hasLoadedData, loadError, refresh } = useApp()
  const [year, setYear] = useState(new Date().getFullYear())

  const years = useMemo(() => {
    const ySet = new Set<number>()
    ySet.add(new Date().getFullYear())
    data.sessions.forEach(s => ySet.add(new Date(s.date).getFullYear()))
    data.books.forEach(b => {
      if (b.dateFinished) ySet.add(new Date(b.dateFinished).getFullYear())
      if (b.dateStarted) ySet.add(new Date(b.dateStarted).getFullYear())
    })
    return Array.from(ySet).sort((a, b) => b - a)
  }, [data])

  const stats = useMemo(() => {
    const sessions = data.sessions.filter(s => new Date(s.date).getFullYear() === year)
    const booksRead = data.books.filter(b => b.status === 'finished' && b.dateFinished && new Date(b.dateFinished).getFullYear() === year)
    
    const totalSeconds = sessions.reduce((sum, s) => sum + (s.seconds !== undefined ? s.seconds : s.minutes * 60), 0)
    const totalMinutes = Math.floor(totalSeconds / 60)
    const totalPages = sessions.reduce((sum, s) => sum + s.pagesRead, 0)
    
    const monthlyData = MONTHS.map((m, i) => {
      const monthSessions = sessions.filter(s => new Date(s.date).getMonth() === i)
      const monthSeconds = monthSessions.reduce((sum, s) => sum + (s.seconds !== undefined ? s.seconds : s.minutes * 60), 0)
      return {
        name: m,
        minutes: Math.floor(monthSeconds / 60),
        pages: monthSessions.reduce((sum, s) => sum + s.pagesRead, 0),
        books: booksRead.filter(b => new Date(b.dateFinished!).getMonth() === i).length
      }
    })

    return { totalMinutes, totalPages, booksRead: booksRead.length, monthlyData }
  }, [data, year])

  const statsViewState = resolveAsyncViewState({
    isLoading: isLoadingData,
    hasLoaded: hasLoadedData,
    error: loadError,
    itemCount: data.books.length + data.sessions.length,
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

  return (
    <section className="py-1 md:py-4 px-0 md:px-2 max-w-4xl mx-auto space-y-5 md:space-y-6">
      <header className="flex items-center justify-between gap-3">
        {embeddedInTabs ? (
          <>
            <p className="md:hidden text-[13px] text-[#81766D]">Reading summary</p>
            <div className="hidden md:block">
              <h2 className="text-2xl font-bold text-neutral-900 tracking-tight">Statistics</h2>
              <p className="text-neutral-500 text-[13px] mt-0.5">Your reading progress &amp; milestones</p>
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
          {years.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      </header>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white/80 md:bg-white rounded-xl md:rounded-2xl p-3.5 md:p-5 border border-[#EAE4DE] md:border-neutral-200/80 md:shadow-2xs flex flex-col items-center text-center">
          <Trophy size={16} className="text-[#81766D] md:hidden mb-1.5 stroke-[1.7]" />
          <div className="hidden md:flex w-11 h-11 rounded-2xl bg-amber-500/10 text-amber-600 border border-amber-500/20 items-center justify-center mb-2.5">
            <Trophy size={18} className="stroke-[1.8]" />
          </div>
          <p className="font-serif md:font-sans text-2xl sm:text-3xl font-semibold md:font-extrabold text-[#38312B] md:text-neutral-900 tracking-tight mb-0.5">{stats.booksRead}</p>
          <p className="text-[11.5px] md:text-xs text-[#81766D] md:text-neutral-500 font-medium md:font-semibold uppercase tracking-wider">Books read</p>
        </div>

        <div className="bg-white/80 md:bg-white rounded-xl md:rounded-2xl p-3.5 md:p-5 border border-[#EAE4DE] md:border-neutral-200/80 md:shadow-2xs flex flex-col items-center text-center">
          <BookOpen size={16} className="text-[#81766D] md:hidden mb-1.5 stroke-[1.7]" />
          <div className="hidden md:flex w-11 h-11 rounded-2xl bg-indigo-500/10 text-indigo-600 border border-indigo-500/20 items-center justify-center mb-2.5">
            <BookOpen size={18} className="stroke-[1.8]" />
          </div>
          <p className="font-serif md:font-sans text-2xl sm:text-3xl font-semibold md:font-extrabold text-[#38312B] md:text-neutral-900 tracking-tight mb-0.5">{stats.totalPages}</p>
          <p className="text-[11.5px] md:text-xs text-[#81766D] md:text-neutral-500 font-medium md:font-semibold uppercase tracking-wider">Pages read</p>
        </div>

        <div className="bg-white/80 md:bg-white rounded-xl md:rounded-2xl p-3.5 md:p-5 border border-[#EAE4DE] md:border-neutral-200/80 md:shadow-2xs flex flex-col items-center text-center">
          <Clock size={16} className="text-[#4F6B56] md:hidden mb-1.5 stroke-[1.7]" />
          <div className="hidden md:flex w-11 h-11 rounded-2xl bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 items-center justify-center mb-2.5">
            <Clock size={18} className="stroke-[1.8]" />
          </div>
          <p className="font-serif md:font-sans text-2xl sm:text-3xl font-semibold md:font-extrabold text-[#38312B] md:text-neutral-900 tracking-tight mb-0.5">{Math.floor(stats.totalMinutes / 60)}h {stats.totalMinutes % 60}m</p>
          <p className="text-[11.5px] md:text-xs text-[#81766D] md:text-neutral-500 font-medium md:font-semibold uppercase tracking-wider">Total time</p>
        </div>

        <div className="bg-white/80 md:bg-white rounded-xl md:rounded-2xl p-3.5 md:p-5 border border-[#EAE4DE] md:border-neutral-200/80 md:shadow-2xs flex flex-col items-center text-center">
          <Calendar size={16} className="text-[#81766D] md:hidden mb-1.5 stroke-[1.7]" />
          <div className="hidden md:flex w-11 h-11 rounded-2xl bg-violet-500/10 text-violet-600 border border-violet-500/20 items-center justify-center mb-2.5">
            <Calendar size={18} className="stroke-[1.8]" />
          </div>
          <p className="font-serif md:font-sans text-2xl sm:text-3xl font-semibold md:font-extrabold text-[#38312B] md:text-neutral-900 tracking-tight mb-0.5">
             {stats.monthlyData.filter(m => m.minutes > 0).length}
          </p>
          <p className="text-[11.5px] md:text-xs text-[#81766D] md:text-neutral-500 font-medium md:font-semibold uppercase tracking-wider">Active months</p>
        </div>
      </div>

      <div className="bg-white/80 md:bg-white rounded-xl md:rounded-3xl p-4 md:p-7 border border-[#EAE4DE] md:border-neutral-200/80 md:shadow-2xs space-y-4 relative overflow-hidden">
         <div className="hidden md:block pointer-events-none absolute -top-20 -right-20 w-56 h-56 bg-amber-400/5 rounded-full blur-3xl" />
         <div className="flex items-center justify-between relative">
            <div>
              <h3 className="text-base font-bold text-neutral-900 tracking-tight">Monthly reading time</h3>
              <p className="text-xs text-neutral-500 mt-0.5">Minutes of reading per month</p>
            </div>
            <span className="text-xs font-semibold text-neutral-600 bg-neutral-100 border border-neutral-200/70 px-3 py-1 rounded-xl">{year}</span>
         </div>
         <div className="h-64 sm:h-72 w-full relative">
            <ResponsiveContainer width="100%" height="100%">
               <BarChart data={stats.monthlyData} margin={{ top: 10, right: 8, left: -14, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f1f3" />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} interval={0} tick={{ fontSize: 11, fill: '#6b7280', fontWeight: 600 }} dy={8} />
                  <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#6b7280', fontWeight: 500 }} width={38} />
                  <Tooltip 
                     cursor={{ fill: 'rgba(0,0,0,0.03)', radius: 8 }}
                     contentStyle={{ borderRadius: '16px', border: '1px solid rgba(0,0,0,0.07)', boxShadow: '0 16px 32px -8px rgba(0,0,0,0.1)', padding: '10px 16px', background: 'rgba(255,255,255,0.95)', backdropFilter: 'blur(12px)' }}
                     labelStyle={{ fontWeight: '700', color: '#111827', marginBottom: '4px', fontSize: '12px' }}
                     itemStyle={{ fontSize: '12px', color: '#4b5563' }}
                  />
                  <Bar dataKey="minutes" fill="#171717" radius={[7, 7, 0, 0]} name="Minutes" maxBarSize={40} />
               </BarChart>
            </ResponsiveContainer>
         </div>
      </div>
    </section>
  )
}
