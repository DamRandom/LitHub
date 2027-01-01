'use client'

import { useMemo } from 'react'
import { useApp } from '@/lib/context'
import { computeReadingStreak } from '@/lib/reading-streak'

export default function ReadingStreakSection() {
  const { data } = useApp()

  const streak = useMemo(() => computeReadingStreak(data.sessions), [data.sessions])
  const completedThisWeek = useMemo(
    () => streak.weekDays.filter((day) => day.completed).length,
    [streak.weekDays]
  )

  return (
    <section
      aria-labelledby="reading-streak-heading"
      className="bg-[#F6F2EC]/65 md:bg-[#F7F4EF]/70 rounded-t-xl rounded-b-none border-0 border-b border-[#E5DDD4] md:border-neutral-200/80 shadow-[inset_0_2px_6px_rgba(56,49,43,0.04)] px-4 py-4 sm:px-5 sm:py-5 flex flex-col justify-between gap-4"
    >
      {/* Top editorial masthead: pure typography, zero decorative icons */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-[#EAE4DE]/80 md:border-neutral-200/60">
          <h2
            id="reading-streak-heading"
            className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#81766D] md:text-neutral-500 leading-none"
          >
            Reading streak
          </h2>

          <p className="text-[11px] text-[#A49A91] md:text-neutral-400 tabular-nums leading-none tracking-wide shrink-0">
            Best{' '}
            <span className="font-medium text-[#6C6259] md:text-neutral-600">
              {streak.bestStreak} {streak.bestStreak === 1 ? 'day' : 'days'}
            </span>
          </p>
        </div>

        {/* Protagonist numeral + understated weekly cadence tally */}
        <div className="flex items-baseline justify-between gap-3 pt-0.5">
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="font-serif text-[42px] sm:text-[46px] font-semibold text-[#38312B] md:text-neutral-900 leading-[0.95] tracking-[-0.03em] tabular-nums">
              {streak.currentStreak}
            </span>
            <span className="font-sans text-[13.5px] font-normal text-[#81766D] md:text-neutral-500 tracking-tight">
              {streak.currentStreak === 1 ? 'day' : 'days'}
            </span>
          </div>

          <p className="text-[11.5px] text-[#81766D] md:text-neutral-500 tabular-nums shrink-0">
            <span className="font-medium text-[#38312B] md:text-neutral-800">{completedThisWeek}</span>
            <span className="text-[#A49A91] md:text-neutral-400">/7 this week</span>
          </p>
        </div>
      </div>

      {/* Recessed weekly cadence strip: integrated surface, soft inset depth, subtle bottom rule */}
      <div
        className="bg-[#F2EDE6]/55 md:bg-[#F3EFE9]/60 rounded-t-lg rounded-b-none border-0 border-b border-[#E8E0D7]/90 md:border-neutral-200/70 p-1.5 sm:p-2 shadow-[inset_0_2px_5px_rgba(56,49,43,0.045)]"
        role="list"
        aria-label="Weekly reading activity, Monday to Sunday"
      >
        <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
          {streak.weekDays.map((day) => {
            const stateLabel = day.completed
              ? 'Completed'
              : day.isToday
              ? 'Today, pending'
              : day.isFuture
              ? 'Upcoming'
              : 'No reading'

            const tileClasses =
              day.completed && day.isToday
                ? 'bg-[#38312B] md:bg-neutral-900 text-[#FAF8F5] shadow-[0_3px_8px_rgba(56,49,43,0.22),0_1px_2px_rgba(56,49,43,0.14)]'
                : day.completed
                ? 'bg-[#38312B] md:bg-neutral-900 text-[#FAF8F5] shadow-[0_1px_3px_rgba(56,49,43,0.16)]'
                : day.isToday
                ? 'bg-[#FCFBF9] text-[#38312B] md:text-neutral-900 shadow-[0_2px_8px_rgba(56,49,43,0.10),0_1px_2px_rgba(56,49,43,0.06)]'
                : 'bg-transparent text-[#81766D] md:text-neutral-500'

            const labelClasses =
              day.completed && day.isToday
                ? 'font-semibold text-[#FAF8F5]'
                : day.completed
                ? 'font-medium text-[#FAF8F5]/85'
                : day.isToday
                ? 'font-semibold text-[#38312B] md:text-neutral-900'
                : day.isFuture
                ? 'font-normal text-[#B5ACA3] md:text-neutral-400'
                : 'font-normal text-[#81766D] md:text-neutral-500'

            return (
              <div
                key={day.dateKey}
                role="listitem"
                aria-label={`${day.dayName}: ${stateLabel}`}
                className={`rounded-lg py-2 px-0.5 flex flex-col items-center justify-between gap-2 transition-all ${tileClasses}`}
              >
                <span className={`text-[10px] sm:text-[10.5px] leading-none tracking-[0.02em] ${labelClasses}`}>
                  {day.abbrLabel}
                </span>

                <span
                  aria-hidden="true"
                  className={
                    day.completed && day.isToday
                      ? 'w-4 h-[3px] rounded-full bg-[#FAF8F5]'
                      : day.completed
                      ? 'w-3.5 h-[2.5px] rounded-full bg-[#FAF8F5]/90'
                      : day.isToday
                      ? 'w-3.5 h-[2.5px] rounded-full bg-[#38312B]/65 md:bg-neutral-800/65'
                      : day.isFuture
                      ? 'w-1 h-1 rounded-full bg-[#DDD5CC] md:bg-neutral-300'
                      : 'w-2.5 h-[1.5px] rounded-full bg-[#D6CEC5] md:bg-neutral-300'
                  }
                />
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
