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
      className="px-4 sm:px-6 pb-8 md:pb-14 max-w-5xl mx-auto w-full"
    >
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        {/* Paused Books */}
        <Link
          href="/paused"
          className="relative overflow-hidden bg-[#FFFFFF] md:lithub-card rounded-2xl border border-[#EAE4DE] md:border-neutral-200/80 p-3.5 sm:p-5 flex flex-col justify-between min-h-[118px] sm:min-h-[132px] active:bg-[#FAF8F5] hover:border-[#D8CFC6] md:hover:border-neutral-300 transition-colors group"
        >
          <div className="relative z-10 space-y-2">
            <PauseCircle
              size={18}
              className="text-[#81766D] md:text-neutral-500 stroke-[1.7] group-hover:text-[#38312B] transition-colors"
              aria-hidden="true"
            />
            <h3 className="font-serif md:font-sans text-[16px] sm:text-[17px] font-semibold text-[#38312B] md:text-neutral-900 leading-snug tracking-tight pr-4">
              Paused Books
            </h3>
          </div>

          <p className="relative z-10 text-[13px] text-[#81766D] md:text-neutral-500 font-medium tabular-nums mt-3">
            {isInitialLoading
              ? '—'
              : `${pausedCount} ${pausedCount === 1 ? 'book' : 'books'}`}
          </p>

          <PauseCircle
            size={68}
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-3 -right-3 text-[#38312B] opacity-[0.045] stroke-[1.2]"
          />
        </Link>

        {/* Books I've Given Up Reading */}
        <Link
          href="/abandoned"
          className="relative overflow-hidden bg-[#FFFFFF] md:lithub-card rounded-2xl border border-[#EAE4DE] md:border-neutral-200/80 p-3.5 sm:p-5 flex flex-col justify-between min-h-[118px] sm:min-h-[132px] active:bg-[#FAF8F5] hover:border-[#D8CFC6] md:hover:border-neutral-300 transition-colors group"
        >
          <div className="relative z-10 space-y-2">
            <Flag
              size={18}
              className="text-[#81766D] md:text-neutral-500 stroke-[1.7] group-hover:text-[#38312B] transition-colors"
              aria-hidden="true"
            />
            <h3 className="font-serif md:font-sans text-[15.5px] sm:text-[17px] font-semibold text-[#38312B] md:text-neutral-900 leading-snug tracking-tight pr-3">
              Books I&apos;ve Given Up Reading
            </h3>
          </div>

          <p className="relative z-10 text-[13px] text-[#81766D] md:text-neutral-500 font-medium tabular-nums mt-3">
            {isInitialLoading
              ? '—'
              : `${abandonedCount} ${abandonedCount === 1 ? 'book' : 'books'}`}
          </p>

          <Flag
            size={64}
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-3 -right-3 text-[#38312B] opacity-[0.045] stroke-[1.2]"
          />
        </Link>
      </div>
    </section>
  )
}
