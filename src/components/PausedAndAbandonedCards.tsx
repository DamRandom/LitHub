'use client'

import Link from 'next/link'
import { PauseCircle, Flag } from 'lucide-react'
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
        {/* Paused Books */}
        <Link
          href="/paused"
          className="bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] lithub-surface-sm lithub-surface-sm-interactive px-4 py-3.5 sm:px-5 sm:py-4 flex flex-col justify-between gap-3 active:bg-[#FAF8F5] hover:border-[#D8CFC6] group min-w-0"
        >
          <div className="flex flex-col gap-2 min-w-0">
            <PauseCircle
              size={17}
              className="text-[#81766D] stroke-[1.6] group-hover:text-[#38312B] transition-colors shrink-0"
              aria-hidden="true"
            />
            <h3 className="font-serif text-[18px] sm:text-[19px] font-semibold text-[#38312B] leading-snug tracking-tight">
              Paused Books
            </h3>
          </div>

          <p className="text-[13px] text-[#81766D] font-normal tabular-nums leading-none">
            {isInitialLoading
              ? '—'
              : `${pausedCount} ${pausedCount === 1 ? 'book' : 'books'}`}
          </p>
        </Link>

        {/* Gave Up */}
        <Link
          href="/abandoned"
          className="bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] lithub-surface-sm lithub-surface-sm-interactive px-4 py-3.5 sm:px-5 sm:py-4 flex flex-col justify-between gap-3 active:bg-[#FAF8F5] hover:border-[#D8CFC6] group min-w-0"
        >
          <div className="flex flex-col gap-2 min-w-0">
            <Flag
              size={17}
              className="text-[#81766D] stroke-[1.6] group-hover:text-[#38312B] transition-colors shrink-0"
              aria-hidden="true"
            />
            <h3 className="font-serif text-[18px] sm:text-[19px] font-semibold text-[#38312B] leading-snug tracking-tight">
              Gave Up
            </h3>
          </div>

          <p className="text-[13px] text-[#81766D] font-normal tabular-nums leading-none">
            {isInitialLoading
              ? '—'
              : `${abandonedCount} ${abandonedCount === 1 ? 'book' : 'books'}`}
          </p>
        </Link>
      </div>
    </section>
  )
}
