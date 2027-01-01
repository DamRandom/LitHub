import { formatLocalDateKey } from '@/lib/reading-streak'
import { isFutureCalendarDate, isValidCalendarDateKey } from '@/lib/validation'

export interface FinishBookInput {
  dateFinished: string
  rating: number | null
  personalReview?: string | null
  dateStarted?: string | null
  todayKey?: string
}

export type FinishBookValidationResult =
  | {
      valid: true
      dateFinished: string
      rating: number
      personalReview: string | null
    }
  | {
      valid: false
      error: string
      field: 'dateFinished' | 'rating' | 'personalReview'
    }

/**
 * Validates the user's inputs when marking a book as Finished.
 * - Requires a valid YYYY-MM-DD completion date that is neither in the future
 *   nor earlier than dateStarted (when present).
 * - Requires an explicit integer rating between 1 and 5 (never auto-assigns 5).
 */
export function validateFinishBookInput(input: FinishBookInput): FinishBookValidationResult {
  const normalizedDate = typeof input.dateFinished === 'string' ? input.dateFinished.trim().slice(0, 10) : ''
  if (!normalizedDate || !isValidCalendarDateKey(normalizedDate)) {
    return {
      valid: false,
      field: 'dateFinished',
      error: 'Please select a valid completion date.',
    }
  }

  const today = input.todayKey || formatLocalDateKey(new Date())
  if (normalizedDate > today || isFutureCalendarDate(normalizedDate)) {
    return {
      valid: false,
      field: 'dateFinished',
      error: 'Completion date cannot be in the future.',
    }
  }

  const normalizedStarted =
    typeof input.dateStarted === 'string' && input.dateStarted.trim()
      ? input.dateStarted.trim().slice(0, 10)
      : null
  if (normalizedStarted && isValidCalendarDateKey(normalizedStarted) && normalizedDate < normalizedStarted) {
    return {
      valid: false,
      field: 'dateFinished',
      error: 'Completion date cannot be earlier than the start date.',
    }
  }

  const rating = input.rating
  if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return {
      valid: false,
      field: 'rating',
      error: 'Please select a rating from 1 to 5 stars.',
    }
  }

  const normalizedReview =
    typeof input.personalReview === 'string' && input.personalReview.trim().length > 0
      ? input.personalReview.trim().slice(0, 5000)
      : null

  return {
    valid: true,
    dateFinished: normalizedDate,
    rating,
    personalReview: normalizedReview,
  }
}

/**
 * Returns true only when a book has a real user-assigned rating (1–5).
 * Unrated books (0, null, undefined) must not render fictitious stars.
 */
export function hasRealBookRating(rating: number | null | undefined): boolean {
  return typeof rating === 'number' && Number.isFinite(rating) && rating >= 1 && rating <= 5
}
