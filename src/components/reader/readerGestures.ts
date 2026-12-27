export type ReaderGestureAction =
  | { type: 'none' }
  | { type: 'page-next'; source: 'swipe' | 'edge-tap' }
  | { type: 'page-prev'; source: 'swipe' | 'edge-tap' }
  | { type: 'toggle-controls' }

export interface TouchGestureThresholds {
  /** Edge tap zone ratio of viewport width (clamped between edgeMinPx and edgeMaxPx). */
  edgeRatio: number
  edgeMinPx: number
  edgeMaxPx: number
  /** Minimum horizontal displacement (px) to lock into a horizontal swipe. */
  swipeLockPx: number
  /** Horizontal distance (px) required for a slow swipe to turn a page. */
  swipeDistancePx: number
  /** Shorter horizontal distance (px) allowed when gesture velocity >= swipeVelocityPxPerMs. */
  swipeFastDistancePx: number
  swipeVelocityPxPerMs: number
  /** Maximum movement (px) and duration (ms) to still count as a clean tap. */
  tapMaxMovePx: number
  tapMaxDurationMs: number
  /** Hold duration (ms) for intentional long-press text selection. */
  longPressMs: number
  /** Minimum interval (ms) between page turns so one gesture never turns two pages. */
  pageTurnDebounceMs: number
}

export const DEFAULT_GESTURE_THRESHOLDS: TouchGestureThresholds = {
  edgeRatio: 0.16,
  edgeMinPx: 44,
  edgeMaxPx: 68,
  swipeLockPx: 10,
  swipeDistancePx: 42,
  swipeFastDistancePx: 24,
  swipeVelocityPxPerMs: 0.28,
  tapMaxMovePx: 12,
  tapMaxDurationMs: 350,
  longPressMs: 500,
  pageTurnDebounceMs: 240,
}

export function getEdgeZoneWidth(
  containerWidth: number,
  thresholds: TouchGestureThresholds = DEFAULT_GESTURE_THRESHOLDS
): number {
  if (containerWidth <= 0) return thresholds.edgeMinPx
  const raw = containerWidth * thresholds.edgeRatio
  return Math.max(thresholds.edgeMinPx, Math.min(thresholds.edgeMaxPx, raw))
}

export function detectMoveAxis(
  dx: number,
  dy: number,
  thresholds: TouchGestureThresholds = DEFAULT_GESTURE_THRESHOLDS
): 'none' | 'horizontal' | 'vertical' {
  const absX = Math.abs(dx)
  const absY = Math.abs(dy)
  if (absX < thresholds.swipeLockPx && absY < thresholds.swipeLockPx) {
    return 'none'
  }
  if (absY > absX * 1.15) {
    return 'vertical'
  }
  if (absX > absY * 1.25) {
    return 'horizontal'
  }
  return 'none'
}

export interface GestureEndInput {
  startX: number
  startY: number
  endX: number
  endY: number
  durationMs: number
  containerWidth: number
  isSwiping: boolean
  isLockedVertical: boolean
  longPressTriggered: boolean
  hasActiveSelection: boolean
}

export function classifyTouchGesture(
  input: GestureEndInput,
  thresholds: TouchGestureThresholds = DEFAULT_GESTURE_THRESHOLDS
): ReaderGestureAction {
  const {
    startX,
    startY,
    endX,
    endY,
    durationMs,
    containerWidth,
    isSwiping,
    isLockedVertical,
    longPressTriggered,
    hasActiveSelection,
  } = input

  // Never navigate or toggle controls if the user performed a long-press or has active text selection
  if (longPressTriggered || hasActiveSelection || isLockedVertical) {
    return { type: 'none' }
  }

  const dx = endX - startX
  const dy = endY - startY
  const absX = Math.abs(dx)
  const absY = Math.abs(dy)
  const dt = Math.max(1, durationMs)
  const velocity = absX / dt

  // 1. Horizontal swipe takes priority over tap (mutually exclusive)
  const horizontalDominant = absX > absY * 1.2
  if ((isSwiping || horizontalDominant) && (absX >= thresholds.swipeDistancePx || (absX >= thresholds.swipeFastDistancePx && velocity >= thresholds.swipeVelocityPxPerMs))) {
    return dx < 0
      ? { type: 'page-next', source: 'swipe' }
      : { type: 'page-prev', source: 'swipe' }
  }

  // 2. Clean tap: classify by narrow left/right edge vs central content zone
  if (!isSwiping && absX <= thresholds.tapMaxMovePx && absY <= thresholds.tapMaxMovePx && durationMs <= thresholds.tapMaxDurationMs) {
    const edgeW = getEdgeZoneWidth(containerWidth, thresholds)
    if (endX <= edgeW) {
      return { type: 'page-prev', source: 'edge-tap' }
    }
    if (endX >= containerWidth - edgeW) {
      return { type: 'page-next', source: 'edge-tap' }
    }
    return { type: 'toggle-controls' }
  }

  return { type: 'none' }
}

/**
 * Expands a collapsed caret offset inside a text node to the surrounding word boundaries.
 */
export function findWordBoundaries(text: string, offset: number): { start: number; end: number } | null {
  if (!text) return null
  const clamped = Math.max(0, Math.min(offset, text.length))
  const isWordChar = (ch: string) => /[\p{L}\p{N}'’-]/u.test(ch)

  let idx = clamped
  if (idx === text.length && idx > 0) idx -= 1
  if (!isWordChar(text[idx])) {
    if (idx > 0 && isWordChar(text[idx - 1])) {
      idx -= 1
    } else if (idx + 1 < text.length && isWordChar(text[idx + 1])) {
      idx += 1
    } else {
      return null
    }
  }

  let start = idx
  while (start > 0 && isWordChar(text[start - 1])) start -= 1

  let end = idx + 1
  while (end < text.length && isWordChar(text[end])) end += 1

  if (end <= start) return null
  return { start, end }
}
