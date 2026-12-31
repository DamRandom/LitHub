import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import {
  getStorageProvider,
  parseAndValidateStorageKey,
  StorageNotConfiguredError,
} from '@/lib/storage'

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, private' }
// Private EPUB/PDF binaries are already managed per-user in IndexedDB (cleared on logout/reset):
// never store them in the browser's persistent HTTP cache.
const PRIVATE_BOOK_CC = 'private, no-store'
// Private covers/quote images may reuse bytes locally ONLY after mandatory server revalidation
// (ETag / 304) so logout, revocation, or deletion takes effect immediately (0s stale window).
const PRIVATE_IMAGE_CC = 'private, no-cache, must-revalidate'

function matchesIfNoneMatch(headerValue: string | null, etag: string): boolean {
  if (!headerValue) return false
  const trimmed = headerValue.trim()
  if (trimmed === '*') return true
  const normalizedTarget = etag.replace(/^W\//i, '')
  return trimmed
    .split(',')
    .map((part) => part.trim().replace(/^W\//i, ''))
    .some((candidate) => candidate === normalizedTarget)
}

function parseSingleByteRange(
  rangeHeader: string,
  totalLength: number
): { start: number; end: number } | 'invalid' | null {
  if (!rangeHeader.toLowerCase().startsWith('bytes=')) return null
  const spec = rangeHeader.slice(6).trim()
  if (!spec || spec.includes(',')) return null // Only single-range requests supported
  const [startStr, endStr] = spec.split('-')
  if (startStr === undefined || endStr === undefined) return 'invalid'

  if (startStr === '' && endStr !== '') {
    const suffixLen = Number(endStr)
    if (!Number.isInteger(suffixLen) || suffixLen <= 0) return 'invalid'
    const start = Math.max(0, totalLength - suffixLen)
    return { start, end: totalLength - 1 }
  }

  const start = Number(startStr)
  const end = endStr === '' ? totalLength - 1 : Number(endStr)
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    start >= totalLength
  ) {
    return 'invalid'
  }
  return { start, end: Math.min(end, totalLength - 1) }
}

async function resolveAuthorizedKey(
  segments: string[]
): Promise<
  | { ok: false; error: NextResponse }
  | {
      ok: true
      key: string
      category: 'books' | 'covers' | 'quotes'
      provider: ReturnType<typeof getStorageProvider>
    }
> {
  const user = await getSessionUser()
  if (!user) {
    return {
      ok: false,
      error: NextResponse.json(
        { success: false, message: 'Unauthorized.' },
        { status: 401, headers: NO_STORE_HEADERS }
      ),
    }
  }

  const parsed = parseAndValidateStorageKey(segments)
  if (!parsed) {
    return {
      ok: false,
      error: NextResponse.json(
        { success: false, message: 'Invalid file key.' },
        { status: 400, headers: NO_STORE_HEADERS }
      ),
    }
  }

  // Strict ownership enforcement: a user may only read files under their own namespace
  if (parsed.usuario !== user.usuario) {
    return {
      ok: false,
      error: NextResponse.json(
        { success: false, message: 'Forbidden.' },
        { status: 403, headers: NO_STORE_HEADERS }
      ),
    }
  }

  const provider = getStorageProvider()
  return { ok: true, key: parsed.key, category: parsed.category, provider }
}

async function resolveAuthorizedFile(
  segments: string[]
): Promise<
  | { ok: false; error: NextResponse }
  | {
      ok: true
      key: string
      category: 'books' | 'covers' | 'quotes'
      file: { buffer: Buffer; contentType: string }
      etag: string
    }
> {
  const auth = await resolveAuthorizedKey(segments)
  if (!auth.ok) return auth

  const file = await auth.provider.get(auth.key)
  if (!file) {
    return {
      ok: false,
      error: NextResponse.json(
        { success: false, message: 'File not found.' },
        { status: 404, headers: NO_STORE_HEADERS }
      ),
    }
  }

  // Strong immutable ETag derived from unique content-versioned storage key + byte length.
  // Evaluated AFTER verifying the file still exists so deleted files always return 404, never 304.
  const etag = `"${Buffer.from(`${auth.key}:${file.buffer.length}`).toString('base64url')}"`
  return { ok: true, key: auth.key, category: auth.category, file, etag }
}

/**
 * GET /api/files/[...key]
 *
 * Authenticated, ownership-enforced file serving endpoint for private user
 * books (EPUB/PDF) and covers. Never exposes another user's files.
 * Supports strong ETag / 304 Not Modified, Vary: Cookie, and HTTP byte Range (206).
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ key: string[] }> }
): Promise<NextResponse> {
  try {
    const { key: segments } = await params
    const auth = await resolveAuthorizedKey(segments)
    if (!auth.ok) return auth.error

    // Direct presigned download from Cloudflare R2 / S3 for private book binaries (EPUB/PDF):
    // avoids routing multi-MB book transfers through Vercel Serverless Functions while
    // keeping session + ownership enforcement strictly on the backend and bucket 100% private.
    if (auth.category === 'books' && typeof auth.provider.getPresignedGetUrl === 'function') {
      const head = await auth.provider.head(auth.key)
      if (!head) {
        return NextResponse.json(
          { success: false, message: 'File not found.' },
          { status: 404, headers: NO_STORE_HEADERS }
        )
      }
      const presigned = await auth.provider.getPresignedGetUrl(auth.key, 60)
      return new NextResponse(null, {
        status: 302,
        headers: {
          Location: presigned.url,
          'Cache-Control': PRIVATE_BOOK_CC,
          Vary: 'Cookie',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    }

    const resolved = await resolveAuthorizedFile(segments)
    if (!resolved.ok) return resolved.error

    const { category, file, etag } = resolved
    const cacheControl = category === 'books' ? PRIVATE_BOOK_CC : PRIVATE_IMAGE_CC

    if (category !== 'books' && matchesIfNoneMatch(req.headers.get('if-none-match'), etag)) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          ETag: etag,
          'Cache-Control': cacheControl,
          Vary: 'Cookie',
        },
      })
    }

    const rangeHeader = req.headers.get('range')
    if (rangeHeader && file.buffer.length > 0) {
      const range = parseSingleByteRange(rangeHeader, file.buffer.length)
      if (range === 'invalid') {
        return new NextResponse(null, {
          status: 416,
          headers: {
            'Content-Range': `bytes */${file.buffer.length}`,
            'Cache-Control': 'no-store, private',
          },
        })
      }
      if (range) {
        const chunk = file.buffer.subarray(range.start, range.end + 1)
        return new NextResponse(new Uint8Array(chunk), {
          status: 206,
          headers: {
            'Content-Type': file.contentType,
            'Content-Length': String(chunk.length),
            'Content-Range': `bytes ${range.start}-${range.end}/${file.buffer.length}`,
            'Accept-Ranges': 'bytes',
            ETag: etag,
            'Cache-Control': cacheControl,
            Vary: 'Cookie',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "default-src 'none'",
          },
        })
      }
    }

    return new NextResponse(new Uint8Array(file.buffer), {
      status: 200,
      headers: {
        'Content-Type': file.contentType,
        'Content-Length': String(file.buffer.length),
        'Accept-Ranges': 'bytes',
        ETag: etag,
        'Cache-Control': cacheControl,
        Vary: 'Cookie',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'",
      },
    })
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) {
      return NextResponse.json(
        { success: false, message: error.message },
        { status: 501, headers: NO_STORE_HEADERS }
      )
    }
    console.error('Error serving private file:', error)
    return NextResponse.json(
      { success: false, message: 'Internal server error.' },
      { status: 500, headers: NO_STORE_HEADERS }
    )
  }
}

/**
 * HEAD /api/files/[...key]
 *
 * Returns metadata (Content-Type, Content-Length, ETag, Cache-Control) with zero body transfer.
 */
export async function HEAD(
  req: Request,
  { params }: { params: Promise<{ key: string[] }> }
): Promise<NextResponse> {
  try {
    const { key: segments } = await params
    const auth = await resolveAuthorizedKey(segments)
    if (!auth.ok) return auth.error

    // Use zero-body `provider.head()` so HEAD never downloads full objects from R2/S3
    const head = await auth.provider.head(auth.key)
    if (!head) {
      return new NextResponse(null, { status: 404, headers: NO_STORE_HEADERS })
    }

    const etag = `"${Buffer.from(`${auth.key}:${head.size}`).toString('base64url')}"`
    const cacheControl = auth.category === 'books' ? PRIVATE_BOOK_CC : PRIVATE_IMAGE_CC

    if (auth.category !== 'books' && matchesIfNoneMatch(req.headers.get('if-none-match'), etag)) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          ETag: etag,
          'Cache-Control': cacheControl,
          Vary: 'Cookie',
        },
      })
    }

    return new NextResponse(null, {
      status: 200,
      headers: {
        'Content-Type': head.contentType,
        'Content-Length': String(head.size),
        'Accept-Ranges': 'bytes',
        ETag: etag,
        'Cache-Control': cacheControl,
        Vary: 'Cookie',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'",
      },
    })
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) {
      return new NextResponse(null, { status: 501, headers: NO_STORE_HEADERS })
    }
    return new NextResponse(null, { status: 500, headers: NO_STORE_HEADERS })
  }
}
