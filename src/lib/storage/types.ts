export type FileCategory = 'books' | 'covers' | 'quotes'

export interface StoredFileResult {
  /** Logical storage key: <usuario>/<category>/<filename> */
  key: string
  /** Application URL used by the frontend (e.g. /api/files/<key>) */
  url: string
  contentType: string
  size: number
}

export interface RetrievedFile {
  buffer: Buffer
  contentType: string
}

export interface FileHeadResult {
  contentType: string
  size: number
  etag?: string | null
}

export interface PresignedGetResult {
  url: string
  expiresAt: string
  expiresInSeconds: number
}

export interface PresignedPutResult {
  url: string
  expiresAt: string
  expiresInSeconds: number
  requiredHeaders: Record<string, string>
}

export interface StorageProvider {
  readonly name: string
  put(key: string, buffer: Buffer, contentType: string): Promise<StoredFileResult>
  get(key: string): Promise<RetrievedFile | null>
  head(key: string): Promise<FileHeadResult | null>
  delete(key: string): Promise<void>
  getPresignedGetUrl?(key: string, ttlSeconds?: number): Promise<PresignedGetResult>
  getPresignedPutUrl?(
    key: string,
    contentType: string,
    contentLength: number,
    ttlSeconds?: number
  ): Promise<PresignedPutResult>
}

export class StorageNotConfiguredError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StorageNotConfiguredError'
  }
}

export const SAFE_CONTENT_TYPES: Record<string, string> = {
  epub: 'application/epub+zip',
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
}
