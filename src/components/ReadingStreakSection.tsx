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
      className="lh-inset lh-inset-divider rounded-t-xl rounded-b-none px-4 py-4 sm:px-5 sm:py-5 flex flex-col justify-between gap-4"
    >
      {/* Top editorial masthead: pure typography, strict monochrome */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3 pb-2.5 border-b lh-divider-subtle">
          <h2 id="reading-streak-heading" className="lh-label">
            Reading streak
          </h2>

          <p className="text-[11px] text-[var(--lh-ink-muted)] tabular-nums leading-none tracking-wide shrink-0">
            Best{' '}
            <span className="font-medium text-[var(--lh-ink-secondary)]">
              {streak.bestStreak} {streak.bestStreak === 1 ? 'day' : 'days'}
            </span>
          </p>
        </div>

        {/* Protagonist metric + weekly cadence tally */}
        <div className="flex items-baseline justify-between gap-3 pt-0.5">
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="font-serif text-[42px] sm:text-[46px] font-semibold lh-metric-value">
              {streak.currentStreak}
            </span>
            <span className="font-sans text-[13.5px] font-normal text-[var(--lh-ink-secondary)] tracking-tight">
              {streak.currentStreak === 1 ? 'day' : 'days'}
            </span>
          </div>

          <p className="text-[11.5px] text-[var(--lh-ink-tertiary)] tabular-nums shrink-0">
            <span className="font-medium text-[var(--lh-ink-primary)]">{completedThisWeek}</span>
            <span className="text-[var(--lh-ink-muted)]">/7 this week</span>
          </p>
        </div>
      </div>

      {/* Recessed weekly cadence strip: pure neutral inset plane */}
      <div
        className="lh-inset-deep lh-inset-divider rounded-t-lg rounded-b-none p-1.5 sm:p-2"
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
                ? 'bg-[var(--lh-surface-active)] text-[var(--lh-ink-on-dark)] shadow-[0_4px_12px_-2px_rgba(0,0,0,0.28),0_1px_3px_rgba(0,0,0,0.16)]'
                : day.completed
                ? 'bg-[var(--lh-surface-active)] text-[var(--lh-ink-on-dark)] shadow-[0_2px_6px_-1px_rgba(0,0,0,0.18)]'
                : day.isToday
                ? 'lh-elevated-sm text-[var(--lh-ink-primary)]'
                : 'bg-transparent text-[var(--lh-ink-tertiary)]'

            const labelClasses =
              day.completed && day.isToday
                ? 'font-semibold text-white'
                : day.completed
                ? 'font-medium text-white/85'
                : day.isToday
                ? 'font-semibold text-[var(--lh-ink-primary)]'
                : day.isFuture
                ? 'font-normal text-[var(--lh-ink-muted)]'
                : 'font-normal text-[var(--lh-ink-tertiary)]'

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
                      ? 'w-4 h-[3px] rounded-full bg-white'
                      : day.completed
                      ? 'w-3.5 h-[2.5px] rounded-full bg-white/90'
                      : day.isToday
                      ? 'w-3.5 h-[2.5px] rounded-full bg-neutral-900/65'
                      : day.isFuture
                      ? 'w-1 h-1 rounded-full bg-neutral-300/80'
                      : 'w-2.5 h-[1.5px] rounded-full bg-neutral-300'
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
