'use client'

/**
 * Clears all personal client-side reading state from localStorage and IndexedDB
 * without removing global PWA caches, Service Worker registration, or manifest.
 */
export async function clearLocalPersonalData(): Promise<void> {
  if (typeof window === 'undefined') return

  // 1. Remove personal localStorage keys (CFIs, pending session checkpoints, TTS prefs, guest/offline queues)
  try {
    const keysToRemove: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k) continue
      if (
        k.startsWith('epub_cfi_') ||
        k.startsWith('lithub_tts_') ||
        k.startsWith('lithub_sync_') ||
        k.startsWith('lithub_offline_') ||
        k === 'lithub_pending_reading_session_v1' ||
        k === 'lithub_guest_data' ||
        k === 'lithub_guest_reading_goals_v1' ||
        k === 'lithub_guest_planned_books_v1'
      ) {
        keysToRemove.push(k)
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k)
    }
  } catch {
    /* ignore storage restrictions */
  }

  // 2. Delete personal offline IndexedDB store if present (preserves SW & global app-shell Cache Storage)
  try {
    if (typeof indexedDB !== 'undefined' && typeof indexedDB.deleteDatabase === 'function') {
      await new Promise<void>((resolve) => {
        const req = indexedDB.deleteDatabase('lithub_offline_db')
        req.onsuccess = () => resolve()
        req.onerror = () => resolve()
        req.onblocked = () => resolve()
      })
    }
  } catch {
    /* ignore IndexedDB restrictions */
  }
}
