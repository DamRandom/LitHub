'use client'

import { clearUserOfflineData } from './offline/db'
import { clearReadingGoalsMemoryCache } from './reading-goals-cache'

/**
 * Clears all personal client-side reading state from localStorage and IndexedDB
 * for the given user (or all users if omitted) without removing global PWA caches,
 * Service Worker registration, manifest, or shared permanent default EPUBs.
 */
export async function clearLocalPersonalData(usuario?: string): Promise<void> {
  clearReadingGoalsMemoryCache()
  if (typeof window === 'undefined') return

  // 1. Remove personal localStorage keys (CFIs, pending session checkpoints, TTS prefs, offline user cache)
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
        k === 'lithub_guest_reading_goals' ||
        k === 'lithub_guest_planned_books' ||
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

  // 2. Clear personal IndexedDB stores while preserving shared_catalog_assets (2 default EPUBs)
  await clearUserOfflineData(usuario)

  // 3. Clear cached navigation HTML & RSC caches so no authenticated shell
  //    persists across logout, account switch, or Factory Reset. Preserves static & public catalog caches.
  try {
    if (typeof caches !== 'undefined' && typeof caches.delete === 'function') {
      await Promise.all([
        caches.delete('lithub-pages-v1'),
        caches.delete('lithub-rsc-v1'),
      ])
    }
  } catch {
    /* ignore Cache Storage restrictions */
  }
}
