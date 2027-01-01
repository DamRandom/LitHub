'use client'

import { useState } from 'react'
import { Star, X } from 'lucide-react'
import type { Book } from '@/lib/store'
import { formatCycleOrdinal, getSortedReadingCycles } from '@/lib/reading-history'
import { computeReadingDurationDays, formatReadingDurationDays } from '@/lib/reading-lifecycle'
import { hasRealBookRating } from '@/lib/finish-book'
import { useModalScrollLock } from '@/lib/use-modal-scroll-lock'

interface ReadingHistoryModalProps {
  open: boolean
  book: Book
  onClose: () => void
}

function formatEditorialDate(dateStr?: string | null): string {
  if (!dateStr) return '—'
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim())
  if (isoMatch) {
    const d = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]))
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    }
  }
  return dateStr.slice(0, 10)
}

export default function ReadingHistoryModal({
  open,
  book,
  onClose,
}: ReadingHistoryModalProps) {
  useModalScrollLock(open, onClose)
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({})

  if (!open) return null

  const cycles = getSortedReadingCycles(book)
  const toggleExpanded = (id: string) =>
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }))

  return (
    <div
      className="fixed inset-0 z-[120] bg-neutral-950/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-hidden overscroll-none"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="reading-history-modal-title"
    >
      <div
        className="w-full max-w-lg max-h-[85dvh] rounded-2xl bg-[#FFFFFF] border border-[#E5E5E5] lithub-surface-lg flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#E5E5E5] shrink-0">
          <div className="min-w-0">
            <h3
              id="reading-history-modal-title"
              className="font-serif text-xl font-semibold text-[#111111] leading-tight"
            >
              Reading History
            </h3>
            <p className="text-xs text-[#525252] mt-1 truncate">
              {book.title} · {cycles.length} {cycles.length === 1 ? 'read' : 'reads'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reading history"
            className="p-1.5 rounded-full text-[#525252] hover:text-[#111111] hover:bg-[#F5F5F5] transition cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 divide-y divide-[#E5E5E5]">
          {cycles.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#525252]">
              No reading history recorded yet.
            </p>
          ) : (
            cycles.map((cycle) => {
              const duration = formatReadingDurationDays(
                computeReadingDurationDays(cycle.startedAt, cycle.finishedAt)
              )
              const hasRating = hasRealBookRating(cycle.rating)
              const isInProgress = !cycle.finishedAt

              return (
                <article
                  key={cycle.id || `history-cycle-${cycle.cycleNumber}`}
                  className="py-4 first:pt-1 last:pb-1 space-y-2"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-serif text-[16px] font-semibold text-[#111111]">
                        {formatCycleOrdinal(cycle.cycleNumber)}
                      </span>
                      {isInProgress && (
                        <span className="text-[11px] font-medium text-[#525252] bg-[#F5F5F5] border border-[#E5E5E5] px-2 py-0.5 rounded-full">
                          In progress
                        </span>
                      )}
                    </div>

                    {hasRating && (
                      <div
                        className="flex items-center gap-0.5 text-neutral-900 shrink-0"
                        aria-label={`Rated ${cycle.rating} out of 5`}
                      >
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Star
                            key={star}
                            size={12}
                            fill={(cycle.rating || 0) >= star ? 'currentColor' : 'none'}
                            className={(cycle.rating || 0) >= star ? 'text-neutral-900' : 'text-neutral-300'}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#525252] tabular-nums">
                    <span>Started {formatEditorialDate(cycle.startedAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {cycle.finishedAt
                        ? `Finished ${formatEditorialDate(cycle.finishedAt)}`
                        : 'Not finished yet'}
                    </span>
                    {duration && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{duration}</span>
                      </>
                    )}
                  </div>

                  {cycle.personalReview && cycle.personalReview.trim() !== '' && (() => {
                    const cycleKey = cycle.id || `history-cycle-${cycle.cycleNumber}`
                    const isLong = cycle.personalReview.length > 220
                    const isExpanded = Boolean(expandedIds[cycleKey])
                    return (
                      <div className="pt-1 space-y-1">
                        <p
                          className={`text-[13.5px] text-[#111111]/90 leading-relaxed whitespace-pre-line ${
                            isLong && !isExpanded ? 'line-clamp-3' : ''
                          }`}
                        >
                          {cycle.personalReview}
                        </p>
                        {isLong && (
                          <button
                            type="button"
                            onClick={() => toggleExpanded(cycleKey)}
                            className="text-xs font-medium text-[#525252] hover:text-[#111111] transition cursor-pointer"
                          >
                            {isExpanded ? 'Show less' : 'Show more'}
                          </button>
                        )}
                      </div>
                    )
                  })()}
                </article>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
