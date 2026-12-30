import { NextResponse } from 'next/server'
import { DEFAULT_BOOK_CATALOG, SAMPLE_COLLECTION } from '@/lib/sample-books'

/**
 * GET /api/catalog/defaults
 *
 * Returns the immutable manifest of LitHub's two permanent default EPUB books,
 * including canonical `defaultBookKey`, SHA-256 integrity hash, and byte size.
 * Accessible to both guest and authenticated clients for offline caching & verification.
 */
export async function GET() {
  return NextResponse.json(
    {
      success: true,
      collection: SAMPLE_COLLECTION,
      books: DEFAULT_BOOK_CATALOG.map((b) => ({
        defaultBookKey: b.defaultBookKey,
        title: b.title,
        author: b.author,
        description: b.description,
        pages: b.pages,
        format: b.format,
        coverImage: b.coverImage,
        fileUrl: b.fileUrl,
        fileSha256: b.fileSha256,
        fileSizeBytes: b.fileSizeBytes,
        publisher: b.publisher,
        isbn: b.isbn,
        language: b.language,
        tags: b.tags,
      })),
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'public, max-age=3600',
      },
    }
  )
}
