'use client'

import { useEffect, useState } from 'react'
import { Loader2, Star, X } from 'lucide-react'
import { formatLocalDateKey } from '@/lib/reading-streak'
import { validateFinishBookInput } from '@/lib/finish-book'
import { useModalScrollLock } from '@/lib/use-modal-scroll-lock'

interface FinishBookModalProps {
  open: boolean
  bookTitle: string
  dateStarted?: string | null
  initialDateFinished?: string | null
  initialRating?: number | null
  initialPersonalReview?: string | null
  isSubmitting?: boolean
  submitError?: string | null
  onConfirm: (values: {
    dateFinished: string
    rating: number
    personalReview: string | null
  }) => Promise<void> | void
  onCancel: () => void
}

export default function FinishBookModal({
  open,
  bookTitle,
  dateStarted,
  initialDateFinished,
  initialRating,
  initialPersonalReview,
  isSubmitting = false,
  submitError = null,
  onConfirm,
  onCancel,
}: FinishBookModalProps) {
  const todayLocal = formatLocalDateKey(new Date())
  const normalizedStarted = dateStarted ? dateStarted.slice(0, 10) : undefined

  const [dateFinished, setDateFinished] = useState<string>(
    initialDateFinished ? initialDateFinished.slice(0, 10) : todayLocal
  )
  const [rating, setRating] = useState<number>(
    initialRating && initialRating >= 1 && initialRating <= 5 ? initialRating : 0
  )
  const [personalReview, setPersonalReview] = useState<string>(initialPersonalReview || '')
  const [hoveredRating, setHoveredRating] = useState<number>(0)
  const [validationError, setValidationError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setDateFinished(initialDateFinished ? initialDateFinished.slice(0, 10) : formatLocalDateKey(new Date()))
    setRating(initialRating && initialRating >= 1 && initialRating <= 5 ? initialRating : 0)
    setPersonalReview(initialPersonalReview || '')
    setHoveredRating(0)
    setValidationError(null)
  }, [open, initialDateFinished, initialRating, initialPersonalReview])

  useModalScrollLock(open, () => {
    if (!isSubmitting) onCancel()
  })

  if (!open) return null

  const activeError = validationError || submitError
  const displayedStars = hoveredRating || rating

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return

    const result = validateFinishBookInput({
      dateFinished,
      rating: rating || null,
      personalReview,
      dateStarted: normalizedStarted,
      todayKey: todayLocal,
    })

    if (!result.valid) {
      setValidationError(result.error)
      return
    }

    setValidationError(null)
    await onConfirm({
      dateFinished: result.dateFinished,
      rating: result.rating,
      personalReview: result.personalReview,
    })
  }

  return (
    <div
      className="fixed inset-0 z-[120] bg-neutral-950/55 backdrop-blur-sm flex items-center justify-center p-4 overflow-hidden overscroll-none"
      onClick={() => {
        if (!isSubmitting) onCancel()
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="finish-book-modal-title"
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#FFFFFF] border border-[#E5E5E5] lithub-surface-lg overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#E5E5E5]">
          <div className="min-w-0">
            <h3
              id="finish-book-modal-title"
              className="font-serif text-xl font-semibold text-[#111111] leading-tight"
            >
              Finish book
            </h3>
            <p className="text-xs text-[#525252] mt-1 truncate">
              {bookTitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            aria-label="Cancel"
            className="p-1.5 rounded-full text-[#525252] hover:text-[#111111] hover:bg-[#F5F5F5] disabled:opacity-50 transition cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5">
          {activeError && (
            <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {activeError}
            </div>
          )}

          <div>
            <label
              htmlFor="finish-book-date"
              className="block text-xs font-medium text-[#111111] mb-1.5"
            >
              Completion date
            </label>
            <input
              id="finish-book-date"
              type="date"
              min={normalizedStarted}
              max={todayLocal}
              value={dateFinished}
              disabled={isSubmitting}
              onChange={(e) => {
                setValidationError(null)
                setDateFinished(e.target.value)
              }}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FAFAFA] border border-[#E5E5E5] text-sm text-[#111111] focus:outline-none focus:ring-2 focus:ring-[#737373]"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-[#111111] mb-2">
              Rating
            </span>
            <div
              className="flex items-center gap-1.5"
              onMouseLeave={() => setHoveredRating(0)}
              role="radiogroup"
              aria-label="Book rating"
            >
              {[1, 2, 3, 4, 5].map((star) => {
                const isFilled = displayedStars >= star
                return (
                  <button
                    key={star}
                    type="button"
                    disabled={isSubmitting}
                    onMouseEnter={() => setHoveredRating(star)}
                    onClick={() => {
                      setValidationError(null)
                      setRating(star)
                    }}
                    role="radio"
                    aria-checked={rating === star}
                    aria-label={`${star} ${star === 1 ? 'star' : 'stars'}`}
                    className={`p-1.5 rounded-lg transition cursor-pointer disabled:opacity-50 ${
                      isFilled
                        ? 'text-neutral-900'
                        : 'text-neutral-300 hover:text-neutral-600'
                    }`}
                  >
                    <Star size={22} fill={isFilled ? 'currentColor' : 'none'} className="stroke-[1.75]" />
                  </button>
                )
              })}
              <span className="ml-2 text-xs text-[#525252] tabular-nums">
                {rating > 0 ? `${rating} / 5` : 'Select 1 to 5 stars'}
              </span>
            </div>
          </div>

          <div>
            <label
              htmlFor="finish-book-review"
              className="block text-xs font-medium text-[#111111] mb-1.5"
            >
              Personal reflection <span className="text-[#737373] font-normal">(optional)</span>
            </label>
            <textarea
              id="finish-book-review"
              rows={3}
              maxLength={5000}
              value={personalReview}
              disabled={isSubmitting}
              onChange={(e) => setPersonalReview(e.target.value)}
              placeholder="What did you think about this read?"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAFAFA] border border-[#E5E5E5] text-sm text-[#111111] placeholder:text-[#737373] focus:outline-none focus:ring-2 focus:ring-[#737373] resize-none leading-relaxed"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E5E5E5]">
            <button
              type="button"
              onClick={onCancel}
              disabled={isSubmitting}
              className="min-h-[40px] px-4 py-2 rounded-xl text-sm font-medium text-[#525252] hover:text-[#111111] hover:bg-[#F5F5F5] disabled:opacity-50 transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || rating < 1 || !dateFinished}
              className="min-h-[40px] px-5 py-2 rounded-xl bg-[#111111] hover:bg-[#000000] disabled:opacity-45 text-[#FFFFFF] text-sm font-medium inline-flex items-center justify-center gap-2 transition cursor-pointer"
            >
              {isSubmitting && <Loader2 size={14} className="animate-spin" />}
              <span>{isSubmitting ? 'Saving...' : 'Mark as finished'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
