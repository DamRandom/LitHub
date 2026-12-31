'use client'

import type { AppData, MonthlyPlannedBook, ReadingGoal } from '../store'

export const OFFLINE_DB_NAME = 'lithub_offline_db'
export const OFFLINE_DB_VERSION = 1

export const STORE_SHARED_CATALOG = 'shared_catalog_assets'
export const STORE_USER_SNAPSHOTS = 'user_snapshots'
export const STORE_USER_EPUBS = 'user_epub_cache'
export const STORE_USER_COVERS = 'user_cover_cache'

export interface SharedCatalogAssetRecord {
  assetKey: string // e.g. 'default:blood-and-moonlight'
  fileUrl: string
  sha256: string
  sizeBytes: number
  contentType: string
  blob: Blob
  downloadedAt: number
}

export interface UserSnapshotRecord {
  usuario: string
  data: AppData
  goals?: ReadingGoal[]
  plannedBooks?: MonthlyPlannedBook[]
  updatedAt: number
}

export interface UserEpubCacheRecord {
  key: string // `${usuario}:${bookId}`
  usuario: string
  bookId: string
  fileUrl: string
  sha256?: string | null
  sizeBytes: number
  contentType: string
  blob: Blob
  downloadedAt: number
  lastAccessedAt: number
}

export interface UserCoverCacheRecord {
  key: string // `${usuario}:${url}`
  usuario: string
  url: string
  sizeBytes: number
  blob: Blob
  lastAccessedAt: number
}

let dbPromise: Promise<IDBDatabase | null> | null = null

export function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof indexedDB !== 'undefined'
}

export function openOfflineDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null)
  if (dbPromise) return dbPromise

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION)

      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE_SHARED_CATALOG)) {
          db.createObjectStore(STORE_SHARED_CATALOG, { keyPath: 'assetKey' })
        }
        if (!db.objectStoreNames.contains(STORE_USER_SNAPSHOTS)) {
          db.createObjectStore(STORE_USER_SNAPSHOTS, { keyPath: 'usuario' })
        }
        if (!db.objectStoreNames.contains(STORE_USER_EPUBS)) {
          const store = db.createObjectStore(STORE_USER_EPUBS, { keyPath: 'key' })
          store.createIndex('by_usuario', 'usuario', { unique: false })
        }
        if (!db.objectStoreNames.contains(STORE_USER_COVERS)) {
          const store = db.createObjectStore(STORE_USER_COVERS, { keyPath: 'key' })
          store.createIndex('by_usuario', 'usuario', { unique: false })
        }
      }

      req.onsuccess = () => {
        const db = req.result
        db.onversionchange = () => {
          db.close()
          dbPromise = null
        }
        resolve(db)
      }

      req.onerror = () => {
        dbPromise = null
        resolve(null)
      }
      req.onblocked = () => {
        dbPromise = null
        resolve(null)
      }
    } catch {
      dbPromise = null
      resolve(null)
    }
  })

  return dbPromise
}

export function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed'))
  })
}

export async function saveUserSnapshot(
  usuario: string,
  partial: Partial<Omit<UserSnapshotRecord, 'usuario' | 'updatedAt'>>
): Promise<void> {
  const db = await openOfflineDb()
  if (!db || !usuario) return
  try {
    const tx = db.transaction(STORE_USER_SNAPSHOTS, 'readwrite')
    const store = tx.objectStore(STORE_USER_SNAPSHOTS)
    const existing = (await idbRequest(store.get(usuario))) as UserSnapshotRecord | undefined
    const merged: UserSnapshotRecord = {
      usuario,
      data: partial.data ?? existing?.data ?? {
        books: [],
        collections: [],
        quotes: [],
        notes: [],
        sessions: [],
        loans: [],
      },
      goals: partial.goals !== undefined ? partial.goals : existing?.goals,
      plannedBooks:
        partial.plannedBooks !== undefined ? partial.plannedBooks : existing?.plannedBooks,
      updatedAt: Date.now(),
    }
    await idbRequest(store.put(merged))
  } catch {
    /* non-fatal local cache write failure */
  }
}

export async function loadUserSnapshot(usuario: string): Promise<UserSnapshotRecord | null> {
  const db = await openOfflineDb()
  if (!db || !usuario) return null
  try {
    const tx = db.transaction(STORE_USER_SNAPSHOTS, 'readonly')
    const record = (await idbRequest(
      tx.objectStore(STORE_USER_SNAPSHOTS).get(usuario)
    )) as UserSnapshotRecord | undefined
    return record ?? null
  } catch {
    return null
  }
}

/**
 * Deletes all personal IndexedDB data for a specific user (or all users if `usuario` is omitted)
 * while ALWAYS preserving `shared_catalog_assets` (the 2 permanent default EPUBs).
 */
export async function clearUserOfflineData(usuario?: string): Promise<void> {
  const db = await openOfflineDb()
  if (!db) return

  try {
    const tx = db.transaction(
      [STORE_USER_SNAPSHOTS, STORE_USER_EPUBS, STORE_USER_COVERS],
      'readwrite'
    )

    if (!usuario) {
      tx.objectStore(STORE_USER_SNAPSHOTS).clear()
      tx.objectStore(STORE_USER_EPUBS).clear()
      tx.objectStore(STORE_USER_COVERS).clear()
    } else {
      tx.objectStore(STORE_USER_SNAPSHOTS).delete(usuario)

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
    }

    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    })
  } catch {
    /* ignore */
  }
}
