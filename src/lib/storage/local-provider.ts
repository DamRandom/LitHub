import { mkdir, readFile, stat, unlink, writeFile } from 'fs/promises'
import path from 'path'
import { SAFE_CONTENT_TYPES } from './types'
import type { FileHeadResult, RetrievedFile, StorageProvider, StoredFileResult } from './types'

/**
 * Local private storage provider for development and self-hosted environments.
 * Files are stored OUTSIDE `public/` in `.lithub-storage/` so Next.js never serves
 * them publicly without authentication and ownership verification.
 */
export class LocalPrivateStorageProvider implements StorageProvider {
  readonly name = 'local-private'
  private readonly baseDir: string

  constructor(baseDir?: string) {
    this.baseDir = baseDir || path.join(process.cwd(), '.lithub-storage')
  }

  private resolveSafePath(key: string): string {
    const normalized = path.normalize(key).replace(/^(\.\.(\/|\\|$))+/, '')
    const resolved = path.resolve(this.baseDir, normalized)
    const baseResolved = path.resolve(this.baseDir)
    if (!resolved.startsWith(baseResolved + path.sep)) {
      throw new Error('Invalid storage key path traversal detected.')
    }
    return resolved
  }

  async put(key: string, buffer: Buffer, contentType: string): Promise<StoredFileResult> {
    const filePath = this.resolveSafePath(key)
    await mkdir(path.dirname(filePath), { recursive: true })
    await writeFile(filePath, buffer)

    return {
      key,
      url: `/api/files/${key}`,
      contentType,
      size: buffer.length,
    }
  }

  async get(key: string): Promise<RetrievedFile | null> {
    try {
      const filePath = this.resolveSafePath(key)
      const buffer = await readFile(filePath)
      const ext = path.extname(filePath).slice(1).toLowerCase()
      const contentType = SAFE_CONTENT_TYPES[ext] || 'application/octet-stream'
      return { buffer, contentType }
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return null
      }
      throw err
    }
  }

  async head(key: string): Promise<FileHeadResult | null> {
    try {
      const filePath = this.resolveSafePath(key)
      const info = await stat(filePath)
      const ext = path.extname(filePath).slice(1).toLowerCase()
      const contentType = SAFE_CONTENT_TYPES[ext] || 'application/octet-stream'
      return { contentType, size: info.size }
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return null
      }
      throw err
    }
  }

  async delete(key: string): Promise<void> {
    try {
      const filePath = this.resolveSafePath(key)
      await unlink(filePath)
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        throw err
      }
    }
  }
}
