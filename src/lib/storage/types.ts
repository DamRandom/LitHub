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

export interface StorageProvider {
  readonly name: string
  put(key: string, buffer: Buffer, contentType: string): Promise<StoredFileResult>
  get(key: string): Promise<RetrievedFile | null>
  delete(key: string): Promise<void>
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
