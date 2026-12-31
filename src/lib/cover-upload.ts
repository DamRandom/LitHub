const MAX_CLIENT_COVER_BYTES = 10 * 1024 * 1024 // 10 MB before optimization
const OPTIMIZE_THRESHOLD_BYTES = 900 * 1024 // Compress mobile photos > 900 KB for fast Vercel uploads
const MAX_COVER_DIMENSION = 1400

const BLOCKED_MIMES = new Set(['image/svg+xml', 'text/html', 'application/xhtml+xml'])

export interface CoverUploadResult {
  ok: boolean
  coverImage?: string
  error?: string
}

/**
 * Validates basic client-side constraints on a selected cover File before preview/upload.
 * Does not trust file extension alone — backend still performs strict magic-byte validation.
 */
export function validateSelectedCoverFile(file: File): { valid: true } | { valid: false; error: string } {
  if (!file || file.size <= 0) {
    return { valid: false, error: 'The selected image file is empty.' }
  }
  if (file.size > MAX_CLIENT_COVER_BYTES) {
    return { valid: false, error: 'Cover image is too large. Maximum size is 10 MB.' }
  }
  const lowerMime = (file.type || '').toLowerCase()
  const lowerName = (file.name || '').toLowerCase()
  if (BLOCKED_MIMES.has(lowerMime) || lowerName.endsWith('.svg') || lowerName.endsWith('.html')) {
    return {
      valid: false,
      error: 'SVG and HTML files are not allowed. Please choose a JPEG, PNG, or WebP image.',
    }
  }
  return { valid: true }
}

/**
 * Optimizes large mobile photos (or converts decodable HEIC/PNG photos) into a
 * crisp, reasonably sized JPEG Blob via Canvas so uploads stay well under Vercel's
 * 4.5 MB serverless body limit and load quickly across devices.
 * Falls back to the original File if Canvas decoding is unavailable.
 */
async function optimizeCoverForUpload(file: File, forceDataUrl = false): Promise<{ file: File; dataUrl?: string }> {
  const isGif = (file.type || '').toLowerCase() === 'image/gif'
  const shouldAttemptCanvas =
    typeof window !== 'undefined' &&
    typeof document !== 'undefined' &&
    !isGif &&
    (forceDataUrl ||
      file.size > OPTIMIZE_THRESHOLD_BYTES ||
      (file.type || '').toLowerCase().includes('heic') ||
      (file.type || '').toLowerCase().includes('heif'))

  if (!shouldAttemptCanvas) {
    return { file }
  }

  try {
    const objectUrl = URL.createObjectURL(file)
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new window.Image()
        el.onload = () => resolve(el)
        el.onerror = () => reject(new Error('Could not decode image'))
        el.src = objectUrl
      })

      const scale = Math.min(1, MAX_COVER_DIMENSION / Math.max(img.width || 1, img.height || 1))
      const targetW = Math.max(1, Math.round(img.width * scale))
      const targetH = Math.max(1, Math.round(img.height * scale))

      const canvas = document.createElement('canvas')
      canvas.width = targetW
      canvas.height = targetH
      const ctx = canvas.getContext('2d')
      if (!ctx) return { file }

      ctx.drawImage(img, 0, 0, targetW, targetH)

      if (forceDataUrl) {
        const dataUrl = canvas.toDataURL('image/jpeg', 0.84)
        return { file, dataUrl }
      }

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.85)
      )
      if (!blob || blob.size <= 0) return { file }

      const baseName = (file.name || 'cover').replace(/\.[^.]+$/, '')
      const optimizedFile = new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' })
      return { file: optimizedFile }
    } finally {
      URL.revokeObjectURL(objectUrl)
    }
  } catch {
    return { file }
  }
}

/**
 * Uploads a local cover File using `multipart/form-data` to `POST /api/covers/upload`
 * for authenticated users, or creates a compact local data URL for guest mode.
 * Never returns temporary `blob:` URLs for persistence.
 */
export async function uploadBookCoverFile(
  file: File,
  isGuest: boolean
): Promise<CoverUploadResult> {
  const check = validateSelectedCoverFile(file)
  if (!check.valid) {
    return { ok: false, error: check.error }
  }

  if (isGuest) {
    const optimized = await optimizeCoverForUpload(file, true)
    if (optimized.dataUrl) {
      return { ok: true, coverImage: optimized.dataUrl }
    }
    return new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : ''
        if (!result || result.startsWith('blob:')) {
          resolve({ ok: false, error: 'Could not read the selected cover image.' })
          return
        }
        resolve({ ok: true, coverImage: result })
      }
      reader.onerror = () => resolve({ ok: false, error: 'Could not read the selected cover image.' })
      reader.readAsDataURL(file)
    })
  }

  try {
    const { file: preparedFile } = await optimizeCoverForUpload(file, false)
    const formData = new FormData()
    formData.append('file', preparedFile)

    const res = await fetch('/api/covers/upload', {
      method: 'POST',
      body: formData,
    })

    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.success || typeof data.coverImage !== 'string') {
      return {
        ok: false,
        error: data.message || 'Could not upload the cover image. Please try another file.',
      }
    }

    return { ok: true, coverImage: data.coverImage }
  } catch {
    return {
      ok: false,
      error: 'Connection error while uploading the cover image. Please try again.',
    }
  }
}
