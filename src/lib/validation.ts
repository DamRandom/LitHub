export const MAX_BOOK_FILE_BYTES = 50 * 1024 * 1024 // 50 MB
export const MAX_COVER_FILE_BYTES = 10 * 1024 * 1024 // 10 MB (accommodates mobile photos)
export const MIN_PASSWORD_LENGTH = 12
export const MAX_PASSWORD_LENGTH = 128

export const VALID_BOOK_STATUSES = ['unread', 'reading', 'finished', 'paused', 'abandoned'] as const
export type ValidBookStatus = (typeof VALID_BOOK_STATUSES)[number]

export const VALID_BOOK_FORMATS = ['physical', 'pdf', 'epub'] as const
export type ValidBookFormat = (typeof VALID_BOOK_FORMATS)[number]

export const ALLOWED_COVER_MIMES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

export function asOptionalString(value: unknown, maxLength = 5000): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value !== 'string') return undefined
  return value.replace(/\0/g, '').trim().slice(0, maxLength)
}

export function parseBoundedInt(
  value: unknown,
  min: number,
  max: number
): { valid: true; value: number } | { valid: false } {
  if (typeof value === 'boolean' || value === null || value === undefined || value === '') {
    return { valid: false }
  }
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < min || num > max) {
    return { valid: false }
  }
  return { valid: true, value: num }
}

export function parseOptionalPositiveInt(
  value: unknown,
  max = 100000
): { valid: true; value: number | null } | { valid: false } {
  if (value === undefined || value === null || value === '') {
    return { valid: true, value: null }
  }
  const parsed = parseBoundedInt(value, 0, max)
  if (!parsed.valid) return { valid: false }
  return { valid: true, value: parsed.value }
}

export function isValidBookStatus(value: unknown): value is ValidBookStatus {
  return typeof value === 'string' && (VALID_BOOK_STATUSES as readonly string[]).includes(value)
}

export function isValidBookFormat(value: unknown): value is ValidBookFormat {
  return typeof value === 'string' && (VALID_BOOK_FORMATS as readonly string[]).includes(value)
}

export function isSafeUrl(value: unknown): boolean {
  if (value === null || value === undefined || value === '') return true
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (trimmed.length === 0) return true
  if (trimmed.length > 2_000_000) return false // Allow base64 data URLs up to ~2MB

  // Allow relative app paths (blocking protocol-relative //evil.com)
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return !trimmed.includes('\0')
  }

  // Allow safe raster image data URLs ONLY (explicitly rejects image/svg+xml, text/html, etc.)
  if (trimmed.startsWith('data:')) {
    return /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)
  }

  // Allow http(s) URLs only
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

export function safeParseTags(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .filter((t): t is string => typeof t === 'string')
      .map((t) => t.trim().slice(0, 64))
      .filter(Boolean)
      .slice(0, 50)
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw || '[]')
      if (Array.isArray(parsed)) {
        return parsed
          .filter((t): t is string => typeof t === 'string')
          .map((t) => t.trim().slice(0, 64))
          .filter(Boolean)
          .slice(0, 50)
      }
    } catch {
      return []
    }
  }
  return []
}

export function isValidIsoDateString(value: unknown): boolean {
  if (typeof value !== 'string') return false
  if (!/^\d{4}-\d{2}-\d{2}/.test(value)) return false
  const d = new Date(value)
  return !Number.isNaN(d.getTime())
}

/**
 * Validates a strict YYYY-MM-DD local calendar date string (rejects invalid
 * calendar dates like 2026-02-30 or malformed strings).
 */
export function isValidCalendarDateKey(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false
  }
  const check = new Date(Date.UTC(year, month - 1, day))
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  )
}

/**
 * Returns true if a YYYY-MM-DD calendar date key is strictly in the future
 * relative to the local date of `referenceNow`.
 */
export function isFutureCalendarDate(dateKey: string, referenceNow: Date = new Date()): boolean {
  const y = referenceNow.getFullYear()
  const m = String(referenceNow.getMonth() + 1).padStart(2, '0')
  const d = String(referenceNow.getDate()).padStart(2, '0')
  const todayKey = `${y}-${m}-${d}`
  return dateKey > todayKey
}

/**
 * Validates binary magic bytes for EPUB (ZIP) and PDF files.
 */
export function validateBookMagicBytes(buffer: Buffer, ext: 'epub' | 'pdf'): boolean {
  if (!buffer || buffer.length < 5) return false

  if (ext === 'pdf') {
    // %PDF-
    return (
      buffer[0] === 0x25 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x44 &&
      buffer[3] === 0x46 &&
      buffer[4] === 0x2d
    )
  }

  if (ext === 'epub') {
    // ZIP archive signature: PK\x03\x04 (standard), PK\x05\x06 (empty), PK\x07\x08 (spanned)
    return (
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      ((buffer[2] === 0x03 && buffer[3] === 0x04) ||
        (buffer[2] === 0x05 && buffer[3] === 0x06) ||
        (buffer[2] === 0x07 && buffer[3] === 0x08))
    )
  }

  return false
}

/**
 * Detects and validates safe raster image formats from magic bytes.
 * Explicitly excludes SVG and any active/HTML content to prevent Stored XSS.
 */
export function detectSafeCoverImage(
  buffer: Buffer
): { mime: string; ext: 'jpg' | 'png' | 'webp' | 'gif' | 'heic' | 'heif' } | null {
  if (!buffer || buffer.length < 12) return null

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' }
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' }
  }

  // GIF87a or GIF89a
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38 &&
    (buffer[4] === 0x37 || buffer[4] === 0x39) &&
    buffer[5] === 0x61
  ) {
    return { mime: 'image/gif', ext: 'gif' }
  }

  // WEBP: RIFF....WEBP
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return { mime: 'image/webp', ext: 'webp' }
  }

  // HEIC / HEIF ISO Base Media File Format: ....ftyp<brand>
  if (
    buffer[4] === 0x66 && // f
    buffer[5] === 0x74 && // t
    buffer[6] === 0x79 && // y
    buffer[7] === 0x70 // p
  ) {
    const brand = buffer.subarray(8, 12).toString('ascii')
    if (brand === 'heic' || brand === 'heix' || brand === 'hevc' || brand === 'hevx') {
      return { mime: 'image/heic', ext: 'heic' }
    }
    if (brand === 'mif1' || brand === 'msf1' || brand === 'heif') {
      return { mime: 'image/heif', ext: 'heif' }
    }
  }

  return null
}

export function validatePasswordForNewOrChange(password: unknown): {
  valid: boolean
  message?: string
} {
  if (typeof password !== 'string') {
    return { valid: false, message: 'Password must be a string.' }
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      valid: false,
      message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
    }
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return {
      valid: false,
      message: `Password must not exceed ${MAX_PASSWORD_LENGTH} characters.`,
    }
  }
  return { valid: true }
}
