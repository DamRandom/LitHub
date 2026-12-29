'use client'

import { useMemo } from 'react'
import { Flame } from 'lucide-react'
import { useApp } from '@/lib/context'
import { computeReadingStreak } from '@/lib/reading-streak'

export default function ReadingStreakSection() {
  const { data } = useApp()

  const streak = useMemo(() => computeReadingStreak(data.sessions), [data.sessions])

  return (
    <section
      aria-labelledby="reading-streak-heading"
      className="bg-[#FFFFFF] md:lithub-card rounded-2xl border border-[#EAE4DE] md:border-neutral-200/80 px-4 py-4 sm:px-5 sm:py-4 flex flex-col justify-between gap-3.5"
    >
      {/* Top block: Flame + Streak title + prominent days count */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <Flame
              size={18}
              strokeWidth={1.9}
              className="text-[#C47B52] shrink-0"
              aria-hidden="true"
            />
            <h2
              id="reading-streak-heading"
              className="font-serif text-[19px] font-semibold text-[#38312B] md:text-neutral-900 leading-tight tracking-tight"
            >
              Streak
            </h2>
          </div>

          <div className="flex items-baseline gap-1.5 pl-0.5">
            <span className="font-serif text-[32px] font-semibold text-[#38312B] md:text-neutral-900 leading-none tabular-nums">
              {streak.currentStreak}
            </span>
            <span className="text-[14px] text-[#81766D] md:text-neutral-500 font-normal">
              {streak.currentStreak === 1 ? 'day' : 'days'}
            </span>
          </div>
        </div>

        {streak.bestStreak > 0 && (
          <p className="text-[11.5px] text-[#81766D] md:text-neutral-500 tabular-nums pt-1 shrink-0">
            Best {streak.bestStreak} {streak.bestStreak === 1 ? 'day' : 'days'}
          </p>
        )}
      </div>

      {/* Compact single-row Monday–Sunday weekly indicators */}
      <div
        className="grid grid-cols-7 gap-1"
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
                className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full transition-colors ${
                  day.completed && day.isToday
                    ? 'bg-[#38312B] md:bg-neutral-900 ring-2 ring-[#38312B]/25 ring-offset-2 ring-offset-[#FFFFFF]'
                    : day.completed
                    ? 'bg-[#38312B] md:bg-neutral-900'
                    : day.isToday
                    ? 'bg-[#F3EFE8] md:bg-neutral-100 border-[1.5px] border-[#38312B] md:border-neutral-900'
                    : 'bg-[#F3EFE8] md:bg-neutral-100 border border-[#EAE4DE] md:border-neutral-200/80'
                }`}
              />
              <span
                className={`text-[11px] leading-none tracking-tight ${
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
