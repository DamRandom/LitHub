import type { Book } from './store'

export type AsyncViewState = 'loading' | 'success' | 'empty' | 'error'

/**
 * Returns the primary reading button label strictly from the book's persisted status:
 * - "reading" -> "Continue"
 * - any other status ("unread", "finished", "abandoned", etc.) -> "Read"
 */
export function getBookReadActionLabel(status: Book['status'] | string | undefined): 'Continue' | 'Read' {
  return status === 'reading' ? 'Continue' : 'Read'
}

/**
 * Combines multiple independent loading flags: loading remains true until
 * every required dependency has finished loading.
 */
export function combineLoadingFlags(...flags: boolean[]): boolean {
  return flags.some(Boolean)
}

/**
 * Resolves a consistent UI view state that never mistakes a pending or failed
 * request for a valid empty result.
 */
export function resolveAsyncViewState(params: {
  isLoading: boolean
  hasLoaded: boolean
  error: string | null | undefined
  itemCount: number
}): AsyncViewState {
  const { isLoading, hasLoaded, error, itemCount } = params

  if (isLoading && !hasLoaded) {
    return 'loading'
  }
  if (!hasLoaded && !error) {
    return 'loading'
  }
  if (error && itemCount === 0) {
    return 'error'
  }
  if (isLoading && itemCount === 0) {
    return 'loading'
  }
  if (itemCount === 0) {
    return 'empty'
  }
  return 'success'
}
