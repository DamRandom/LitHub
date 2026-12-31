'use client'

import { useEffect } from 'react'

interface SavedDocumentStyles {
  htmlOverflow: string
  htmlOverscrollBehavior: string
  bodyPosition: string
  bodyTop: string
  bodyLeft: string
  bodyRight: string
  bodyWidth: string
  bodyOverflow: string
  bodyOverscrollBehavior: string
  bodyPaddingRight: string
  scrollY: number
}

let activeLockCount = 0
let savedStyles: SavedDocumentStyles | null = null

function lockDocumentScroll() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return

  activeLockCount += 1
  if (activeLockCount > 1) return

  const html = document.documentElement
  const body = document.body
  const scrollY = window.scrollY || window.pageYOffset || 0
  const scrollbarWidth = Math.max(0, window.innerWidth - html.clientWidth)

  savedStyles = {
    htmlOverflow: html.style.overflow,
    htmlOverscrollBehavior: html.style.overscrollBehavior,
    bodyPosition: body.style.position,
    bodyTop: body.style.top,
    bodyLeft: body.style.left,
    bodyRight: body.style.right,
    bodyWidth: body.style.width,
    bodyOverflow: body.style.overflow,
    bodyOverscrollBehavior: body.style.overscrollBehavior,
    bodyPaddingRight: body.style.paddingRight,
    scrollY,
  }

  html.style.overflow = 'hidden'
  html.style.overscrollBehavior = 'none'

  body.style.position = 'fixed'
  body.style.top = `-${scrollY}px`
  body.style.left = '0'
  body.style.right = '0'
  body.style.width = '100%'
  body.style.overflow = 'hidden'
  body.style.overscrollBehavior = 'none'

  if (scrollbarWidth > 0) {
    const computedRight = parseFloat(window.getComputedStyle(body).paddingRight) || 0
    body.style.paddingRight = `${computedRight + scrollbarWidth}px`
  }
}

function unlockDocumentScroll() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  if (activeLockCount <= 0) return

  activeLockCount -= 1
  if (activeLockCount > 0 || !savedStyles) return

  const html = document.documentElement
  const body = document.body
  const restore = savedStyles
  savedStyles = null

  html.style.overflow = restore.htmlOverflow
  html.style.overscrollBehavior = restore.htmlOverscrollBehavior

  body.style.position = restore.bodyPosition
  body.style.top = restore.bodyTop
  body.style.left = restore.bodyLeft
  body.style.right = restore.bodyRight
  body.style.width = restore.bodyWidth
  body.style.overflow = restore.bodyOverflow
  body.style.overscrollBehavior = restore.bodyOverscrollBehavior
  body.style.paddingRight = restore.bodyPaddingRight

  // Restore exact scroll position synchronously without smooth-scroll jump
  try {
    window.scrollTo({ top: restore.scrollY, left: 0, behavior: 'instant' as ScrollBehavior })
  } catch {
    window.scrollTo(0, restore.scrollY)
  }
}

/**
 * Reusable scroll-lock hook for modals across LitHub.
 *
 * - Reference-counted so nested modals never unlock the document prematurely.
 * - Pins `body` at `-window.scrollY` with `overscroll-behavior: none` so Chrome Android,
 *   iOS Safari, and desktop browsers cannot scroll the underlying page while the modal is open.
 * - Compensates desktop scrollbar width to eliminate horizontal layout shift.
 * - Restores the exact prior scroll position on close or unmount.
 * - Optionally binds the Escape key to `onEscape`.
 */
export function useModalScrollLock(isOpen: boolean, onEscape?: () => void) {
  useEffect(() => {
    if (!isOpen) return
    lockDocumentScroll()
    return () => {
      unlockDocumentScroll()
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen || !onEscape) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onEscape()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onEscape])
}
