import { deleteOwnedPrivateFile } from './index'

export const MAX_REMOTE_PERSONAL_BOOK_FILES = 2

export interface RetainableBookRecord {
  id: string
  defaultBookKey?: string | null
  fileUrl?: string | null
  deletedAt?: Date | null
  lastOpenedAt?: Date | string | null
  updatedAt?: Date | string | null
  createdAt?: Date | string | null
}

function toTimestampMs(val: Date | string | null | undefined): number {
  if (!val) return 0
  const ms = val instanceof Date ? val.getTime() : new Date(val).getTime()
  return Number.isFinite(ms) ? ms : 0
}

/**
 * Pure selector for LitHub's Remote 2+2 Active Book Binary Retention Policy:
 * - Permanent default catalog books (`defaultBookKey !== null` or `/catalog/defaults/...`) are NEVER evicted.
 * - Covers and quote images are NEVER subject to this limit.
 * - Up to `maxPersonalFiles` (default: 2) most recently used personal book binaries remain in remote storage
 *   (always protecting `protectedBookId` if provided).
 * - Excess personal books are returned for binary eviction ONLY (their PostgreSQL metadata, progress,
 *   notes, quotes, sessions, and statistics are 100% preserved).
 */
export function selectRemoteBookFilesToEvict<T extends RetainableBookRecord>(
  books: T[],
  protectedBookId?: string | null,
  maxPersonalFiles: number = MAX_REMOTE_PERSONAL_BOOK_FILES
): T[] {
  const personalWithBinary = books.filter(
    (b) =>
      !b.deletedAt &&
      !b.defaultBookKey &&
      typeof b.fileUrl === 'string' &&
      b.fileUrl.startsWith('/api/files/') &&
      b.fileUrl.includes('/books/')
  )

  if (personalWithBinary.length <= maxPersonalFiles) {
    return []
  }

  // Sort most recently used first; protectedBookId always gets top priority
  const sorted = [...personalWithBinary].sort((a, b) => {
    if (protectedBookId && a.id === protectedBookId) return -1
    if (protectedBookId && b.id === protectedBookId) return 1
    const recencyA =
      toTimestampMs(a.lastOpenedAt) || toTimestampMs(a.updatedAt) || toTimestampMs(a.createdAt)
    const recencyB =
      toTimestampMs(b.lastOpenedAt) || toTimestampMs(b.updatedAt) || toTimestampMs(b.createdAt)
    return recencyB - recencyA
  })

  return sorted.slice(maxPersonalFiles)
}

interface RetentionPrismaLike {
  book: {
    findMany(args: {
      where: Record<string, unknown>
      select?: Record<string, boolean>
    }): Promise<RetainableBookRecord[]>
    update(args: {
      where: { id: string }
      data: Record<string, unknown>
    }): Promise<unknown>
  }
}

/**
 * Enforces the 2+2 remote book binary retention policy for `usuario`:
 * deletes remote binaries for excess personal books beyond the 2 most recently used,
 * clearing only `Book.fileUrl` while preserving all notes, quotes, sessions, and stats.
 */
export async function enforceRemoteBookRetention(
  prismaClient: RetentionPrismaLike,
  usuario: string,
  protectedBookId?: string | null,
  maxPersonalFiles: number = MAX_REMOTE_PERSONAL_BOOK_FILES
): Promise<{ evictedBookIds: string[] }> {
  const books = await prismaClient.book.findMany({
    where: { usuario, deletedAt: null },
    select: {
      id: true,
      defaultBookKey: true,
      fileUrl: true,
      deletedAt: true,
      lastOpenedAt: true,
      updatedAt: true,
      createdAt: true,
    },
  })

  const toEvict = selectRemoteBookFilesToEvict(books, protectedBookId, maxPersonalFiles)
  const evictedBookIds: string[] = []

  for (const book of toEvict) {
    if (book.fileUrl) {
      await deleteOwnedPrivateFile(book.fileUrl, usuario)
      await prismaClient.book.update({
        where: { id: book.id },
        data: { fileUrl: '' },
      })
      evictedBookIds.push(book.id)
    }
  }

  return { evictedBookIds }
}
