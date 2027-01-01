'use client'

import Link from 'next/link'
import { useApp } from '@/lib/context'

export default function PausedAndAbandonedCards() {
  const { data, isLoadingData, hasLoadedData } = useApp()

  const pausedCount = data.books.filter((b) => b.status === 'paused').length
  const abandonedCount = data.books.filter((b) => b.status === 'abandoned').length
  const isInitialLoading = isLoadingData && !hasLoadedData

  return (
    <section
      aria-label="Paused and abandoned books"
      className="px-4 sm:px-6 pb-8 md:pb-12 max-w-5xl mx-auto w-full"
    >
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        {/* Paused Books — monochrome inset editorial folio */}
        <Link
          href="/paused"
          className="lh-inset lh-inset-divider hover:bg-[#f5f5f5] active:bg-[#efefef] hover:border-[var(--lh-divider-strong)] rounded-t-xl rounded-b-none px-4 py-4 sm:px-5 sm:py-5 flex flex-col justify-between gap-4 min-h-[114px] group min-w-0"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-[var(--lh-ink-tertiary)] leading-none">
                On hold
              </span>
              <span
                aria-hidden="true"
                className="w-4 h-[2px] rounded-full bg-neutral-900/70 shrink-0"
              />
            </div>

            <h3 className="font-serif text-[18px] sm:text-[19.5px] font-semibold text-[var(--lh-ink-primary)] leading-snug tracking-tight group-hover:underline decoration-neutral-300 underline-offset-4">
              Paused Books
            </h3>
          </div>

          <div className="flex items-baseline gap-1.5 pt-2 border-t lh-divider-subtle">
            <span className="font-serif text-[26px] sm:text-[28px] font-semibold lh-metric-value">
              {isInitialLoading ? '—' : pausedCount}
            </span>
            {!isInitialLoading && (
              <span className="text-[12px] text-[var(--lh-ink-tertiary)] font-normal leading-none">
                {pausedCount === 1 ? 'book' : 'books'}
              </span>
            )}
          </div>
        </Link>

        {/* Gave Up — matching inset folio with quieter neutral tone */}
        <Link
          href="/abandoned"
          className="lh-inset lh-inset-divider hover:bg-[#f5f5f5] active:bg-[#efefef] hover:border-[var(--lh-divider-strong)] rounded-t-xl rounded-b-none px-4 py-4 sm:px-5 sm:py-5 flex flex-col justify-between gap-4 min-h-[114px] group min-w-0"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-[var(--lh-ink-muted)] leading-none">
                Archived
              </span>
              <span
                aria-hidden="true"
                className="w-4 h-[2px] rounded-full bg-neutral-300 shrink-0"
              />
            </div>

            <h3 className="font-serif text-[18px] sm:text-[19.5px] font-semibold text-[var(--lh-ink-secondary)] leading-snug tracking-tight group-hover:text-[var(--lh-ink-primary)] group-hover:underline decoration-neutral-300 underline-offset-4 transition-colors">
              Gave Up
            </h3>
          </div>

          <div className="flex items-baseline gap-1.5 pt-2 border-t lh-divider-subtle">
            <span className="font-serif text-[26px] sm:text-[28px] font-semibold text-[var(--lh-ink-secondary)] leading-none tabular-nums tracking-[-0.02em]">
              {isInitialLoading ? '—' : abandonedCount}
            </span>
            {!isInitialLoading && (
              <span className="text-[12px] text-[var(--lh-ink-muted)] font-normal leading-none">
                {abandonedCount === 1 ? 'book' : 'books'}
              </span>
            )}
          </div>
        </Link>
      </div>
    </section>
  )
}
