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
        {/* Paused Books — integrated recessed folio with espresso accent */}
        <Link
          href="/paused"
          className="bg-[#F6F2EC]/65 md:bg-[#F7F4EF]/70 hover:bg-[#F2EDE6]/90 active:bg-[#EDE7DF] rounded-t-xl rounded-b-none border-0 border-b border-[#E5DDD4] hover:border-[#C9BFB4] shadow-[inset_0_2px_6px_rgba(56,49,43,0.04)] px-4 py-4 sm:px-5 sm:py-5 flex flex-col justify-between gap-4 min-h-[114px] transition-all group min-w-0"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-[#81766D] md:text-neutral-500 leading-none">
                On hold
              </span>
              <span
                aria-hidden="true"
                className="w-4 h-[2px] rounded-full bg-[#38312B]/60 md:bg-neutral-700/60 shrink-0"
              />
            </div>

            <h3 className="font-serif text-[18px] sm:text-[19.5px] font-semibold text-[#38312B] md:text-neutral-900 leading-snug tracking-tight group-hover:underline decoration-[#C4BBB2] underline-offset-4">
              Paused Books
            </h3>
          </div>

          <div className="flex items-baseline gap-1.5 pt-2 border-t border-[#EAE4DE]/75 md:border-neutral-200/60">
            <span className="font-serif text-[26px] sm:text-[28px] font-semibold text-[#38312B] md:text-neutral-900 leading-none tabular-nums tracking-[-0.02em]">
              {isInitialLoading ? '—' : pausedCount}
            </span>
            {!isInitialLoading && (
              <span className="text-[12px] text-[#81766D] md:text-neutral-500 font-normal leading-none">
                {pausedCount === 1 ? 'book' : 'books'}
              </span>
            )}
          </div>
        </Link>

        {/* Gave Up — matching recessed folio with quieter stone tone */}
        <Link
          href="/abandoned"
          className="bg-[#F6F2EC]/55 md:bg-[#F7F4EF]/60 hover:bg-[#F2EDE6]/85 active:bg-[#EDE7DF] rounded-t-xl rounded-b-none border-0 border-b border-[#E5DDD4] hover:border-[#C9BFB4] shadow-[inset_0_2px_6px_rgba(56,49,43,0.035)] px-4 py-4 sm:px-5 sm:py-5 flex flex-col justify-between gap-4 min-h-[114px] transition-all group min-w-0"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-[#A49A91] md:text-neutral-400 leading-none">
                Archived
              </span>
              <span
                aria-hidden="true"
                className="w-4 h-[2px] rounded-full bg-[#C4BBB2] md:bg-neutral-300 shrink-0"
              />
            </div>

            <h3 className="font-serif text-[18px] sm:text-[19.5px] font-semibold text-[#5C534B] md:text-neutral-700 leading-snug tracking-tight group-hover:text-[#38312B] group-hover:underline decoration-[#C4BBB2] underline-offset-4 transition-colors">
              Gave Up
            </h3>
          </div>

          <div className="flex items-baseline gap-1.5 pt-2 border-t border-[#EAE4DE]/75 md:border-neutral-200/60">
            <span className="font-serif text-[26px] sm:text-[28px] font-semibold text-[#6C6259] md:text-neutral-700 leading-none tabular-nums tracking-[-0.02em]">
              {isInitialLoading ? '—' : abandonedCount}
            </span>
            {!isInitialLoading && (
              <span className="text-[12px] text-[#A49A91] md:text-neutral-400 font-normal leading-none">
                {abandonedCount === 1 ? 'book' : 'books'}
              </span>
            )}
          </div>
        </Link>
      </div>
    </section>
  )
}
