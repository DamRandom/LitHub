import crypto from 'crypto'
import { LocalPrivateStorageProvider } from './local-provider'
import { S3PrivateStorageProvider } from './s3-provider'
import { SAFE_CONTENT_TYPES, StorageNotConfiguredError } from './types'
import type { FileCategory, StorageProvider } from './types'

export * from './types'

const SAFE_SEGMENT_RE = /^[a-zA-Z0-9._-]+$/

export function sanitizeFilename(rawName: string, forcedExt: string): string {
  const base =
    rawName
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .replace(/_+/g, '_')
      .slice(0, 80) || 'file'
  const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`
  return `${unique}-${base}.${forcedExt}`
}

export function buildUserStorageKey(
  usuario: string,
  category: FileCategory,
  filename: string
): string {
  if (!SAFE_SEGMENT_RE.test(usuario) || usuario.includes('..')) {
    throw new Error('Invalid username for storage key.')
  }
  if (category !== 'books' && category !== 'covers' && category !== 'quotes') {
    throw new Error('Invalid file category.')
  }
  if (!SAFE_SEGMENT_RE.test(filename) || filename.includes('..')) {
    throw new Error('Invalid filename for storage key.')
  }
  return `${usuario}/${category}/${filename}`
}

export function parseAndValidateStorageKey(
  segments: string[]
): { usuario: string; category: FileCategory; filename: string; key: string } | null {
  if (segments.length !== 3) return null
  const [usuario, category, filename] = segments
  if (category !== 'books' && category !== 'covers' && category !== 'quotes') return null
  if (
    !SAFE_SEGMENT_RE.test(usuario) ||
    !SAFE_SEGMENT_RE.test(filename) ||
    usuario.includes('..') ||
    filename.includes('..')
  ) {
    return null
  }
  return {
    usuario,
    category,
    filename,
    key: `${usuario}/${category}/${filename}`,
  }
}

export function extractPrivateKeyFromUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null
  if (!url.startsWith('/api/files/')) return null
  const key = url.slice('/api/files/'.length)
  const parsed = parseAndValidateStorageKey(key.split('/'))
  return parsed ? parsed.key : null
}

/**
 * Validates that if a URL references `/api/files/...`, it strictly belongs to `usuario`.
 */
export function isOwnedPrivateOrPublicUrl(
  url: unknown,
  usuario: string
): boolean {
  if (typeof url !== 'string' || !url.trim()) return true
  const trimmed = url.trim()
  if (!trimmed.startsWith('/api/files/')) return true
  const key = extractPrivateKeyFromUrl(trimmed)
  return !!key && key.startsWith(`${usuario}/`)
}

export function getStorageProvider(): StorageProvider {
  const configured = (process.env.STORAGE_PROVIDER || '').trim().toLowerCase()

  if (
    configured === 's3' ||
    configured === 'r2' ||
    (!configured && process.env.S3_ENDPOINT && process.env.S3_BUCKET)
  ) {
    return new S3PrivateStorageProvider()
  }

  if (configured === 'local') {
    return new LocalPrivateStorageProvider()
  }

  if (process.env.NODE_ENV === 'production') {
    throw new StorageNotConfiguredError(
      'Private cloud file storage is not configured for production. Configure a private Cloudflare R2 or AWS S3 bucket using STORAGE_PROVIDER=r2 (or s3), S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.'
    )
  }

  return new LocalPrivateStorageProvider()
}

export async function deleteOwnedPrivateFile(
  fileUrl: string | null | undefined,
  usuario: string
): Promise<void> {
  const key = extractPrivateKeyFromUrl(fileUrl)
  if (!key) return
  if (!key.startsWith(`${usuario}/`)) return

  try {
    const provider = getStorageProvider()
    await provider.delete(key)
  } catch (err) {
    console.warn('Could not delete stored file:', key, err)
  }
}

export function getContentTypeForExtension(ext: string): string {
  return SAFE_CONTENT_TYPES[ext.toLowerCase()] || 'application/octet-stream'
}
