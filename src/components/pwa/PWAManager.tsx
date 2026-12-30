'use client'

import { useEffect, useState, useRef, useCallback } from 'react'
import Image from 'next/image'
import { RefreshCw, Share, PlusSquare, X } from 'lucide-react'
import { useApp } from '@/lib/context'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

const DISMISS_KEY = 'lithub_pwa_install_dismissed'

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false
  const nav = window.navigator as Navigator & { standalone?: boolean }
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    nav.standalone === true
  )
}

function isIosSafari(): boolean {
  if (typeof window === 'undefined') return false
  const ua = window.navigator.userAgent
  const isIos = /iPad|iPhone|iPod/.test(ua)
  const isWebKit = /WebKit/i.test(ua)
  const isOtherIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua)
  return isIos && isWebKit && !isOtherIosBrowser
}

export default function PWAManager() {
  const { activeReaderBook } = useApp()
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [isInstalled, setIsInstalled] = useState(true)
  const [showIosGuide, setShowIosGuide] = useState(false)
  const [iosModalOpen, setIosModalOpen] = useState(false)
  const [dismissed, setDismissed] = useState(true)
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null)
  const reloadingRef = useRef(false)

  // Detect installed/standalone status & dismissal
  useEffect(() => {
    const installed = isStandaloneMode()
    setIsInstalled(installed)

    try {
      setDismissed(localStorage.getItem(DISMISS_KEY) === 'true')
    } catch {
      setDismissed(false)
    }

    if (!installed && isIosSafari()) {
      setShowIosGuide(true)
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault()
      setDeferredPrompt(e as BeforeInstallPromptEvent)
      setIsInstalled(false)
    }

    const handleAppInstalled = () => {
      setDeferredPrompt(null)
      setIsInstalled(true)
      setShowIosGuide(false)
      setIosModalOpen(false)
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstall)
    window.addEventListener('appinstalled', handleAppInstalled)

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall)
      window.removeEventListener('appinstalled', handleAppInstalled)
    }
  }, [])

  // Register Service Worker & detect controlled updates
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return

    let isMounted = true

    const registerSw = async () => {
      try {
        const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
        if (!isMounted) return

        if (registration.waiting && navigator.serviceWorker.controller) {
          setWaitingWorker(registration.waiting)
        }

        registration.addEventListener('updatefound', () => {
          const newWorker = registration.installing
          if (!newWorker) return
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              setWaitingWorker(newWorker)
            }
          })
        })
      } catch (err) {
        console.warn('[pwa] Service Worker registration failed:', err)
      }
    }

    const handleControllerChange = () => {
      if (reloadingRef.current) return
      reloadingRef.current = true
      window.location.reload()
    }

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange)
    registerSw()

    return () => {
      isMounted = false
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange)
    }
  }, [])

  const handleInstallClick = useCallback(async () => {
    if (!deferredPrompt) return
    try {
      await deferredPrompt.prompt()
      const choice = await deferredPrompt.userChoice
      if (choice.outcome === 'accepted') {
        setIsInstalled(true)
      }
      setDeferredPrompt(null)
    } catch {
      setDeferredPrompt(null)
    }
  }, [deferredPrompt])

  const handleDismissInstall = useCallback(() => {
    setDismissed(true)
    setIosModalOpen(false)
    try {
      localStorage.setItem(DISMISS_KEY, 'true')
    } catch {
      /* ignore */
    }
  }, [])

  const handleApplyUpdate = useCallback(() => {
    if (!waitingWorker) return
    waitingWorker.postMessage({ type: 'SKIP_WAITING' })
  }, [waitingWorker])

  // Never interrupt an active reading session with install or update banners
  if (activeReaderBook) return null

  const showUpdateBanner = !!waitingWorker
  const showAndroidInstall = !isInstalled && !dismissed && !!deferredPrompt
  const showIosInstall = !isInstalled && !dismissed && !deferredPrompt && showIosGuide

  if (!showUpdateBanner && !showAndroidInstall && !showIosInstall) {
    return null
  }

  return (
    <>
      {/* Controlled SW Update Banner (only shown outside active reading sessions) */}
      {showUpdateBanner && (
        <div
          role="status"
          className="fixed top-20 right-4 z-[90] max-w-xs bg-neutral-900 text-white rounded-2xl px-4 py-3 shadow-xl border border-white/10 flex items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <p className="text-xs font-semibold">New version available</p>
            <p className="text-[11px] text-neutral-300 mt-0.5">Update Lithub without losing your progress.</p>
          </div>
          <button
            type="button"
            onClick={handleApplyUpdate}
            className="flex-shrink-0 inline-flex items-center gap-1.5 bg-white text-neutral-900 hover:bg-neutral-100 px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer"
          >
            <RefreshCw size={12} />
            <span>Update</span>
          </button>
        </div>
      )}

      {/* Android / Desktop Install Prompt */}
      {showAndroidInstall && (
        <div className="fixed bottom-[76px] md:bottom-4 left-4 right-4 md:right-auto z-[60] max-w-sm bg-white/95 backdrop-blur-xl text-neutral-900 rounded-2xl p-3.5 shadow-[0_12px_32px_rgba(0,0,0,0.12)] border border-neutral-200/80 flex items-center gap-3">
          <Image
            src="/icons/icon-192.png"
            alt="LitHub"
            width={36}
            height={36}
            className="w-9 h-9 rounded-xl flex-shrink-0 object-contain"
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-neutral-900 leading-tight">Install LitHub</p>
            <p className="text-[11px] text-neutral-500 mt-0.5">Use it as a standalone app.</p>
          </div>
          <button
            type="button"
            onClick={handleInstallClick}
            className="bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-semibold px-3 py-1.5 rounded-xl transition cursor-pointer"
          >
            Install
          </button>
          <button
            type="button"
            onClick={handleDismissInstall}
            aria-label="Dismiss install prompt"
            className="text-neutral-400 hover:text-neutral-700 p-1 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* iOS Safari Install Prompt Trigger */}
      {showIosInstall && !iosModalOpen && (
        <div className="fixed bottom-[76px] md:bottom-4 left-4 right-4 md:right-auto z-[60] max-w-sm bg-white/95 backdrop-blur-xl text-neutral-900 rounded-2xl p-3.5 shadow-[0_12px_32px_rgba(0,0,0,0.12)] border border-neutral-200/80 flex items-center gap-3">
          <Image
            src="/icons/icon-192.png"
            alt="LitHub"
            width={36}
            height={36}
            className="w-9 h-9 rounded-xl flex-shrink-0 object-contain"
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-neutral-900 leading-tight">Install on iOS</p>
            <p className="text-[11px] text-neutral-500 mt-0.5">Add LitHub to your home screen.</p>
          </div>
          <button
            type="button"
            onClick={() => setIosModalOpen(true)}
            className="bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-semibold px-3 py-1.5 rounded-xl transition cursor-pointer"
          >
            How
          </button>
          <button
            type="button"
            onClick={handleDismissInstall}
            aria-label="Dismiss iOS instructions"
            className="text-neutral-400 hover:text-neutral-700 p-1 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* iOS Safari 4-Step Instructions Modal */}
      {iosModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Install Lithub on iOS"
          className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[120] flex items-end sm:items-center justify-center p-4"
          onClick={() => setIosModalOpen(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-sm w-full p-5 shadow-2xl border border-neutral-200/80 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-neutral-900">Install Lithub on iOS</h3>
              <button
                type="button"
                onClick={() => setIosModalOpen(false)}
                aria-label="Close"
                className="text-neutral-400 hover:text-neutral-700 p-1"
              >
                <X size={18} />
              </button>
            </div>
            <ol className="space-y-2.5 text-xs text-neutral-700">
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-neutral-900 text-white text-[10px] font-bold flex items-center justify-center flex-shrink-0">1</span>
                <span>Open <strong>Lithub</strong> in <strong>Safari</strong>.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-neutral-900 text-white text-[10px] font-bold flex items-center justify-center flex-shrink-0">2</span>
                <span className="inline-flex items-center gap-1 flex-wrap">
                  Tap the <strong>Share</strong> button <Share size={13} className="inline text-neutral-600" /> in the bottom bar.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-neutral-900 text-white text-[10px] font-bold flex items-center justify-center flex-shrink-0">3</span>
                <span className="inline-flex items-center gap-1 flex-wrap">
                  Select <strong>Add to Home Screen</strong> <PlusSquare size={13} className="inline text-neutral-600" />.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-neutral-900 text-white text-[10px] font-bold flex items-center justify-center flex-shrink-0">4</span>
                <span>Confirm by tapping <strong>Add</strong>.</span>
              </li>
            </ol>
            <div className="flex justify-end gap-2 pt-2 border-t border-neutral-100">
              <button
                type="button"
                onClick={handleDismissInstall}
                className="text-xs text-neutral-500 hover:text-neutral-800 px-3 py-1.5 rounded-xl"
              >
                Don&apos;t show again
              </button>
              <button
                type="button"
                onClick={() => setIosModalOpen(false)}
                className="bg-neutral-900 text-white text-xs font-semibold px-4 py-1.5 rounded-xl"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
