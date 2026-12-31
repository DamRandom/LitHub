import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import {
  buildUserStorageKey,
  getContentTypeForExtension,
  getStorageProvider,
  sanitizeFilename,
  StorageNotConfiguredError,
  type FileCategory,
} from '@/lib/storage'
import { MAX_BOOK_FILE_BYTES, MAX_COVER_FILE_BYTES } from '@/lib/validation'

const ALLOWED_BOOK_EXTS = new Set(['epub', 'pdf'])
const ALLOWED_IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif'])

/**
 * POST /api/upload/presign
 *
 * Generates a short-lived (120s) SigV4 presigned PUT URL for direct browser -> Cloudflare R2
 * uploads (bypassing Vercel's ~4.5 MB serverless body limit) while keeping the bucket 100% private
 * and strictly enforcing session auth, ownership, file category, extension allowlist, and size limits.
 *
 * Falls back cleanly to `{ mode: 'direct' }` when using `LocalPrivateStorageProvider` in development.
 */
export async function POST(req: Request) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized.' },
        { status: 401, headers: { 'Cache-Control': 'no-store, private' } }
      )
    }

    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, message: 'Invalid request body.' }, { status: 400 })
    }

    const { category, filename, sizeBytes, bookId } = body as Record<string, unknown>

    if (category !== 'books' && category !== 'covers' && category !== 'quotes') {
      return NextResponse.json(
        { success: false, message: 'Invalid upload category.' },
        { status: 400 }
      )
    }

    if (typeof filename !== 'string' || !filename.trim()) {
      return NextResponse.json(
        { success: false, message: 'Filename is required.' },
        { status: 400 }
      )
    }

    const ext = filename.trim().split('.').pop()?.toLowerCase() || ''
    const allowedSet = category === 'books' ? ALLOWED_BOOK_EXTS : ALLOWED_IMAGE_EXTS
    if (!allowedSet.has(ext)) {
      return NextResponse.json(
        {
          success: false,
          message:
            category === 'books'
              ? 'Only PDF and EPUB files are supported.'
              : 'Unsupported image format. Use JPEG, PNG, WebP, GIF, or HEIC.',
        },
        { status: 400 }
      )
    }

    const maxBytes = category === 'books' ? MAX_BOOK_FILE_BYTES : MAX_COVER_FILE_BYTES
    const parsedSize = typeof sizeBytes === 'number' ? Math.floor(sizeBytes) : NaN
    if (!Number.isFinite(parsedSize) || parsedSize <= 0 || parsedSize > maxBytes) {
      return NextResponse.json(
        {
          success: false,
          message: `File size must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB.`,
        },
        { status: 413 }
      )
    }

    if (typeof bookId === 'string' && bookId.trim()) {
      const ownedBook = await prisma.book.findFirst({
        where: { id: bookId.trim(), usuario: user.usuario, deletedAt: null },
        select: { id: true },
      })
      if (!ownedBook) {
        return NextResponse.json(
          { success: false, message: 'Book not found or access denied.' },
          { status: 404 }
        )
      }
    }

    // Server strictly controls the storage key namespace: <usuario>/<category>/<unique>-<slug>.<ext>
    const safeFileName = sanitizeFilename(filename.trim(), ext)
    const key = buildUserStorageKey(user.usuario, category as FileCategory, safeFileName)
    const contentType = getContentTypeForExtension(ext)
    const fileUrl = `/api/files/${key}`

    const provider = getStorageProvider()

    if (typeof provider.getPresignedPutUrl === 'function') {
      const presigned = await provider.getPresignedPutUrl(key, contentType, parsedSize, 120)
      return NextResponse.json(
        {
          success: true,
          mode: 'presigned',
          uploadUrl: presigned.url,
          requiredHeaders: presigned.requiredHeaders,
          expiresAt: presigned.expiresAt,
          expiresInSeconds: presigned.expiresInSeconds,
          key,
          fileUrl,
          contentType,
          format: ext,
        },
        { headers: { 'Cache-Control': 'no-store, private' } }
      )
    }

    const directEndpoint =
      category === 'covers'
        ? '/api/covers/upload'
        : category === 'quotes'
        ? '/api/quotes/upload'
        : '/api/upload'

    return NextResponse.json(
      {
        success: true,
        mode: 'direct',
        uploadUrl: directEndpoint,
        key,
        fileUrl,
        contentType,
        format: ext,
      },
      { headers: { 'Cache-Control': 'no-store, private' } }
    )
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) {
      return NextResponse.json({ success: false, message: error.message }, { status: 501 })
    }
    console.error('Error generating presigned upload URL:', error)
    return NextResponse.json(
      { success: false, message: 'Could not initialize upload.' },
      { status: 500 }
    )
  }
}
