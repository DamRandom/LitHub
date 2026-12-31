'use client'

export const OFFLINE_DB_NAME = 'lithub_offline_db'
export const OFFLINE_DB_VERSION = 3

export const STORE_SHARED_CATALOG = 'shared_catalog_assets'
export const STORE_USER_EPUBS = 'user_epub_cache'
export const STORE_USER_COVERS = 'user_cover_cache'

const LEGACY_STORES_TO_DELETE = ['user_snapshots', 'sync_outbox', 'sync_meta']

export interface SharedCatalogAssetRecord {
  assetKey: string // e.g. 'default:blood-and-moonlight'
  fileUrl: string
  sha256: string
  sizeBytes: number
  contentType: string
  blob: Blob
  downloadedAt: number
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

        // Remove deprecated Offline-First stores from v1/v2 cleanly
        for (const legacyStore of LEGACY_STORES_TO_DELETE) {
          if (db.objectStoreNames.contains(legacyStore)) {
            db.deleteObjectStore(legacyStore)
          }
        }

        if (!db.objectStoreNames.contains(STORE_SHARED_CATALOG)) {
          db.createObjectStore(STORE_SHARED_CATALOG, { keyPath: 'assetKey' })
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

/**
 * Deletes all personal binary caches (EPUBs & covers) in IndexedDB for a specific user
 * (or all users if `usuario` is omitted) while ALWAYS preserving `shared_catalog_assets`
 * (the 2 permanent default EPUBs).
 */
export async function clearUserOfflineData(usuario?: string): Promise<void> {
  const db = await openOfflineDb()
  if (!db) return

  try {
    const tx = db.transaction([STORE_USER_EPUBS, STORE_USER_COVERS], 'readwrite')

    if (!usuario) {
      tx.objectStore(STORE_USER_EPUBS).clear()
      tx.objectStore(STORE_USER_COVERS).clear()
    } else {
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
