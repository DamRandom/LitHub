'use client'

import { useMemo } from 'react'
import { BookOpen } from 'lucide-react'
import { useApp } from '@/lib/context'
import { computeReadingStreak } from '@/lib/reading-streak'

export default function ReadingStreakSection() {
  const { data } = useApp()

  const streak = useMemo(() => computeReadingStreak(data.sessions), [data.sessions])

  return (
    <section
      aria-labelledby="reading-streak-heading"
      className="bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] lithub-surface px-4 py-3.5 sm:px-5 sm:py-4 flex flex-col justify-between gap-3"
    >
      {/* Compact horizontal editorial header */}
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <BookOpen
              size={13}
              className="text-[#81766D] md:text-neutral-500 stroke-[1.8] shrink-0"
              aria-hidden="true"
            />
            <h2
              id="reading-streak-heading"
              className="text-[11px] font-medium uppercase tracking-wider text-[#81766D] md:text-neutral-500 leading-none"
            >
              Reading streak
            </h2>
          </div>

          <p className="font-serif text-[22px] sm:text-[24px] font-semibold text-[#38312B] md:text-neutral-900 leading-tight tracking-tight mt-1 tabular-nums">
            {streak.currentStreak}{' '}
            <span className="font-sans text-[13px] font-normal text-[#81766D] md:text-neutral-500">
              {streak.currentStreak === 1 ? 'day' : 'days'}
            </span>
          </p>
        </div>

        <p className="text-[11.5px] text-[#A49A91] md:text-neutral-400 tabular-nums shrink-0 pb-0.5">
          Best {streak.bestStreak} {streak.bestStreak === 1 ? 'day' : 'days'}
        </p>
      </div>

      {/* Compact single-row Monday–Sunday weekly indicators */}
      <div
        className="grid grid-cols-7 gap-1 pt-2.5 border-t border-[#F0EAE4] md:border-neutral-100"
        role="list"
        aria-label="Weekly reading activity, Monday to Sunday"
      >
        {streak.weekDays.map((day) => {
          const stateLabel = day.completed
            ? 'Completed'
            : day.isToday
            ? 'Today, pending'
            : day.isFuture
            ? 'Upcoming'
            : 'No reading'

          return (
            <div
              key={day.dateKey}
              role="listitem"
              aria-label={`${day.dayName}: ${stateLabel}`}
              className="flex flex-col items-center gap-1.5"
            >
              <span
                aria-hidden="true"
                className={`w-5 h-5 sm:w-6 sm:h-6 rounded-full transition-colors ${
                  day.completed && day.isToday
                    ? 'bg-[#38312B] md:bg-neutral-900 ring-1 ring-[#38312B]/35 ring-offset-2 ring-offset-[#FFFFFF]'
                    : day.completed
                    ? 'bg-[#38312B] md:bg-neutral-900'
                    : day.isToday
                    ? 'bg-[#F3EFE8] md:bg-neutral-100 border-[1.5px] border-[#38312B] md:border-neutral-800'
                    : 'bg-[#F3EFE8] md:bg-neutral-100 border border-[#EAE4DE] md:border-neutral-200/80'
                }`}
              />
              <span
                className={`text-[10.5px] leading-none tracking-tight ${
                  day.isToday
                    ? 'font-semibold text-[#38312B] md:text-neutral-900'
                    : 'font-normal text-[#81766D] md:text-neutral-500'
                }`}
              >
                {day.abbrLabel}
              </span>
            </div>
          )
        })}
      </div>
    </section>
  )
}
