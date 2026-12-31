import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import {
  buildUserStorageKey,
  getStorageProvider,
  sanitizeFilename,
  StorageNotConfiguredError,
} from '@/lib/storage'
import {
  detectSafeCoverImage,
  MAX_COVER_FILE_BYTES,
} from '@/lib/validation'

/**
 * POST /api/covers/upload
 *
 * Accepts a local book cover image via multipart/form-data, validates binary
 * magic bytes (JPEG, PNG, WebP, GIF, HEIC/HEIF; strictly blocks SVG/HTML) and
 * file size, stores it under the authenticated user's private `covers` prefix,
 * and returns a persistent `/api/files/<usuario>/covers/...` URL.
 */
export async function POST(req: Request) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized.' }, { status: 401 })
    }

    const provider = getStorageProvider()
    const formData = await req.formData()
    const file = formData.get('file') as File | null

    if (!file || typeof file.arrayBuffer !== 'function') {
      return NextResponse.json(
        { success: false, message: 'No cover image provided.' },
        { status: 400 }
      )
    }

    if (file.size <= 0 || file.size > MAX_COVER_FILE_BYTES) {
      return NextResponse.json(
        {
          success: false,
          message: `Cover image must be between 1 byte and ${MAX_COVER_FILE_BYTES / (1024 * 1024)} MB.`,
        },
        { status: 413 }
      )
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    const detected = detectSafeCoverImage(buffer)
    if (!detected) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Unsupported or unsafe image format. Please select a JPEG, PNG, WebP, GIF, or HEIC image.',
        },
        { status: 400 }
      )
    }

    const safeFileName = sanitizeFilename(file.name || `cover.${detected.ext}`, detected.ext)
    const key = buildUserStorageKey(user.usuario, 'covers', safeFileName)
    const stored = await provider.put(key, buffer, detected.mime)

    return NextResponse.json(
      {
        success: true,
        coverImage: stored.url,
        contentType: stored.contentType,
      },
      { status: 201 }
    )
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) {
      return NextResponse.json({ success: false, message: error.message }, { status: 501 })
    }
    console.error('Error uploading cover image:', error)
    return NextResponse.json(
      { success: false, message: 'Error uploading cover image.' },
      { status: 500 }
    )
  }
}
