import type { Book, Collection } from './store'

export type CollectionSortField = 'name' | 'added' | 'books' | 'author'
export type CollectionSortDirection = 'asc' | 'desc'

export interface CollectionFilterOptions {
  search: string
  sortField: CollectionSortField
  sortDir: CollectionSortDirection
}

type OrderedBook = Book & {
  createdAt?: string | null
  seriesOrder?: number | null
}

function compareSeriesBooks(a: OrderedBook, b: OrderedBook): number {
  const aOrder = typeof a.seriesOrder === 'number' && Number.isFinite(a.seriesOrder) ? a.seriesOrder : null
  const bOrder = typeof b.seriesOrder === 'number' && Number.isFinite(b.seriesOrder) ? b.seriesOrder : null
  if (aOrder !== null && bOrder !== null && aOrder !== bOrder) {
    return aOrder - bOrder
  }
  if (aOrder !== null && bOrder === null) return -1
  if (aOrder === null && bOrder !== null) return 1

  const aCreated = (a.createdAt || a.addedAt || '').trim()
  const bCreated = (b.createdAt || b.addedAt || '').trim()
  if (aCreated && bCreated && aCreated !== bCreated) {
    return aCreated.localeCompare(bCreated)
  }

  const titleCmp = (a.title || '').localeCompare(b.title || '')
  if (titleCmp !== 0) return titleCmp
  return (a.id || '').localeCompare(b.id || '')
}

export function getBooksForCollection(books: Book[], collectionId: string): Book[] {
  return books
    .filter((b) => b.sagaId === collectionId)
    .sort((a, b) => compareSeriesBooks(a as OrderedBook, b as OrderedBook))
}

function compareLatestAddedDesc(a: OrderedBook, b: OrderedBook): number {
  const aCreated = (a.createdAt || a.addedAt || '').trim()
  const bCreated = (b.createdAt || b.addedAt || '').trim()
  if (aCreated && bCreated && aCreated !== bCreated) {
    return bCreated.localeCompare(aCreated)
  }
  if (aCreated && !bCreated) return -1
  if (!aCreated && bCreated) return 1

  const aOrder = typeof a.seriesOrder === 'number' && Number.isFinite(a.seriesOrder) ? a.seriesOrder : null
  const bOrder = typeof b.seriesOrder === 'number' && Number.isFinite(b.seriesOrder) ? b.seriesOrder : null
  if (aOrder !== null && bOrder !== null && aOrder !== bOrder) {
    return bOrder - aOrder
  }
  if (aOrder !== null && bOrder === null) return -1
  if (aOrder === null && bOrder !== null) return 1

  const titleCmp = (b.title || '').localeCompare(a.title || '')
  if (titleCmp !== 0) return titleCmp
  return (b.id || '').localeCompare(a.id || '')
}

/**
 * Derives the representative cover image of a series directly from its books
 * (single source of truth — never stored separately on Collection).
 * Deterministically selects the cover of the most recently added book in the series
 * that has a non-empty coverImage.
 */
export function getCollectionCoverImage(books: Book[], collectionId: string): string | null {
  const candidates = books.filter(
    (b) => b.sagaId === collectionId && typeof b.coverImage === 'string' && b.coverImage.trim() !== ''
  ) as OrderedBook[]

  if (candidates.length === 0) return null

  candidates.sort(compareLatestAddedDesc)
  return candidates[0]?.coverImage ? candidates[0].coverImage.trim() : null
}

export function getCollectionAuthorsLabel(colBooks: Book[]): string {
  const seen = new Set<string>()
  const authors: string[] = []
  for (const book of colBooks) {
    const cleaned = (book.author || '').trim()
    if (!cleaned) continue
    const key = cleaned.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      authors.push(cleaned)
    }
  }
  return authors.join(', ')
}

export function filterAndSortCollections(
  collections: Collection[],
  books: Book[],
  options: CollectionFilterOptions
): Collection[] {
  const { search, sortField, sortDir } = options
  const q = search.trim().toLowerCase()

  let result = [...collections]

  if (q !== '') {
    result = result.filter((col) => {
      if (col.name.toLowerCase().includes(q)) return true
      const colBooks = getBooksForCollection(books, col.id)
      if (colBooks.some((b) => b.author?.toLowerCase().includes(q))) return true
      if (colBooks.some((b) => b.title?.toLowerCase().includes(q))) return true
      if (colBooks.some((b) => (b.tags || []).some((tag) => tag.toLowerCase().includes(q)))) {
        return true
      }
      return false
    })
  }

  result.sort((a, b) => {
    const aBooks = getBooksForCollection(books, a.id)
    const bBooks = getBooksForCollection(books, b.id)

    let cmp = 0
    switch (sortField) {
      case 'name':
        cmp = a.name.localeCompare(b.name)
        break
      case 'author':
        cmp = getCollectionAuthorsLabel(aBooks).localeCompare(getCollectionAuthorsLabel(bBooks))
        break
      case 'books':
        cmp = aBooks.length - bBooks.length
        if (cmp === 0) cmp = a.name.localeCompare(b.name)
        break
      case 'added':
        cmp = (a.createdAt ?? '').localeCompare(b.createdAt ?? '')
        break
    }

    return sortDir === 'asc' ? cmp : -cmp
  })

  return result
}
