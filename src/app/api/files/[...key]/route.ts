import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import {
  getStorageProvider,
  parseAndValidateStorageKey,
  StorageNotConfiguredError,
} from '@/lib/storage'

/**
 * GET /api/files/[...key]
 *
 * Authenticated, ownership-enforced file serving endpoint for private user
 * books (EPUB/PDF) and covers. Never exposes another user's files.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ key: string[] }> }
) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized.' }, { status: 401 })
    }

    const { key: segments } = await params
    const parsed = parseAndValidateStorageKey(segments)
    if (!parsed) {
      return NextResponse.json({ success: false, message: 'Invalid file key.' }, { status: 400 })
    }

    // Strict ownership enforcement: a user may only read files under their own namespace
    if (parsed.usuario !== user.usuario) {
      return NextResponse.json({ success: false, message: 'Forbidden.' }, { status: 403 })
    }

    const provider = getStorageProvider()
    const file = await provider.get(parsed.key)

    if (!file) {
      return NextResponse.json({ success: false, message: 'File not found.' }, { status: 404 })
    }

    // Strong immutable ETag derived from unique content-versioned storage key + byte length.
    // Evaluated AFTER verifying the file still exists so deleted files always return 404, never 304.
    const etag = `"${Buffer.from(`${parsed.key}:${file.buffer.length}`).toString('base64url')}"`
    const ifNoneMatch = req.headers.get('if-none-match')
    if (ifNoneMatch && ifNoneMatch.trim() === etag) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          ETag: etag,
          'Cache-Control': 'private, max-age=31536000, immutable',
        },
      })
    }

    return new NextResponse(new Uint8Array(file.buffer), {
      status: 200,
      headers: {
        'Content-Type': file.contentType,
        'Content-Length': String(file.buffer.length),
        ETag: etag,
        'Cache-Control': 'private, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'",
      },
    })
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) {
      return NextResponse.json({ success: false, message: error.message }, { status: 501 })
    }
    console.error('Error serving private file:', error)
    return NextResponse.json({ success: false, message: 'Internal server error.' }, { status: 500 })
  }
}
