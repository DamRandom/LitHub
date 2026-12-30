const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'])
const MAX_QUOTE_IMAGE_BYTES = 5 * 1024 * 1024 // 5 MB

export interface QuoteImageUploadResult {
  ok: boolean
  imageUrl?: string
  error?: string
}

export function validateQuoteImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_MIMES.has(file.type.toLowerCase())) {
    return 'Please select a JPEG, PNG, WebP, or GIF image.'
  }
  if (file.size <= 0 || file.size > MAX_QUOTE_IMAGE_BYTES) {
    return 'Image must be smaller than 5 MB.'
  }
  return null
}

export async function uploadQuoteImage(
  file: File,
  isGuest: boolean
): Promise<QuoteImageUploadResult> {
  const validationError = validateQuoteImageFile(file)
  if (validationError) {
    return { ok: false, error: validationError }
  }

  // Guest preview mode does not persist files to server storage
  if (isGuest) {
    const objectUrl = URL.createObjectURL(file)
    return { ok: true, imageUrl: objectUrl }
  }

  try {
    const formData = new FormData()
    formData.append('file', file)

    const res = await fetch('/api/quotes/upload', {
      method: 'POST',
      body: formData,
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok || !body.success || !body.imageUrl) {
      return { ok: false, error: body.message || 'Could not upload image.' }
    }
    return { ok: true, imageUrl: body.imageUrl as string }
  } catch {
    return { ok: false, error: 'Network error while uploading image.' }
  }
}
