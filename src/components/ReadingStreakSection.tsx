'use client'

import { useMemo } from 'react'
import { useApp } from '@/lib/context'
import { computeReadingStreak } from '@/lib/reading-streak'

export default function ReadingStreakSection() {
  const { data } = useApp()

  const streak = useMemo(() => computeReadingStreak(data.sessions), [data.sessions])

  return (
    <section
      aria-labelledby="reading-streak-heading"
      className="bg-[#FFFFFF] md:lithub-card rounded-2xl border border-[#EAE4DE] md:border-neutral-200/80 px-4 py-4 sm:px-5 sm:py-4 flex flex-col justify-between gap-4"
    >
      {/* Two-column editorial header: large Flame left spanning Streak + days right */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className="w-16 h-16 shrink-0 flex items-center justify-center"
            aria-hidden="true"
          >
            <picture className="w-16 h-16 block">
              <source
                srcSet="/assets/noto-fire-static.svg"
                media="(prefers-reduced-motion: reduce)"
              />
              <source srcSet="/assets/noto-fire.webp" type="image/webp" />
              <img
                src="/assets/noto-fire.gif"
                alt=""
                width={64}
                height={64}
                decoding="async"
                draggable={false}
                className="w-16 h-16 object-contain select-none pointer-events-none"
              />
            </picture>
          </div>

          <div className="flex flex-col justify-center min-w-0">
            <h2
              id="reading-streak-heading"
              className="font-serif text-[30px] sm:text-[32px] font-semibold text-[#38312B] md:text-neutral-900 leading-[1.08] tracking-tight"
            >
              Streak
            </h2>
            <p className="text-[16px] text-[#81766D] md:text-neutral-500 font-normal leading-snug mt-0.5 tabular-nums">
              {streak.currentStreak} {streak.currentStreak === 1 ? 'day' : 'days'}
            </p>
          </div>
        </div>

        {streak.bestStreak > 0 && (
          <p className="text-[11.5px] text-[#A49A91] md:text-neutral-400 tabular-nums pt-1 shrink-0">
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
