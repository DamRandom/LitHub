/**
 * Pure EPUB.js boundary & spine navigation helpers.
 *
 * Uses EPUB.js's real `location.atStart`, `location.atEnd`, `location.start.index`
 * (spine index), and `location.start.displayed` page info — NEVER percentage-based
 * `currentPage <= 1` approximations — so preliminary spine items (cover, title page,
 * copyright, dedication, TOC, maps, prologue) remain 100% navigable backward and forward.
 */

export interface EpubLocationLike {
  atStart?: boolean
  atEnd?: boolean
  start?: {
    index?: number
    cfi?: string
    percentage?: number
    displayed?: {
      page?: number
      total?: number
    }
  }
  end?: {
    index?: number
    cfi?: string
    percentage?: number
    displayed?: {
      page?: number
      total?: number
    }
  }
}

export interface EpubBoundaryState {
  atStart: boolean
  atEnd: boolean
  spineIndex: number
  progressPercent: number
}

export function computeEpubBoundaryState(
  location: EpubLocationLike | null | undefined,
  totalSpineItems: number = 0
): EpubBoundaryState {
  const spineIndex =
    typeof location?.start?.index === 'number' && location.start.index >= 0
      ? location.start.index
      : 0
  const displayedPage = location?.start?.displayed?.page ?? 1
  const displayedTotal = location?.start?.displayed?.total ?? 1
  const endSpineIndex =
    typeof location?.end?.index === 'number' && location.end.index >= 0
      ? location.end.index
      : spineIndex

  // True start ONLY when on spine index 0 AND first displayed page
  const atStart = spineIndex === 0 && displayedPage <= 1

  // True end ONLY when EPUB.js reports atEnd (or we are on the final spine item's final displayed page)
  const onLastSpine = totalSpineItems > 0 && endSpineIndex >= totalSpineItems - 1
  const atEnd =
    location?.atEnd === true ||
    (onLastSpine && displayedPage >= displayedTotal && location?.atEnd !== false)

  // Progress strictly clamped to [0, 100]
  let rawPct = 0
  if (typeof location?.start?.percentage === 'number' && Number.isFinite(location.start.percentage)) {
    rawPct = location.start.percentage * 100
  } else if (totalSpineItems > 1) {
    rawPct = (spineIndex / (totalSpineItems - 1)) * 100
  }
  if (atEnd) rawPct = 100
  if (atStart && rawPct < 0) rawPct = 0

  const progressPercent = Math.min(100, Math.max(0, Math.round(rawPct)))

  return {
    atStart,
    atEnd,
    spineIndex,
    progressPercent,
  }
}

export function canNavigateEpub(
  direction: 'prev' | 'next',
  boundary: { atStart: boolean; atEnd: boolean }
): boolean {
  if (direction === 'prev') return !boundary.atStart
  return !boundary.atEnd
}
