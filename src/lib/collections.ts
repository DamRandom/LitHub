import type { Book, Collection } from './store'

export type CollectionSortField = 'name' | 'added' | 'books' | 'author'
export type CollectionSortDirection = 'asc' | 'desc'

export interface CollectionFilterOptions {
  search: string
  sortField: CollectionSortField
  sortDir: CollectionSortDirection
}

export function getBooksForCollection(books: Book[], collectionId: string): Book[] {
  return books.filter((b) => b.sagaId === collectionId)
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
