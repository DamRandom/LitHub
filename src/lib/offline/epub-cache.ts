'use client'

import {
  idbRequest,
  openOfflineDb,
  STORE_SHARED_CATALOG,
  STORE_USER_COVERS,
  STORE_USER_EPUBS,
  type SharedCatalogAssetRecord,
  type UserEpubCacheRecord,
} from './db'
import { DEFAULT_BOOK_CATALOG } from '../sample-books'

/**
 * Policy: 2 permanent default EPUBs in `shared_catalog_assets` + max 2 personal EPUBs
 * per user in `user_epub_cache` managed with strict LRU eviction.
 */
export const MAX_PERSONAL_EPUB_SLOTS = 2
const SAFETY_HEADROOM_BYTES = 20 * 1024 * 1024 // 20 MB minimum free quota headroom

export type EpubCacheEventType =
  | 'cache_hit'
  | 'cache_miss'
  | 'download_started'
  | 'download_completed'
  | 'integrity_failed'
  | 'parse_failed'

export interface EpubCacheTelemetryEvent {
  type: EpubCacheEventType
  scope: 'default' | 'personal'
  timestamp: number
  bytes?: number
}

const recentTelemetry: EpubCacheTelemetryEvent[] = []
export function emitEpubCacheEvent(
  type: EpubCacheEventType,
  scope: 'default' | 'personal',
  bytes?: number
) {
  const evt: EpubCacheTelemetryEvent = { type, scope, timestamp: Date.now(), bytes }
  recentTelemetry.push(evt)
  if (recentTelemetry.length > 50) recentTelemetry.shift()
  if (typeof console !== 'undefined' && typeof console.info === 'function') {
    console.info(`[epub-cache] ${type} (${scope}${bytes ? `, ${bytes}B` : ''})`)
  }
}

export function getRecentEpubCacheEvents(): EpubCacheTelemetryEvent[] {
  return [...recentTelemetry]
}

const inFlightDownloads = new Map<string, Promise<ArrayBuffer>>()
let persistenceRequested = false
let defaultPrecachePromise: Promise<void> | null = null

/**
 * Pure LRU selector: given current cached personal EPUB records and an optional
 * active/protected bookId, returns the keys that must be evicted so total count
 * stays within `maxSlots` (defaults to 2).
 */
export function selectLruEvictionKeys(
  records: Array<{ key: string; bookId: string; lastAccessedAt: number }>,
  maxSlots: number = MAX_PERSONAL_EPUB_SLOTS,
  protectedBookId?: string
): string[] {
  if (records.length <= maxSlots) return []
  const sorted = [...records].sort((a, b) => a.lastAccessedAt - b.lastAccessedAt)
  const excess = records.length - maxSlots
  const toEvict: string[] = []
  for (const rec of sorted) {
    if (toEvict.length >= excess) break
    if (protectedBookId && rec.bookId === protectedBookId) continue
    toEvict.push(rec.key)
  }
  return toEvict
}

export function isCachedBinaryValid(
  record: { fileUrl?: string | null; sha256?: string | null; sizeBytes?: number | null } | null | undefined,
  expectedUrl: string,
  expectedSha256: string | null | undefined,
  actualByteLength: number
): boolean {
  if (!record || actualByteLength <= 0) return false
  if (typeof record.sizeBytes === 'number' && record.sizeBytes > 0 && actualByteLength !== record.sizeBytes) {
    return false
  }
  if (record.fileUrl && expectedUrl && record.fileUrl !== expectedUrl) {
    return false
  }
  if (expectedSha256 && record.sha256 && record.sha256 !== expectedSha256) {
    return false
  }
  return true
}

export async function computeBufferSha256Hex(buffer: ArrayBuffer): Promise<string | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null
  try {
    const hashBuf = await crypto.subtle.digest('SHA-256', buffer)
    const bytes = new Uint8Array(hashBuf)
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  } catch {
    return null
  }
}

export async function requestPersistentStorageOnce(): Promise<boolean> {
  if (persistenceRequested) return false
  persistenceRequested = true
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false
  try {
    const already = navigator.storage.persisted ? await navigator.storage.persisted() : false
    if (already) return true
    return await navigator.storage.persist()
  } catch {
    return false
  }
}

export interface LocalStorageSummary {
  usageBytes: number | null
  quotaBytes: number | null
  persisted: boolean
  defaultEpubsCached: number
  personalEpubsCached: number
  personalSlotsMax: number
  personalEpubBytes: number
  defaultEpubBytes: number
}

export async function getLocalStorageSummary(usuario?: string): Promise<LocalStorageSummary> {
  let usageBytes: number | null = null
  let quotaBytes: number | null = null
  let persisted = false

  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      if (navigator.storage.estimate) {
        const est = await navigator.storage.estimate()
        usageBytes = typeof est.usage === 'number' ? est.usage : null
        quotaBytes = typeof est.quota === 'number' ? est.quota : null
      }
      if (navigator.storage.persisted) {
        persisted = await navigator.storage.persisted()
      }
    } catch {
      /* ignore */
    }
  }

  let defaultEpubsCached = 0
  let defaultEpubBytes = 0
  let personalEpubsCached = 0
  let personalEpubBytes = 0

  const db = await openOfflineDb()
  if (db) {
    try {
      const tx = db.transaction([STORE_SHARED_CATALOG, STORE_USER_EPUBS], 'readonly')
      const sharedAll = (await idbRequest(
        tx.objectStore(STORE_SHARED_CATALOG).getAll()
      )) as SharedCatalogAssetRecord[]
      defaultEpubsCached = sharedAll.length
      defaultEpubBytes = sharedAll.reduce((sum, r) => sum + (r.sizeBytes || 0), 0)

      if (usuario) {
        const personalAll = (await idbRequest(
          tx.objectStore(STORE_USER_EPUBS).index('by_usuario').getAll(usuario)
        )) as UserEpubCacheRecord[]
        personalEpubsCached = personalAll.length
        personalEpubBytes = personalAll.reduce((sum, r) => sum + (r.sizeBytes || 0), 0)
      }
    } catch {
      /* ignore */
    }
  }

  return {
    usageBytes,
    quotaBytes,
    persisted,
    defaultEpubsCached,
    personalEpubsCached,
    personalSlotsMax: MAX_PERSONAL_EPUB_SLOTS,
    personalEpubBytes,
    defaultEpubBytes,
  }
}

async function hasEnoughQuotaForBytes(bytesNeeded: number): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return true
  try {
    const est = await navigator.storage.estimate()
    if (typeof est.quota !== 'number' || typeof est.usage !== 'number') return true
    const remaining = est.quota - est.usage
    return remaining >= bytesNeeded * 2 + SAFETY_HEADROOM_BYTES
  } catch {
    return true
  }
}

export function resolveDefaultCatalogEntry(fileUrl: string, defaultBookKey?: string | null) {
  if (defaultBookKey) {
    const byKey = DEFAULT_BOOK_CATALOG.find((b) => b.defaultBookKey === defaultBookKey)
    if (byKey) return byKey
  }
  const normalized = (fileUrl || '').trim()
  const byUrl = DEFAULT_BOOK_CATALOG.find(
    (b) => b.fileUrl === normalized || b.filePath === normalized
  )
  if (byUrl) return byUrl

  // Legacy pre-Phase-5 paths (e.g. /uploads/books/blood-and-moonlight.epub)
  const fileName = normalized.split('/').pop()?.toLowerCase()
  if (fileName) {
    return (
      DEFAULT_BOOK_CATALOG.find((b) => b.fileUrl.split('/').pop()?.toLowerCase() === fileName) ||
      null
    )
  }
  return null
}

/**
 * Proactively caches the two permanent default EPUBs into `shared_catalog_assets`
 * when online so they are immediately readable offline even on first open.
 * Deduplicated and non-blocking; never re-downloads if SHA-256 already matches locally.
 */
export function precacheDefaultCatalogEpubs(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve()
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve()
  if (defaultPrecachePromise) return defaultPrecachePromise

  defaultPrecachePromise = (async () => {
    for (const entry of DEFAULT_BOOK_CATALOG) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) break
      try {
        await loadBookBinaryWithCache({
          bookId: entry.defaultBookKey,
          fileUrl: entry.fileUrl,
          defaultBookKey: entry.defaultBookKey,
          expectedSha256: entry.fileSha256,
        })
      } catch {
        /* non-fatal background precache error; will retry on next online open */
      }
    }
  })().finally(() => {
    defaultPrecachePromise = null
  })

  return defaultPrecachePromise
}

async function fetchBufferStrict(url: string): Promise<{ buffer: ArrayBuffer; contentType: string }> {
  const res = await fetch(url)
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`)
  }
  const declaredLength = Number(res.headers.get('content-length') || '0')
  const buffer = await res.arrayBuffer()
  if (declaredLength > 0 && buffer.byteLength !== declaredLength) {
    throw new Error('Incomplete download detected')
  }
  const contentType = res.headers.get('content-type') || 'application/epub+zip'
  return { buffer, contentType }
}

/**
 * Loads an EPUB/PDF ArrayBuffer using LitHub's Local-First 2+2 caching policy:
 * - Default catalog books: served from `shared_catalog_assets` (SHA-256 verified, never evicted by LRU).
 * - Personal books: served from `user_epub_cache` (max 2 LRU slots per user).
 * - Deduplicates concurrent downloads via `inFlightDownloads`.
 * - Falls back gracefully if IndexedDB is unavailable or quota is exceeded (never deletes user notes/progress).
 */
export async function loadBookBinaryWithCache(params: {
  bookId: string
  fileUrl: string
  usuario?: string | null
  defaultBookKey?: string | null
  expectedSha256?: string | null
}): Promise<{ buffer: ArrayBuffer; source: 'cache' | 'network' }> {
  const { bookId, fileUrl, usuario, defaultBookKey, expectedSha256 } = params

  // Local blob: URLs (e.g. unsaved guest preview) bypass persistent cache
  if (fileUrl.startsWith('blob:') || fileUrl.startsWith('data:')) {
    const { buffer } = await fetchBufferStrict(fileUrl)
    return { buffer, source: 'network' }
  }

  const defaultEntry = resolveDefaultCatalogEntry(fileUrl, defaultBookKey)
  const effectiveUrl = defaultEntry ? defaultEntry.fileUrl : fileUrl
  const effectiveSha = expectedSha256 || defaultEntry?.fileSha256 || null
  const scope: 'default' | 'personal' = defaultEntry ? 'default' : 'personal'
  const db = await openOfflineDb()

  // 1. Check local IndexedDB first (zero network traffic on hit)
  if (db) {
    try {
      if (defaultEntry) {
        const tx = db.transaction(STORE_SHARED_CATALOG, 'readwrite')
        const store = tx.objectStore(STORE_SHARED_CATALOG)
        const cached = (await idbRequest(
          store.get(defaultEntry.defaultBookKey)
        )) as SharedCatalogAssetRecord | undefined
        if (cached && cached.blob) {
          const buf = await cached.blob.arrayBuffer()
          if (isCachedBinaryValid(cached, effectiveUrl, effectiveSha, buf.byteLength)) {
            emitEpubCacheEvent('cache_hit', 'default', buf.byteLength)
            return { buffer: buf, source: 'cache' }
          }
          // Corrupted or outdated catalog entry: purge so network fallback heals it
          store.delete(defaultEntry.defaultBookKey)
          emitEpubCacheEvent('integrity_failed', 'default', buf.byteLength)
        }
      } else if (usuario) {
        const key = `${usuario}:${bookId}`
        const tx = db.transaction(STORE_USER_EPUBS, 'readwrite')
        const store = tx.objectStore(STORE_USER_EPUBS)
        const cached = (await idbRequest(store.get(key))) as UserEpubCacheRecord | undefined
        if (cached && cached.blob) {
          const buf = await cached.blob.arrayBuffer()
          if (isCachedBinaryValid(cached, effectiveUrl, effectiveSha, buf.byteLength)) {
            cached.lastAccessedAt = Date.now()
            store.put(cached)
            emitEpubCacheEvent('cache_hit', 'personal', buf.byteLength)
            return { buffer: buf, source: 'cache' }
          }
          // Corrupted or version-changed personal entry: purge so network fallback heals it
          store.delete(key)
          emitEpubCacheEvent('integrity_failed', 'personal', buf.byteLength)
        }
      }
    } catch {
      /* fallback to network */
    }
  }

  emitEpubCacheEvent('cache_miss', scope)

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(
      "This book isn't downloaded for offline reading. Connect to the internet to open it."
    )
  }

  // 2. Deduplicated network download
  const dedupeKey = defaultEntry
    ? defaultEntry.defaultBookKey
    : `${usuario || 'anon'}:${bookId}:${effectiveUrl}`
  let downloadPromise = inFlightDownloads.get(dedupeKey)
  if (!downloadPromise) {
    downloadPromise = (async () => {
      emitEpubCacheEvent('download_started', scope)
      const { buffer, contentType } = await fetchBufferStrict(effectiveUrl)
      emitEpubCacheEvent('download_completed', scope, buffer.byteLength)

      // Integrity verification for default catalog books
      const actualSha = await computeBufferSha256Hex(buffer)
      if (effectiveSha && actualSha && actualSha !== effectiveSha) {
        emitEpubCacheEvent('integrity_failed', scope, buffer.byteLength)
        throw new Error('Downloaded book failed integrity verification.')
      }

      // Persist in IndexedDB if available and quota permits
      if (db) {
        void requestPersistentStorageOnce()
        const canStore = await hasEnoughQuotaForBytes(buffer.byteLength)
        if (canStore) {
          await persistDownloadedBinary({
            db,
            defaultEntry,
            usuario: usuario || null,
            bookId,
            fileUrl: effectiveUrl,
            sha256: actualSha || effectiveSha || '',
            contentType,
            buffer,
          })
        }
      }

      return buffer
    })().finally(() => {
      inFlightDownloads.delete(dedupeKey)
    })

    inFlightDownloads.set(dedupeKey, downloadPromise)
  }

  const buffer = await downloadPromise
  return { buffer, source: 'network' }
}

async function persistDownloadedBinary(args: {
  db: IDBDatabase
  defaultEntry: { defaultBookKey: string } | null
  usuario: string | null
  bookId: string
  fileUrl: string
  sha256: string
  contentType: string
  buffer: ArrayBuffer
}) {
  const { db, defaultEntry, usuario, bookId, fileUrl, sha256, contentType, buffer } = args
  const blob = new Blob([buffer], { type: contentType })

  const attemptWrite = async () => {
    if (defaultEntry) {
      const tx = db.transaction(STORE_SHARED_CATALOG, 'readwrite')
      const record: SharedCatalogAssetRecord = {
        assetKey: defaultEntry.defaultBookKey,
        fileUrl,
        sha256,
        sizeBytes: buffer.byteLength,
        contentType,
        blob,
        downloadedAt: Date.now(),
      }
      await idbRequest(tx.objectStore(STORE_SHARED_CATALOG).put(record))
      return
    }

    if (!usuario) return
    const key = `${usuario}:${bookId}`
    const tx = db.transaction(STORE_USER_EPUBS, 'readwrite')
    const store = tx.objectStore(STORE_USER_EPUBS)
    const now = Date.now()

    const newRec: UserEpubCacheRecord = {
      key,
      usuario,
      bookId,
      fileUrl,
      sha256: sha256 || null,
      sizeBytes: buffer.byteLength,
      contentType,
      blob,
      downloadedAt: now,
      lastAccessedAt: now,
    }

    // Evict excess LRU entries BEFORE writing the new blob inside the same atomic IDB transaction
    // (only executed after the new download is 100% complete & verified in memory)
    const existingUserEpubs = (await idbRequest(
      store.index('by_usuario').getAll(usuario)
    )) as UserEpubCacheRecord[]
    const projected = [
      ...existingUserEpubs.filter((r) => r.key !== key),
      { key, bookId, lastAccessedAt: now },
    ]
    const toEvict = selectLruEvictionKeys(projected, MAX_PERSONAL_EPUB_SLOTS, bookId)
    for (const evictKey of toEvict) {
      store.delete(evictKey)
    }

    await idbRequest(store.put(newRec))
  }

  try {
    await attemptWrite()
  } catch (err) {
    // Handle QuotaExceededError gracefully: clear expendable cover cache first,
    // then oldest non-protected personal EPUB; NEVER touch shared_catalog_assets.
    if (err instanceof DOMException && err.name === 'QuotaExceededError') {
      try {
        const cleanupTx = db.transaction(STORE_USER_COVERS, 'readwrite')
        cleanupTx.objectStore(STORE_USER_COVERS).clear()
        await new Promise<void>((resolve) => {
          cleanupTx.oncomplete = () => resolve()
          cleanupTx.onerror = () => resolve()
        })
        await attemptWrite()
      } catch {
        if (usuario && !defaultEntry) {
          try {
            const evictTx = db.transaction(STORE_USER_EPUBS, 'readwrite')
            const epubStore = evictTx.objectStore(STORE_USER_EPUBS)
            const all = (await idbRequest(
              epubStore.index('by_usuario').getAll(usuario)
            )) as UserEpubCacheRecord[]
            const oldest = all
              .filter((r) => r.bookId !== bookId)
              .sort((a, b) => a.lastAccessedAt - b.lastAccessedAt)[0]
            if (oldest) epubStore.delete(oldest.key)
            await new Promise<void>((resolve) => {
              evictTx.oncomplete = () => resolve()
              evictTx.onerror = () => resolve()
            })
            await attemptWrite()
          } catch {
            /* non-fatal: reader still displays in-memory buffer */
          }
        }
      }
    }
  }
}

/**
 * Clears ONLY the user's cached downloadable files (personal EPUBs & cached covers),
 * preserving all personal reading records, notes, quotes, sessions, and default EPUBs.
 */
export async function clearUserDownloadableCache(usuario: string): Promise<void> {
  const db = await openOfflineDb()
  if (!db || !usuario) return
  try {
    const tx = db.transaction([STORE_USER_EPUBS, STORE_USER_COVERS], 'readwrite')
    const epubStore = tx.objectStore(STORE_USER_EPUBS)
    const epubKeys = (await idbRequest(
      epubStore.index('by_usuario').getAllKeys(usuario)
    )) as IDBValidKey[]
    for (const k of epubKeys) epubStore.delete(k)

    const coverStore = tx.objectStore(STORE_USER_COVERS)
    const coverKeys = (await idbRequest(
      coverStore.index('by_usuario').getAllKeys(usuario)
    )) as IDBValidKey[]
    for (const k of coverKeys) coverStore.delete(k)

    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    })
  } catch {
    /* ignore */
  }
}
