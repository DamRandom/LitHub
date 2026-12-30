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

export async function POST(req: Request) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized.' }, { status: 401 })
    }

    const provider = getStorageProvider()
    const formData = await req.formData()
    const file = formData.get('file') as File | null

    if (!file) {
      return NextResponse.json({ success: false, message: 'No image provided.' }, { status: 400 })
    }

    if (file.size <= 0 || file.size > MAX_COVER_FILE_BYTES) {
      return NextResponse.json(
        {
          success: false,
          message: `Image size must be between 1 byte and ${MAX_COVER_FILE_BYTES / (1024 * 1024)} MB.`,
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
          message: 'Unsupported or unsafe image format. Only JPEG, PNG, WebP, and GIF images are allowed.',
        },
        { status: 400 }
      )
    }

    const safeFileName = sanitizeFilename(file.name || `quote.${detected.ext}`, detected.ext)
    const key = buildUserStorageKey(user.usuario, 'quotes', safeFileName)
    const stored = await provider.put(key, buffer, detected.mime)

    return NextResponse.json(
      {
        success: true,
        imageUrl: stored.url,
        contentType: stored.contentType,
      },
      { status: 201 }
    )
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) {
      return NextResponse.json({ success: false, message: error.message }, { status: 501 })
    }
    console.error('Error uploading quote image:', error)
    return NextResponse.json(
      { success: false, message: 'Error uploading quote image.' },
      { status: 500 }
    )
  }
}
