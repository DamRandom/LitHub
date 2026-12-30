import { PrismaClient } from '@prisma/client'
import type { AppData, Book, Collection } from './store'

export const SAMPLE_COLLECTION = {
  name: 'Blood and Moonlight',
  description: 'Saga de fantasía medieval y misterio de Erin Beaty',
  coverColor: '#1e1b4b',
}

export interface DefaultCatalogBook {
  defaultBookKey: string
  title: string
  author: string
  description: string
  pages: number
  format: 'epub'
  coverImage: string
  filePath: string
  fileUrl: string
  fileSha256: string
  fileSizeBytes: number
  publisher: string
  isbn: string
  language: string
  tags: string[]
  status: 'finished' | 'reading'
  progress: number
  rating: number | null
  dateStarted: string
  dateFinished: string | null
}

export const DEFAULT_BOOK_CATALOG: DefaultCatalogBook[] = [
  {
    defaultBookKey: 'default:blood-and-moonlight',
    title: 'Blood and Moonlight',
    author: 'Erin Beaty',
    description:
      'En la ciudad medieval de Collis se alza el Santo Sanctum. Catrin, una joven huérfana con una visión mágica secreta, presencia un brutal asesinato. Debido a esto, se ve arrastrada a una peligrosa cadena de crímenes y termina atrapada entre el brillante y enigmático detective Simon, quien investiga el caso con una precisión aterradora, y el asesino en serie al que este persigue. Catrin deberá ocultar sus poderes prohibidos otorgados por la luna mientras intenta evitar convertirse en la siguiente víctima.',
    pages: 448,
    format: 'epub',
    coverImage: '/catalog/defaults/blood-and-moonlight.jpg',
    filePath: '/catalog/defaults/blood-and-moonlight.epub',
    fileUrl: '/catalog/defaults/blood-and-moonlight.epub',
    fileSha256: '20b40fe6cb70acad251d897a828dbdf95e2e93676c49363214b4c6af0e265d85',
    fileSizeBytes: 1232322,
    publisher: 'Farrar, Straus and Giroux (BYR)',
    isbn: '9781250755827',
    language: 'en',
    tags: ['Fantasía oscura', 'misterio', 'thriller', 'romance', 'juvenil (Young Adult)'],
    status: 'finished',
    progress: 100,
    rating: 5,
    dateStarted: '2026-09-01',
    dateFinished: '2026-09-20',
  },
  {
    defaultBookKey: 'default:silence-and-shadow',
    title: 'Silence and Shadow',
    author: 'Erin Beaty',
    description:
      'Tras un explosivo enfrentamiento contra un despiadado asesino, la novicia Selenae Catrin y el perfilador criminal Simon huyen hacia la enorme ciudad de Londunium. Para evitar levantar sospechas, fingen estar recién casados. Sin embargo, la seguridad de ambos corre peligro cuando un consejo de líderes mágicos universitarios amenaza con borrar la memoria de Simon para proteger sus secretos. Cuando una serie de cuerpos mutilados aparece en los bosques aledaños, Simon es reclutado para perfilar al nuevo asesino, sumergiendo a ambos de regreso en un mundo de magia peligrosa, muerte y caos.',
    pages: 464,
    format: 'epub',
    coverImage: '/catalog/defaults/silence-and-shadow.jpg',
    filePath: '/catalog/defaults/silence-and-shadow.epub',
    fileUrl: '/catalog/defaults/silence-and-shadow.epub',
    fileSha256: '1ef9dadff815a2ffe77e69bfb5484d852cf8bdd015bf1f1a392017ffd53f1eac',
    fileSizeBytes: 2940758,
    publisher: 'Farrar, Straus and Giroux (BYR)',
    isbn: '9781250755841',
    language: 'en',
    tags: ['Romantasy', 'fantasía medieval', 'misterio', 'romance', 'magia', 'juvenil (Young Adult)'],
    status: 'reading',
    progress: 50,
    rating: null,
    dateStarted: '2026-10-01',
    dateFinished: null,
  },
]

// Backward-compatible alias
export const SAMPLE_BOOKS = DEFAULT_BOOK_CATALOG

/**
 * Idempotently provisions the two permanent default catalog books for a user.
 *
 * - Matches by canonical `defaultBookKey` (with legacy title fallback for pre-Phase-5 rows).
 * - Never duplicates an existing record.
 * - Respects voluntary deletion (`deletedAt !== null`) unless `forceRestore: true` (Reset application data).
 * - Never touches or deletes the permanent server-side EPUB originals in `/catalog/defaults/`.
 */
export async function seedUserSampleBooks(
  prisma: PrismaClient,
  usuario: string,
  options?: { forceRestore?: boolean }
) {
  const forceRestore = Boolean(options?.forceRestore)

  try {
    let collection = await prisma.collection.findFirst({
      where: { usuario, name: SAMPLE_COLLECTION.name, deletedAt: null },
    })

    if (!collection) {
      collection = await prisma.collection.create({
        data: {
          name: SAMPLE_COLLECTION.name,
          description: SAMPLE_COLLECTION.description,
          usuario,
        },
      })
    }

    for (const book of DEFAULT_BOOK_CATALOG) {
      const existingByKey = await prisma.book.findFirst({
        where: { usuario, defaultBookKey: book.defaultBookKey },
      })

      if (existingByKey) {
        if (existingByKey.deletedAt && !forceRestore) {
          // User voluntarily deleted this default book: do not re-add outside explicit Reset
          continue
        }
        if (existingByKey.deletedAt && forceRestore) {
          await prisma.book.update({
            where: { id: existingByKey.id },
            data: {
              title: book.title,
              author: book.author,
              description: book.description,
              pages: book.pages,
              format: book.format,
              coverImage: book.coverImage,
              fileUrl: book.fileUrl,
              fileSha256: book.fileSha256,
              fileSizeBytes: book.fileSizeBytes,
              publisher: book.publisher,
              isbn: book.isbn,
              language: book.language,
              tags: JSON.stringify(book.tags),
              status: book.status,
              progress: book.progress,
              rating: book.rating || 0,
              dateStarted: book.dateStarted,
              dateFinished: book.dateFinished,
              lastCfi: null,
              sagaId: collection.id,
              deletedAt: null,
              version: (existingByKey.version ?? 1) + 1,
            },
          })
        }
        continue
      }

      // Legacy fallback: adopt existing pre-Phase-5 book by title so we never duplicate it
      const legacyByTitle = await prisma.book.findFirst({
        where: { usuario, title: book.title },
      })

      if (legacyByTitle) {
        if (!legacyByTitle.defaultBookKey) {
          await prisma.book.update({
            where: { id: legacyByTitle.id },
            data: {
              defaultBookKey: book.defaultBookKey,
              fileSha256: legacyByTitle.fileSha256 || book.fileSha256,
              fileSizeBytes: legacyByTitle.fileSizeBytes || book.fileSizeBytes,
            },
          })
        }
        continue
      }

      await prisma.book.create({
        data: {
          defaultBookKey: book.defaultBookKey,
          title: book.title,
          author: book.author,
          description: book.description,
          pages: book.pages,
          format: book.format,
          coverImage: book.coverImage,
          fileUrl: book.fileUrl,
          fileSha256: book.fileSha256,
          fileSizeBytes: book.fileSizeBytes,
          publisher: book.publisher,
          isbn: book.isbn,
          language: book.language,
          tags: JSON.stringify(book.tags),
          status: book.status,
          progress: book.progress,
          rating: book.rating || 0,
          dateStarted: book.dateStarted,
          dateFinished: book.dateFinished,
          sagaId: collection.id,
          usuario,
        },
      })
    }
  } catch (err) {
    console.error(`Error seeding sample books for ${usuario}:`, err)
  }
}

/**
 * Initial sample data for guest mode (without DB persistence)
 */
export function getGuestInitialData(): AppData {
  const colId = 'guest-col-blood-moonlight'
  const now = new Date().toISOString()

  const guestCollection: Collection = {
    id: colId,
    usuario: 'guest',
    name: SAMPLE_COLLECTION.name,
    description: SAMPLE_COLLECTION.description,
    coverColor: SAMPLE_COLLECTION.coverColor,
    createdAt: '2026-09-01T00:00:00.000Z',
  }

  const guestBook1: Book = {
    id: 'guest-book-1',
    usuario: 'guest',
    title: SAMPLE_BOOKS[0].title,
    author: SAMPLE_BOOKS[0].author,
    description: SAMPLE_BOOKS[0].description,
    pages: SAMPLE_BOOKS[0].pages,
    format: SAMPLE_BOOKS[0].format,
    coverImage: SAMPLE_BOOKS[0].coverImage,
    filePath: SAMPLE_BOOKS[0].filePath,
    fileUrl: SAMPLE_BOOKS[0].fileUrl,
    publisher: SAMPLE_BOOKS[0].publisher,
    isbn: SAMPLE_BOOKS[0].isbn,
    language: SAMPLE_BOOKS[0].language,
    sagaId: colId,
    tags: [...SAMPLE_BOOKS[0].tags],
    status: SAMPLE_BOOKS[0].status,
    progress: SAMPLE_BOOKS[0].progress,
    rating: SAMPLE_BOOKS[0].rating,
    dateStarted: SAMPLE_BOOKS[0].dateStarted,
    dateFinished: SAMPLE_BOOKS[0].dateFinished,
    favorite: false,
    addedAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-09-20T00:00:00.000Z',
    lastOpenedAt: null,
  }

  const guestBook2: Book = {
    id: 'guest-book-2',
    usuario: 'guest',
    title: SAMPLE_BOOKS[1].title,
    author: SAMPLE_BOOKS[1].author,
    description: SAMPLE_BOOKS[1].description,
    pages: SAMPLE_BOOKS[1].pages,
    format: SAMPLE_BOOKS[1].format,
    coverImage: SAMPLE_BOOKS[1].coverImage,
    filePath: SAMPLE_BOOKS[1].filePath,
    fileUrl: SAMPLE_BOOKS[1].fileUrl,
    publisher: SAMPLE_BOOKS[1].publisher,
    isbn: SAMPLE_BOOKS[1].isbn,
    language: SAMPLE_BOOKS[1].language,
    sagaId: colId,
    tags: [...SAMPLE_BOOKS[1].tags],
    status: SAMPLE_BOOKS[1].status,
    progress: SAMPLE_BOOKS[1].progress,
    rating: null,
    dateStarted: SAMPLE_BOOKS[1].dateStarted,
    dateFinished: null,
    favorite: true,
    addedAt: '2026-10-01T00:00:00.000Z',
    updatedAt: now,
    lastOpenedAt: now,
  }

  return {
    collections: [guestCollection],
    books: [guestBook1, guestBook2],
    quotes: [],
    notes: [],
    sessions: [],
    loans: [],
  }
}
