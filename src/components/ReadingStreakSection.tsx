'use client'

import { useMemo } from 'react'
import { Check } from 'lucide-react'
import { useApp } from '@/lib/context'
import { computeReadingStreak } from '@/lib/reading-streak'

export default function ReadingStreakSection() {
  const { data } = useApp()

  const streak = useMemo(() => computeReadingStreak(data.sessions), [data.sessions])

  return (
    <section
      aria-labelledby="reading-streak-heading"
      className="bg-[#FFFFFF] md:lithub-card rounded-2xl border border-[#EAE4DE] md:border-neutral-200/80 p-4 sm:p-5 flex flex-col justify-between gap-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2
            id="reading-streak-heading"
            className="font-serif text-[19px] font-semibold text-[#38312B] md:text-neutral-900 leading-tight tracking-tight"
          >
            Reading Streak
          </h2>
          <p className="text-[12.5px] text-[#81766D] md:text-neutral-500 mt-0.5">
            {streak.readToday
              ? 'Logged today'
              : streak.currentStreak > 0
              ? 'Read today to keep your streak'
              : 'Read today to start a streak'}
          </p>
        </div>

        <div className="text-right shrink-0">
          <p className="text-[11px] uppercase tracking-wider text-[#A49A91] md:text-neutral-400 font-medium">
            Best
          </p>
          <p className="text-[13px] font-semibold text-[#38312B] md:text-neutral-800 tabular-nums">
            {streak.bestStreak} {streak.bestStreak === 1 ? 'day' : 'days'}
          </p>
        </div>
      </div>

      <div className="flex items-baseline gap-2">
        <span className="font-serif text-[36px] font-semibold text-[#38312B] md:text-neutral-900 leading-none tabular-nums">
          {streak.currentStreak}
        </span>
        <span className="text-[14px] text-[#81766D] md:text-neutral-500 font-normal">
          {streak.currentStreak === 1 ? 'day' : 'days'}
        </span>
      </div>

      {/* Compact Monday–Sunday weekly calendar */}
      <div
        className="grid grid-cols-7 gap-1.5 pt-3 border-t border-[#F0EAE4] md:border-neutral-100"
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
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                  day.completed && day.isToday
                    ? 'bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] ring-2 ring-[#38312B]/25 ring-offset-2 ring-offset-[#FFFFFF]'
                    : day.completed
                    ? 'bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7]'
                    : day.isToday
                    ? 'border-[1.5px] border-[#38312B] md:border-neutral-900 bg-[#FFFFFF] text-[#38312B]'
                    : 'bg-[#F3EFE8]/75 md:bg-neutral-100 border border-[#EAE4DE] md:border-neutral-200/80 text-[#A49A91]'
                }`}
              >
                {day.completed ? (
                  <Check size={13} strokeWidth={2.4} />
                ) : day.isToday ? (
                  <span className="w-1.5 h-1.5 rounded-full bg-[#38312B] md:bg-neutral-900" />
                ) : null}
              </div>
              <span
                className={`text-[11px] leading-none ${
                  day.isToday
                    ? 'font-semibold text-[#38312B] md:text-neutral-900'
                    : 'font-normal text-[#81766D] md:text-neutral-500'
                }`}
              >
                {day.shortLabel}
              </span>
            </div>
          )
        })}
      </div>
    </section>
  )
}
