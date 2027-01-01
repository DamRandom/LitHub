/* eslint-disable @typescript-eslint/no-explicit-any */
'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { motion, AnimatePresence } from 'framer-motion'
import {
  X,
  ChevronLeft,
  ChevronRight,
  Sun,
  Moon,
  BookOpen,
  Upload,
  ZoomIn,
  ZoomOut,
  Check,
  Quote as QuoteIcon,
  FileText,
  Loader2,
  Trash2,
  Sparkles,
  Maximize2,
  Minimize2,
  Volume2,
} from 'lucide-react'
import { Book } from '@/lib/store'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth-context'
import { emitEpubCacheEvent, loadBookBinaryWithCache } from '@/lib/offline/epub-cache'
import { computeEpubBoundaryState } from '@/lib/epub-navigation'
import {
  ReadingTrackerEngine,
  type ReadingSessionSnapshot,
  type TrackedBookFormat,
} from '@/lib/reading-tracker'
import TTSPlayer from './tts/TTSPlayer'
import { useSpeechSynthesis } from './tts/useSpeechSynthesis'
import { extractSegmentsFromRendition } from './tts/epubTextExtractor'
import { TTSSegment } from './tts/types'
import {
  classifyTouchGesture,
  DEFAULT_GESTURE_THRESHOLDS,
  detectMoveAxis,
  findWordBoundaries,
} from './readerGestures'

interface Props {
  book: Book
  open: boolean
  onClose: () => void
}

type ReaderTheme = 'light' | 'sepia' | 'dark'

interface ClampedPosition {
  left: number
  top: number
  isFlipped: boolean
  arrowX: number
}

function getClampedCoordinates(params: {
  textCenterX: number
  textTopY: number
  textBottomY: number
  containerWidth: number
  containerHeight: number
  toolbarWidth: number
  toolbarHeight: number
}): ClampedPosition {
  const {
    textCenterX,
    textTopY,
    textBottomY,
    containerWidth,
    containerHeight,
    toolbarWidth,
    toolbarHeight,
  } = params

  const paddingX = 16
  const paddingY = 10
  const gap = 8

  // Ensure toolbar is strictly constrained within [paddingX, containerWidth - toolbarWidth - paddingX]
  const maxLeft = Math.max(paddingX, containerWidth - toolbarWidth - paddingX)
  const idealLeft = textCenterX - toolbarWidth / 2
  const left = Math.max(paddingX, Math.min(maxLeft, idealLeft))

  // Arrow position relative to toolbar's left edge (clamped within rounded corners)
  const rawArrowX = textCenterX - left
  const arrowX = Math.max(22, Math.min(toolbarWidth - 22, rawArrowX))

  // Vertical placement: prefer above selection, flip below if not enough space at top
  const idealTopAbove = textTopY - toolbarHeight - gap
  const fitsAbove = idealTopAbove >= paddingY
  const isFlipped = !fitsAbove

  const top = isFlipped
    ? Math.min(containerHeight - toolbarHeight - paddingY, textBottomY + gap)
    : Math.max(paddingY, idealTopAbove)

  return { left, top, isFlipped, arrowX }
}

export default function BookReaderModal({ book, open, onClose }: Props) {
  const router = useRouter()
  const { updateBook, data, addSession, updateSession, addQuote, addNote, deleteQuote, deleteNote } = useApp()
  const { currentUser } = useAuth()
  const currentBook = data.books.find((b) => b.id === book.id) || book

  const totalPages = currentBook.pages || 100
  const initialCalculatedPage =
    currentBook.pages > 0 && (currentBook.progress || 0) > 0
      ? Math.max(1, Math.round((currentBook.pages * currentBook.progress) / 100))
      : 1

  const [theme, setTheme] = useState<ReaderTheme>('light')
  const [fontSize, setFontSize] = useState<number>(100)
  const [currentPage, setCurrentPage] = useState<number>(initialCalculatedPage)
  const currentPageRef = useRef<number>(initialCalculatedPage)
  useEffect(() => {
    currentPageRef.current = currentPage
  }, [currentPage])
  const [progress, setProgress] = useState<number>(currentBook.progress || 0)
  const [epubBoundary, setEpubBoundary] = useState<{ atStart: boolean; atEnd: boolean }>({
    atStart: false,
    atEnd: false,
  })
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [isUploading, setIsUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)

  // Text selection and notes state
  const [selectedText, setSelectedText] = useState<string>('')
  const [selectionPosition, setSelectionPosition] = useState<{
    left: number
    top: number
    isFlipped: boolean
    arrowX: number
    rawCoords: {
      textCenterX: number
      textTopY: number
      textBottomY: number
    }
  } | null>(null)
  const [showSelectionBar, setShowSelectionBar] = useState<boolean>(false)
  const [noteModalOpen, setNoteModalOpen] = useState<boolean>(false)
  const [noteInput, setNoteInput] = useState<string>('')
  const [notesDrawerOpen, setNotesDrawerOpen] = useState<boolean>(false)
  const [drawerTab, setDrawerTab] = useState<'quotes' | 'notes'>('quotes')
  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const mainContainerRef = useRef<HTMLDivElement>(null)
  const toolbarRef = useRef<HTMLDivElement>(null)
  const updateSelectionFromRangeRef = useRef<any>(null)

  // Centralized Reading Session Tracker & Smart Activity Check state
  const [secondsRead, setSecondsRead] = useState<number>(0)
  const [inactivityModalOpen, setInactivityModalOpen] = useState<boolean>(false)
  const [confirmationSeconds, setConfirmationSeconds] = useState<number>(30)
  const trackerRef = useRef<ReadingTrackerEngine>(new ReadingTrackerEngine())
  const currentBookIdRef = useRef<string>(book.id)
  const lastNavDirectionRef = useRef<'forward' | 'backward' | 'jump' | undefined>(undefined)
  const lastPersistedRef = useRef<{ seconds: number; pagesRead: number }>({ seconds: 0, pagesRead: 0 })
  const flushQueueRef = useRef<Promise<void>>(Promise.resolve())
  const isClosingRef = useRef<boolean>(false)
  const latestCfiRef = useRef<string | null>(currentBook.lastCfi || null)
  const pendingProgressSaveRef = useRef<{ bookId: string; updates: Partial<Book>; seq: number } | null>(null)
  const progressSaveSeqRef = useRef<number>(0)
  const lastFlushedProgressKeyRef = useRef<string>('')
  const ttsWasPlayingOnInactivityRef = useRef<boolean>(false)
  const recordActivityRef = useRef<() => void>(() => {})
  const flushReadingSessionRef = useRef<
    ((options?: { isFinal?: boolean; useKeepalive?: boolean; snapshot?: ReadingSessionSnapshot | null }) => Promise<void>) | null
  >(null)

  const recordUserActivity = useCallback(() => {
    trackerRef.current.recordActivity()
  }, [])

  useEffect(() => {
    recordActivityRef.current = recordUserActivity
  }, [recordUserActivity])

  // EPUB State
  const viewerRef = useRef<HTMLDivElement>(null)
  const epubRenditionRef = useRef<any>(null)
  const epubBookRef = useRef<any>(null)
  const [epubLoading, setEpubLoading] = useState(false)
  const [epubError, setEpubError] = useState<string | null>(null)
  const autoSaveTimerRef = useRef<NodeJS.Timeout | null>(null)

  // Streamlined Reader UI State
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [isImmersive, setIsImmersive] = useState(false)
  const [mobileControlsVisible, setMobileControlsVisible] = useState(true)
  const [jumpInputOpen, setJumpInputOpen] = useState(false)
  const [jumpInputVal, setJumpInputVal] = useState('')
  const settingsRef = useRef<HTMLDivElement>(null)
  const mobileSettingsRef = useRef<HTMLDivElement>(null)

  // Touch swipe, long-press selection & page turn animation state
  const [dragOffset, setDragOffset] = useState<number>(0)
  const [isDragging, setIsDragging] = useState<boolean>(false)
  const [flipAnimation, setFlipAnimation] = useState<{
    direction: 'next' | 'prev'
  } | null>(null)
  const lastPageTurnAtRef = useRef<number>(0)
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const activeSelectionDocRef = useRef<Document | null>(null)
  const isMobileSelectingRef = useRef<boolean>(false)

  const touchStateRef = useRef<{
    startX: number
    startY: number
    rawStartX: number
    rawStartY: number
    startTime: number
    isSwiping: boolean
    isLockedVertical: boolean
    longPressTriggered: boolean
    hadSelectionAtStart: boolean
    active: boolean
    doc: Document | null
    iframeEl: HTMLElement | null
  }>({
    startX: 0,
    startY: 0,
    rawStartX: 0,
    rawStartY: 0,
    startTime: 0,
    isSwiping: false,
    isLockedVertical: false,
    longPressTriggered: false,
    hadSelectionAtStart: false,
    active: false,
    doc: null,
    iframeEl: null,
  })

  const touchStartRef = useRef<
    | ((
        clientX: number,
        clientY: number,
        options?: {
          hasSelection?: boolean
          rawX?: number
          rawY?: number
          doc?: Document | null
          iframeEl?: HTMLElement | null
        }
      ) => void)
    | null
  >(null)
  const touchMoveRef = useRef<((clientX: number, clientY: number, cancelEvent?: () => void) => void) | null>(null)
  const touchEndRef = useRef<((clientX: number, clientY?: number, cancel?: boolean) => void) | null>(null)

  const clearMobileSelection = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
    const selDoc = activeSelectionDocRef.current
    if (selDoc) {
      try {
        selDoc.documentElement?.classList.remove('lithub-selecting')
        selDoc.defaultView?.getSelection()?.removeAllRanges()
      } catch {}
      activeSelectionDocRef.current = null
    }
    isMobileSelectingRef.current = false
    setSelectedText('')
    setShowSelectionBar(false)
    setSelectionPosition(null)
  }, [])

  // Close settings popover when clicking outside
  useEffect(() => {
    if (!settingsOpen) return
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node
      const inDesktop = settingsRef.current?.contains(target)
      const inMobile = mobileSettingsRef.current?.contains(target)
      if (!inDesktop && !inMobile) {
        setSettingsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [settingsOpen])

  const themeRef = useRef<ReaderTheme>(theme)
  useEffect(() => {
    themeRef.current = theme
  }, [theme])

  // Robust theme applier that directly styles epub.js contents and prevents stale dark styles
  const applyThemeToRendition = useCallback((selectedTheme: ReaderTheme) => {
    const bg = selectedTheme === 'dark' ? '#18181b' : selectedTheme === 'sepia' ? '#fbf0d9' : '#ffffff'
    const color = selectedTheme === 'dark' ? '#f4f4f5' : selectedTheme === 'sepia' ? '#5f4b32' : '#14171a'
    const linkColor = selectedTheme === 'dark' ? '#93c5fd' : selectedTheme === 'sepia' ? '#8c5e2d' : '#2563eb'

    // Direct background on wrapper elements
    if (viewerRef.current) {
      viewerRef.current.style.backgroundColor = bg
    }
    if (mainContainerRef.current) {
      mainContainerRef.current.style.backgroundColor = bg
    }

    if (!epubRenditionRef.current) return
    const rendition = epubRenditionRef.current

    try {
      rendition.themes.select(selectedTheme)
    } catch {}

    const applyDocStyles = (doc: Document) => {
      if (!doc) return
      try {
        if (doc.documentElement) {
          doc.documentElement.style.setProperty('background-color', bg, 'important')
          doc.documentElement.style.setProperty('background', bg, 'important')
          doc.documentElement.style.setProperty('color', color, 'important')
        }
        if (doc.body) {
          doc.body.style.setProperty('background-color', bg, 'important')
          doc.body.style.setProperty('background', bg, 'important')
          doc.body.style.setProperty('color', color, 'important')
          doc.body.style.backgroundColor = bg
          doc.body.style.color = color
          doc.body.classList.remove('dark', 'sepia', 'light')
          doc.body.classList.add(selectedTheme)
        }

        let styleTag = doc.getElementById('lithub-epub-theme-fix') as HTMLStyleElement | null
        if (!styleTag) {
          styleTag = doc.createElement('style')
          styleTag.id = 'lithub-epub-theme-fix'
          if (doc.head) {
            doc.head.appendChild(styleTag)
          } else if (doc.body) {
            doc.body.appendChild(styleTag)
          }
        } else {
          // Always append to head so it wins over epub.js dynamic stylesheets
          doc.head?.appendChild(styleTag)
        }
        const isMobileDoc = typeof window !== 'undefined' && window.innerWidth < 768
        styleTag.textContent = isMobileDoc
          ? `
          html {
            margin: 0 !important;
            padding: 0 !important;
            box-sizing: border-box !important;
            background-color: ${bg} !important;
            color: ${color} !important;
            -webkit-touch-callout: none !important;
            -webkit-user-select: none !important;
            user-select: none !important;
            -webkit-tap-highlight-color: transparent !important;
          }
          body {
            box-sizing: border-box !important;
            background-color: ${bg} !important;
            background: ${bg} !important;
            color: ${color} !important;
            font-family: Georgia, "Times New Roman", serif !important;
            padding-top: 20px !important;
            padding-bottom: 20px !important;
            padding-left: 20px !important;
            padding-right: 20px !important;
            -webkit-touch-callout: none !important;
            -webkit-user-select: none !important;
            user-select: none !important;
          }
          *, *::before, *::after {
            color: ${color} !important;
            max-width: 100% !important;
            -webkit-touch-callout: none !important;
            -webkit-user-select: none !important;
            user-select: none !important;
            -webkit-tap-highlight-color: transparent !important;
          }
          html.lithub-selecting,
          html.lithub-selecting body,
          html.lithub-selecting * {
            -webkit-user-select: text !important;
            user-select: text !important;
          }
          p, span, div, h1, h2, h3, h4, h5, h6, li, blockquote, dd, dt, em, strong, b, i, section, article {
            background-color: transparent !important;
            color: ${color} !important;
          }
          p {
            line-height: 1.68 !important;
            margin-bottom: 0.9em !important;
            hyphens: auto !important;
            -webkit-hyphens: auto !important;
            word-break: break-word !important;
          }
          img, svg, image {
            max-width: 100% !important;
            max-height: 100% !important;
            height: auto !important;
            object-fit: contain !important;
          }
          a, a:link, a:visited {
            color: ${linkColor} !important;
          }
        `
          : `
          html {
            width: 100% !important;
            height: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: hidden !important;
            box-sizing: border-box !important;
          }
          body {
            width: 100% !important;
            height: 100% !important;
            margin: 0 !important;
            overflow: hidden !important;
            box-sizing: border-box !important;
            background-color: ${bg} !important;
            background: ${bg} !important;
            color: ${color} !important;
          }
          *, *::before, *::after {
            color: ${color} !important;
          }
          p, span, div, h1, h2, h3, h4, h5, h6, li, blockquote, dd, dt, em, strong, b, i, section, article {
            background-color: transparent !important;
            color: ${color} !important;
          }
          p {
            line-height: 1.6 !important;
            hyphens: auto !important;
            -webkit-hyphens: auto !important;
            word-break: break-word !important;
          }
          img, svg, image {
            max-width: 100% !important;
            max-height: 100% !important;
            height: auto !important;
            object-fit: contain !important;
          }
          a, a:link, a:visited {
            color: ${linkColor} !important;
          }
        `
      } catch (e) {
        console.warn('Error styling doc:', e)
      }
    }

    try {
      // 1. Apply to contents tracked by epubjs
      const contentsList = rendition.getContents ? rendition.getContents() : []
      contentsList.forEach((contents: any) => {
        if (contents.document) {
          applyDocStyles(contents.document)
        }
      })

      // 2. Query all actual iframes in the DOM to catch any that epubjs getContents missed
      const iframes = viewerRef.current?.querySelectorAll('iframe')
      if (iframes && iframes.length > 0) {
        iframes.forEach((iframe) => {
          try {
            const doc = iframe.contentDocument || iframe.contentWindow?.document
            if (doc) applyDocStyles(doc)
          } catch {}
        })
      }
    } catch (e) {
      console.warn('Error applying iframe theme styles:', e)
    }
  }, [])

  // Current active file URL
  const activeFileUrl = currentBook.fileUrl || currentBook.filePath || null
  const isEpub = currentBook.format === 'epub' || !!activeFileUrl?.toLowerCase().endsWith('.epub')
  const isPdf = currentBook.format === 'pdf' || !!activeFileUrl?.toLowerCase().endsWith('.pdf')

  // Filter notes and quotes for this book
  const bookQuotes = data.quotes.filter((q) => q.bookId === currentBook.id)
  const bookNotes = data.notes.filter((n) => n.bookId === currentBook.id)

  // Toast notification helper
  const showToast = (msg: string) => {
    setToastMsg(msg)
    setTimeout(() => setToastMsg(null), 3000)
  }

  // Auto-save progress helper (debounced, with flush-on-close guarantee)
  const triggerAutoSave = useCallback(
    (newProgress: number, targetPage?: number, cfi?: string | null) => {
      const clampedProgress = Math.min(100, Math.max(0, Math.round(newProgress)))
      const calculatedPage =
        targetPage ||
        (currentBook.pages > 0
          ? Math.max(1, Math.round((currentBook.pages * clampedProgress) / 100))
          : 1)

      if (cfi) {
        latestCfiRef.current = cfi
      }

      setProgress(clampedProgress)
      setCurrentPage(calculatedPage)
      setSaveStatus('saving')

      const updates: Partial<Book> = {
        progress: clampedProgress,
        status: clampedProgress >= 100 ? 'finished' : 'reading',
        lastOpenedAt: new Date().toISOString(),
      }
      if (latestCfiRef.current) {
        updates.lastCfi = latestCfiRef.current
      }
      if (clampedProgress >= 100 && !currentBook.dateFinished) {
        updates.dateFinished = new Date().toISOString().slice(0, 10)
      }
      if (!currentBook.dateStarted) {
        updates.dateStarted = new Date().toISOString().slice(0, 10)
      }

      const seq = ++progressSaveSeqRef.current
      pendingProgressSaveRef.current = { bookId: currentBook.id, updates, seq }

      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current)
      }

      autoSaveTimerRef.current = setTimeout(async () => {
        const pending = pendingProgressSaveRef.current
        if (!pending || pending.seq !== progressSaveSeqRef.current) return
        pendingProgressSaveRef.current = null
        const dedupeKey = `${pending.bookId}:${pending.updates.progress}:${pending.updates.lastCfi || ''}`
        if (dedupeKey === lastFlushedProgressKeyRef.current) {
          setSaveStatus('saved')
          return
        }
        lastFlushedProgressKeyRef.current = dedupeKey
        try {
          await updateBook(pending.bookId, pending.updates)
          if (pending.seq === progressSaveSeqRef.current) {
            setSaveStatus('saved')
            setTimeout(() => setSaveStatus('idle'), 2500)
          }
        } catch (err) {
          console.error('Auto-save error:', err)
          lastFlushedProgressKeyRef.current = ''
          setSaveStatus('idle')
        }
      }, 2500)
    },
    [currentBook, updateBook]
  )

  const flushPendingProgress = useCallback(
    (useKeepalive = false) => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current)
        autoSaveTimerRef.current = null
      }
      const pending = pendingProgressSaveRef.current
      if (!pending) return
      pendingProgressSaveRef.current = null

      const dedupeKey = `${pending.bookId}:${pending.updates.progress}:${pending.updates.lastCfi || ''}`
      if (dedupeKey === lastFlushedProgressKeyRef.current) return
      lastFlushedProgressKeyRef.current = dedupeKey

      if (useKeepalive && typeof fetch === 'function' && !pending.bookId.startsWith('guest-')) {
        try {
          fetch(`/api/books/${pending.bookId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(pending.updates),
            keepalive: true,
          }).catch(() => {})
          return
        } catch {
          /* fall back to updateBook */
        }
      }
      updateBook(pending.bookId, pending.updates)
    },
    [updateBook]
  )
  const flushPendingProgressRef = useRef(flushPendingProgress)
  useEffect(() => {
    flushPendingProgressRef.current = flushPendingProgress
  }, [flushPendingProgress])

  // When modal opens, sync book state if not already marked as reading
  useEffect(() => {
    if (open && currentBook) {
      if (currentBook.status === 'reading' && currentBook.lastOpenedAt) {
        return
      }
      const now = new Date().toISOString()
      const updates: Partial<Book> = {
        lastOpenedAt: now,
        status: 'reading',
      }
      if (!currentBook.dateStarted) {
        updates.dateStarted = now.slice(0, 10)
      }
      updateBook(currentBook.id, updates)
    }
    // Intentionally scoped to modal open / book switch so progress updates do not re-trigger sync
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, currentBook?.id])

  // Reset reading tracker when switching to a different book while open
  useEffect(() => {
    if (currentBookIdRef.current && currentBookIdRef.current !== currentBook.id) {
      const prevSnap = trackerRef.current.finalize()
      if (prevSnap) {
        flushReadingSessionRef.current?.({ isFinal: true, snapshot: prevSnap })
      }
      currentBookIdRef.current = currentBook.id
      const fmt: TrackedBookFormat =
        currentBook.format === 'epub' || currentBook.format === 'pdf'
          ? currentBook.format
          : 'physical'
      trackerRef.current.start({
        bookId: currentBook.id,
        format: fmt,
        initialPage: initialCalculatedPage,
        totalPages,
        initialCfi: currentBook.lastCfi || null,
        initialProgress: currentBook.progress || 0,
      })
      setSecondsRead(0)
      lastPersistedRef.current = { seconds: 0, pagesRead: 0 }
      setInactivityModalOpen(false)
      setConfirmationSeconds(30)
      ttsWasPlayingOnInactivityRef.current = false
      isClosingRef.current = false
    }
  }, [currentBook.id, currentBook.format, currentBook.lastCfi, currentBook.progress, initialCalculatedPage, totalPages])

  // Format timer
  const formatTime = (secs: number) => {
    const mins = Math.floor(secs / 60)
    const s = secs % 60
    return `${mins.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
  }

  // Jump to percentage in EPUB
  const jumpToPercentage = useCallback(
    (pct: number) => {
      recordUserActivity()
      if (isEpub && epubBookRef.current && epubRenditionRef.current) {
        try {
          if (
            epubBookRef.current.locations &&
            typeof epubBookRef.current.locations.length === 'function' &&
            epubBookRef.current.locations.length() > 0
          ) {
            const cfi = epubBookRef.current.locations.cfiFromPercentage(pct / 100)
            if (cfi) {
              epubRenditionRef.current.display(cfi)
              return
            }
          }
          if (epubBookRef.current.spine?.items?.length) {
            const idx = Math.min(
              epubBookRef.current.spine.items.length - 1,
              Math.max(0, Math.floor(epubBookRef.current.spine.items.length * (pct / 100)))
            )
            epubRenditionRef.current.display(epubBookRef.current.spine.items[idx].href)
          }
        } catch (err) {
          console.warn('Error jumping to percentage:', err)
        }
      }
    },
    [isEpub, recordUserActivity]
  )

  // Handle manual page change (for PDF, EPUB or physical)
  const handlePageChange = useCallback(
    (newPage: number) => {
      recordUserActivity()
      const prev = currentPageRef.current
      const clamped = Math.max(1, Math.min(newPage, totalPages))
      const direction: 'forward' | 'backward' | 'jump' =
        clamped > prev ? 'forward' : clamped < prev ? 'backward' : 'jump'
      lastNavDirectionRef.current = direction
      setCurrentPage(clamped)
      const newProg = Math.round((clamped / totalPages) * 100)
      if (!isEpub) {
        const navRes = trackerRef.current.recordNavigation({
          page: clamped,
          locationKey: String(clamped),
          progress: newProg,
          direction,
        })
        if (navRes.countedNewPage) {
          flushReadingSessionRef.current?.({ isFinal: false })
        }
      }
      triggerAutoSave(newProg, clamped)
      jumpToPercentage(newProg)
    },
    [totalPages, isEpub, triggerAutoSave, jumpToPercentage, recordUserActivity]
  )

  // Trigger page turn with realistic 3D book page flip animation (debounced to prevent double turns)
  const triggerPageTurn = useCallback(
    (direction: 'next' | 'prev') => {
      recordUserActivity()
      const now = Date.now()
      if (now - lastPageTurnAtRef.current < DEFAULT_GESTURE_THRESHOLDS.pageTurnDebounceMs) {
        setDragOffset(0)
        setIsDragging(false)
        return
      }
      if (direction === 'prev' && (isEpub ? epubBoundary.atStart : currentPage <= 1)) {
        setDragOffset(0)
        setIsDragging(false)
        return
      }
      if (direction === 'next' && (isEpub ? epubBoundary.atEnd : currentPage >= totalPages)) {
        setDragOffset(0)
        setIsDragging(false)
        return
      }
      lastPageTurnAtRef.current = now
      lastNavDirectionRef.current = direction === 'next' ? 'forward' : 'backward'

      // Start the 3D page flip animation
      setFlipAnimation({ direction })
      setDragOffset(0)
      setIsDragging(false)

      if (isEpub && epubRenditionRef.current) {
        if (direction === 'next') {
          epubRenditionRef.current.next()
        } else {
          epubRenditionRef.current.prev()
        }
      } else {
        if (direction === 'next') {
          handlePageChange(currentPage + 1)
        } else {
          handlePageChange(currentPage - 1)
        }
      }

      setTimeout(() => {
        setFlipAnimation(null)
      }, 420)
    },
    [currentPage, totalPages, isEpub, epubBoundary.atStart, epubBoundary.atEnd, handlePageChange, recordUserActivity]
  )

  // TTS State & Integration
  const [ttsOpen, setTtsOpen] = useState(false)
  const ttsOpenRef = useRef<boolean>(false)
  useEffect(() => {
    ttsOpenRef.current = ttsOpen
  }, [ttsOpen])

  const refreshTtsSegmentsRef = useRef<(() => void) | null>(null)
  const ttsSetSegmentsRef = useRef<((segments: TTSSegment[], autoStart?: boolean, initialIndex?: number) => void) | null>(null)
  const ttsStopRef = useRef<(() => void) | null>(null)
  const isPageTransitioningRef = useRef<boolean>(false)

  const handleTtsPageComplete = useCallback(async () => {
    // Only advance if TTS is actively open and playing
    if (!ttsOpenRef.current || ttsRef.current.status !== 'playing') {
      return
    }

    if (currentPageRef.current < totalPages && isEpub && epubRenditionRef.current) {
      isPageTransitioningRef.current = true
      lastNavDirectionRef.current = 'forward'
      try {
        await epubRenditionRef.current.next()
        await new Promise((resolve) => setTimeout(resolve, 140))

        // Check again after async page turn to prevent race condition if user stopped TTS
        if (!ttsOpenRef.current || ttsRef.current.status !== 'playing') {
          return
        }

        if (viewerRef.current) {
          const segs = extractSegmentsFromRendition(
            epubRenditionRef.current,
            viewerRef.current,
            currentBook.description || currentBook.title
          )
          if (segs.length > 0) {
            ttsSetSegmentsRef.current?.(segs, true, 0)
          } else {
            ttsStopRef.current?.()
          }
        }
      } catch (err) {
        console.warn('Error during continuous TTS page transition:', err)
        ttsStopRef.current?.()
      } finally {
        isPageTransitioningRef.current = false
      }
    } else {
      ttsStopRef.current?.()
    }
  }, [totalPages, isEpub, currentBook.description, currentBook.title])

  const handleTtsPrevPage = useCallback(async () => {
    if (!ttsOpenRef.current || (ttsRef.current.status !== 'playing' && ttsRef.current.status !== 'paused')) {
      return
    }

    if (currentPageRef.current > 1 && isEpub && epubRenditionRef.current) {
      isPageTransitioningRef.current = true
      lastNavDirectionRef.current = 'backward'
      try {
        await epubRenditionRef.current.prev()
        await new Promise((resolve) => setTimeout(resolve, 140))

        if (!ttsOpenRef.current) {
          return
        }

        if (viewerRef.current) {
          const segs = extractSegmentsFromRendition(
            epubRenditionRef.current,
            viewerRef.current,
            currentBook.description || currentBook.title
          )
          if (segs.length > 0) {
            const lastIdx = Math.max(0, segs.length - 1)
            ttsSetSegmentsRef.current?.(segs, ttsRef.current.status === 'playing', lastIdx)
          } else {
            ttsStopRef.current?.()
          }
        }
      } catch (err) {
        console.warn('Error during continuous TTS prev page transition:', err)
        ttsStopRef.current?.()
      } finally {
        isPageTransitioningRef.current = false
      }
    }
  }, [isEpub, currentBook.description, currentBook.title])

  const tts = useSpeechSynthesis({
    bookLanguage: currentBook.language || 'es',
    onPageComplete: handleTtsPageComplete,
    onPrevPage: handleTtsPrevPage,
  })

  // Stable ref for TTS to prevent timer interval recreation on TTS state updates
  const ttsRef = useRef(tts)
  useEffect(() => {
    ttsRef.current = tts
  }, [tts])

  useEffect(() => {
    ttsStopRef.current = tts.stop
    ttsSetSegmentsRef.current = tts.setSegments
  }, [tts.stop, tts.setSegments])

  const refreshTtsSegments = useCallback(() => {
    // Only refresh segments if TTS session is actively running or paused
    if (!ttsOpenRef.current || (ttsRef.current.status !== 'playing' && ttsRef.current.status !== 'paused')) {
      return
    }
    if (!viewerRef.current || !epubRenditionRef.current) return
    const segs = extractSegmentsFromRendition(
      epubRenditionRef.current,
      viewerRef.current,
      currentBook.description || currentBook.title
    )
    if (segs.length > 0) {
      ttsSetSegmentsRef.current?.(segs, ttsRef.current.status === 'playing', 0)
    }
  }, [currentBook.description, currentBook.title])

  useEffect(() => {
    refreshTtsSegmentsRef.current = refreshTtsSegments
  }, [refreshTtsSegments])

  const toggleTTS = useCallback(() => {
    if (!ttsOpen) {
      tts.stop()
      setTtsOpen(true)
      ttsOpenRef.current = true
      if (viewerRef.current && epubRenditionRef.current) {
        const segs = extractSegmentsFromRendition(
          epubRenditionRef.current,
          viewerRef.current,
          currentBook.description || currentBook.title
        )
        tts.setSegments(segs, false, 0)
        tts.play()
      }
    } else {
      tts.stop()
      setTtsOpen(false)
      ttsOpenRef.current = false
    }
  }, [ttsOpen, tts, currentBook.description, currentBook.title])

  const handleTtsPlay = useCallback(() => {
    if (tts.segments.length === 0 || tts.status === 'stopped') {
      if (viewerRef.current && epubRenditionRef.current) {
        const segs = extractSegmentsFromRendition(
          epubRenditionRef.current,
          viewerRef.current,
          currentBook.description || currentBook.title
        )
        tts.setSegments(segs, false, 0)
      }
    }
    tts.play()
  }, [tts, currentBook.description, currentBook.title])

  const handleTtsClose = useCallback(() => {
    tts.stop()
    setTtsOpen(false)
    ttsOpenRef.current = false
  }, [tts])

  // Start automatic reading session tracking immediately when modal opens
  useEffect(() => {
    if (!open) return
    currentBookIdRef.current = currentBook.id
    isClosingRef.current = false
    lastPersistedRef.current = { seconds: 0, pagesRead: 0 }
    lastNavDirectionRef.current = undefined
    setSecondsRead(0)
    setInactivityModalOpen(false)
    setConfirmationSeconds(30)
    ttsWasPlayingOnInactivityRef.current = false

    const fmt: TrackedBookFormat =
      currentBook.format === 'epub' || currentBook.format === 'pdf'
        ? currentBook.format
        : 'physical'

    trackerRef.current.start({
      bookId: currentBook.id,
      format: fmt,
      initialPage: currentPageRef.current,
      totalPages,
      initialCfi: latestCfiRef.current,
      initialProgress: currentBook.progress || 0,
    })

    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      trackerRef.current.setVisibility(false, false)
    }
  }, [open, currentBook.id, currentBook.format, currentBook.progress, totalPages])

  // Single-flight serialized reading session persistence (guarantees zero duplicate sessions)
  const flushReadingSession = useCallback(
    (options?: { isFinal?: boolean; useKeepalive?: boolean; snapshot?: ReadingSessionSnapshot | null }) => {
      const isFinal = Boolean(options?.isFinal)
      const useKeepalive = Boolean(options?.useKeepalive)
      const explicitSnapshot = options?.snapshot ?? null

      // Immediate keepalive path for pagehide / beforeunload / backgrounding
      if (useKeepalive) {
        const snap = explicitSnapshot || trackerRef.current.getSnapshot()
        if (!snap.bookId || (snap.seconds <= 0 && snap.pagesRead <= 0)) {
          return Promise.resolve()
        }
        const isGuestBook = snap.bookId.startsWith('guest-')
        if (!isGuestBook && typeof fetch === 'function') {
          try {
            const url = snap.sessionId ? `/api/sessions/${snap.sessionId}` : '/api/sessions'
            const method = snap.sessionId ? 'PUT' : 'POST'
            fetch(url, {
              method,
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                bookId: snap.bookId,
                date: snap.date,
                minutes: snap.minutes,
                seconds: snap.seconds,
                pagesRead: snap.pagesRead,
                startedAt: snap.startedAt,
                endedAt: snap.endedAt,
              }),
              keepalive: true,
            }).catch(() => {})
          } catch {
            /* best-effort keepalive on tab unload */
          }
        }
        return Promise.resolve()
      }

      // Enqueue onto serialized promise chain so concurrent checkpoint + close NEVER race
      const task = flushQueueRef.current.then(async () => {
        const snap = explicitSnapshot || trackerRef.current.getSnapshot()
        if (!snap.bookId) return
        if (snap.seconds <= 0 && snap.pagesRead <= 0) return

        const existingSessionId = trackerRef.current.getSessionId() || snap.sessionId
        const secondsDelta = snap.seconds - lastPersistedRef.current.seconds
        const pagesChanged = snap.pagesRead !== lastPersistedRef.current.pagesRead
        const unchangedOrInsignificant =
          existingSessionId !== null && !pagesChanged && secondsDelta < 15
        if (unchangedOrInsignificant && !isFinal) return

        try {
          if (!existingSessionId) {
            const created = await addSession({
              bookId: snap.bookId,
              date: snap.date,
              minutes: snap.minutes,
              seconds: snap.seconds,
              pagesRead: snap.pagesRead,
              startedAt: snap.startedAt,
              endedAt: snap.endedAt,
            })
            if (created?.id) {
              trackerRef.current.setSessionId(created.id)
              lastPersistedRef.current = { seconds: snap.seconds, pagesRead: snap.pagesRead }
            }
          } else {
            await updateSession(existingSessionId, {
              minutes: snap.minutes,
              seconds: snap.seconds,
              pagesRead: snap.pagesRead,
              endedAt: snap.endedAt,
            })
            lastPersistedRef.current = { seconds: snap.seconds, pagesRead: snap.pagesRead }
          }
        } catch (err) {
          console.warn('Error flushing reading session:', err)
        }
      })

      flushQueueRef.current = task.catch(() => {})
      return flushQueueRef.current
    },
    [addSession, updateSession]
  )

  useEffect(() => {
    flushReadingSessionRef.current = flushReadingSession
  }, [flushReadingSession])

  const finalizeAndCloseReader = useCallback(
    (redirectToDashboard = false) => {
      if (isClosingRef.current) return
      isClosingRef.current = true

      const finalSnapshot = trackerRef.current.finalize()
      flushPendingProgress()
      if (finalSnapshot) {
        flushReadingSession({ isFinal: true, snapshot: finalSnapshot })
      }
      tts.stop()
      setTtsOpen(false)
      ttsOpenRef.current = false
      setInactivityModalOpen(false)
      ttsWasPlayingOnInactivityRef.current = false
      onClose()
      if (redirectToDashboard) {
        router.push('/dashboard')
      }
    },
    [flushPendingProgress, flushReadingSession, tts, onClose, router]
  )

  const handleModalClose = useCallback(() => {
    finalizeAndCloseReader(false)
  }, [finalizeAndCloseReader])

  const finalizeAndCloseRef = useRef(finalizeAndCloseReader)
  useEffect(() => {
    finalizeAndCloseRef.current = finalizeAndCloseReader
  }, [finalizeAndCloseReader])

  // Authoritative wall-clock reading tracker & 30s inactivity countdown loop
  useEffect(() => {
    if (!open) return

    const interval = setInterval(() => {
      if (epubLoading) return
      const isTTSPlaying = ttsRef.current.status === 'playing'
      const result = trackerRef.current.tick(isTTSPlaying)

      setSecondsRead((prev) => (prev === result.activeSeconds ? prev : result.activeSeconds))

      if (result.showInactivityModal) {
        setInactivityModalOpen((wasOpen) => {
          if (!wasOpen && isTTSPlaying) {
            ttsWasPlayingOnInactivityRef.current = true
            ttsRef.current.pause()
          }
          return true
        })
        setConfirmationSeconds(result.confirmationRemainingSeconds)
      }

      if (result.shouldCheckpoint) {
        flushReadingSessionRef.current?.({ isFinal: false })
      }

      if (result.shouldAutoFinalize) {
        finalizeAndCloseRef.current(true)
      }
    }, 500)

    return () => clearInterval(interval)
  }, [open, epubLoading])

  // Protect reading session against tab switch, screen lock, backgrounding, or abrupt closure
  useEffect(() => {
    if (!open) return
    const tracker = trackerRef.current

    const handleVisibilityChange = () => {
      const visible = typeof document === 'undefined' || document.visibilityState === 'visible'
      tracker.setVisibility(visible, ttsRef.current.status === 'playing')
      if (!visible) {
        flushPendingProgressRef.current?.(true)
        flushReadingSessionRef.current?.({ isFinal: false, useKeepalive: true })
      } else {
        // Sync countdown immediately upon returning to foreground
        if (tracker.getState() === 'awaiting_confirmation') {
          setConfirmationSeconds(tracker.getConfirmationRemainingSeconds())
        }
      }
    }

    const handlePageHide = () => {
      tracker.tick(ttsRef.current.status === 'playing')
      flushPendingProgressRef.current?.(true)
      flushReadingSessionRef.current?.({ isFinal: false, useKeepalive: true })
    }

    if (typeof window !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange)
      window.addEventListener('pagehide', handlePageHide)
      window.addEventListener('beforeunload', handlePageHide)
    }

    return () => {
      if (typeof window !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
        window.removeEventListener('pagehide', handlePageHide)
        window.removeEventListener('beforeunload', handlePageHide)
      }
      // Final safety flush on unmount if not already closed cleanly
      const unmountSnap = tracker.finalize()
      if (unmountSnap) {
        flushPendingProgressRef.current?.(true)
        flushReadingSessionRef.current?.({ isFinal: true, useKeepalive: true, snapshot: unmountSnap })
      }
    }
  }, [open])

  // Smart Reading Activity Check: single confirmation action
  const handleContinueReading = useCallback(() => {
    trackerRef.current.confirmStillReading()
    setInactivityModalOpen(false)
    setConfirmationSeconds(30)
    if (ttsWasPlayingOnInactivityRef.current) {
      tts.resume()
      ttsWasPlayingOnInactivityRef.current = false
    }
  }, [tts])

  // Unified touch gesture handlers: narrow edge taps, horizontal swipe, center control toggle, and long-press selection
  const onTouchStartGeneral = useCallback(
    (
      clientX: number,
      clientY: number,
      options?: {
        hasSelection?: boolean
        rawX?: number
        rawY?: number
        doc?: Document | null
        iframeEl?: HTMLElement | null
      }
    ) => {
      recordUserActivity()
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current)
        longPressTimerRef.current = null
      }

      const hadSelection = Boolean(options?.hasSelection || isMobileSelectingRef.current)
      // If user taps while custom selection is active, allow them to clear it cleanly on tap end
      const rawX = options?.rawX ?? clientX
      const rawY = options?.rawY ?? clientY
      const doc = options?.doc ?? null
      const iframeEl = options?.iframeEl ?? null

      touchStateRef.current = {
        startX: clientX,
        startY: clientY,
        rawStartX: rawX,
        rawStartY: rawY,
        startTime: Date.now(),
        isSwiping: false,
        isLockedVertical: false,
        longPressTriggered: false,
        hadSelectionAtStart: hadSelection,
        active: true,
        doc,
        iframeEl,
      }

      // Intentional long-press text selection (mobile only, inside EPUB document)
      const isMobile = typeof window !== 'undefined' && window.innerWidth < 768
      if (isMobile && doc && !hadSelection) {
        longPressTimerRef.current = setTimeout(() => {
          const st = touchStateRef.current
          if (!st.active || st.isSwiping || st.isLockedVertical) return

          st.longPressTriggered = true
          isMobileSelectingRef.current = true
          activeSelectionDocRef.current = doc

          try {
            doc.documentElement?.classList.add('lithub-selecting')
            let range: Range | null = null
            const anyDoc = doc as Document & {
              caretRangeFromPoint?: (x: number, y: number) => Range | null
              caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
            }

            if (typeof anyDoc.caretRangeFromPoint === 'function') {
              range = anyDoc.caretRangeFromPoint(st.rawStartX, st.rawStartY)
            } else if (typeof anyDoc.caretPositionFromPoint === 'function') {
              const pos = anyDoc.caretPositionFromPoint(st.rawStartX, st.rawStartY)
              if (pos?.offsetNode) {
                range = doc.createRange()
                range.setStart(pos.offsetNode, pos.offset)
                range.collapse(true)
              }
            }

            if (range && range.startContainer.nodeType === Node.TEXT_NODE) {
              const textContent = range.startContainer.textContent || ''
              const bounds = findWordBoundaries(textContent, range.startOffset)
              if (bounds) {
                const wordRange = doc.createRange()
                wordRange.setStart(range.startContainer, bounds.start)
                wordRange.setEnd(range.startContainer, bounds.end)
                const win = doc.defaultView
                const sel = win?.getSelection()
                if (sel) {
                  sel.removeAllRanges()
                  sel.addRange(wordRange)
                }
                updateSelectionFromRangeRef.current?.(wordRange, st.iframeEl)
              }
            }
          } catch (err) {
            console.warn('Long-press selection error:', err)
          }
        }, DEFAULT_GESTURE_THRESHOLDS.longPressMs)
      }
    },
    [recordUserActivity]
  )

  const onTouchMoveGeneral = useCallback(
    (clientX: number, clientY: number, cancelEvent?: () => void) => {
      const state = touchStateRef.current
      if (!state.active) return

      const dx = clientX - state.startX
      const dy = clientY - state.startY

      // Cancel pending long-press as soon as finger moves past tap tolerance
      if (
        longPressTimerRef.current &&
        (Math.abs(dx) > DEFAULT_GESTURE_THRESHOLDS.swipeLockPx ||
          Math.abs(dy) > DEFAULT_GESTURE_THRESHOLDS.swipeLockPx)
      ) {
        clearTimeout(longPressTimerRef.current)
        longPressTimerRef.current = null
      }

      // If user is actively selecting text via long-press, do not hijack touch for swipe
      if (state.longPressTriggered || state.hadSelectionAtStart || isMobileSelectingRef.current) {
        return
      }

      if (!state.isSwiping && !state.isLockedVertical) {
        const axis = detectMoveAxis(dx, dy)
        if (axis === 'vertical') {
          state.isLockedVertical = true
          return
        }
        if (axis === 'horizontal') {
          state.isSwiping = true
        }
      }

      if (state.isSwiping) {
        if (cancelEvent) {
          try {
            cancelEvent()
          } catch {}
        }
        let clampedDx = dx
        const blockedPrev = isEpub ? epubBoundary.atStart : currentPage <= 1
        const blockedNext = isEpub ? epubBoundary.atEnd : currentPage >= totalPages
        if ((blockedPrev && dx > 0) || (blockedNext && dx < 0)) {
          clampedDx = dx * 0.25
        }
        setDragOffset(clampedDx)
        setIsDragging(true)
      }
    },
    [currentPage, totalPages, isEpub, epubBoundary.atStart, epubBoundary.atEnd]
  )

  const onTouchEndGeneral = useCallback(
    (clientX: number, clientY?: number, cancel: boolean = false) => {
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current)
        longPressTimerRef.current = null
      }

      const state = touchStateRef.current
      if (cancel || !state.active) {
        state.active = false
        state.isSwiping = false
        state.isLockedVertical = false
        state.longPressTriggered = false
        setDragOffset(0)
        setIsDragging(false)
        return
      }

      const endY = clientY !== undefined ? clientY : state.startY
      const durationMs = Math.max(1, Date.now() - state.startTime)
      const containerW =
        mainContainerRef.current?.offsetWidth || (typeof window !== 'undefined' ? window.innerWidth : 360)

      // If selection was active before this tap and user did a clean tap, dismiss selection cleanly
      if (
        state.hadSelectionAtStart &&
        !state.longPressTriggered &&
        Math.abs(clientX - state.startX) <= DEFAULT_GESTURE_THRESHOLDS.tapMaxMovePx &&
        Math.abs(endY - state.startY) <= DEFAULT_GESTURE_THRESHOLDS.tapMaxMovePx
      ) {
        clearMobileSelection()
        state.active = false
        setDragOffset(0)
        setIsDragging(false)
        return
      }

      const action = classifyTouchGesture({
        startX: state.startX,
        startY: state.startY,
        endX: clientX,
        endY,
        durationMs,
        containerWidth: containerW,
        isSwiping: state.isSwiping,
        isLockedVertical: state.isLockedVertical,
        longPressTriggered: state.longPressTriggered,
        hasActiveSelection: state.hadSelectionAtStart || isMobileSelectingRef.current,
      })

      if (action.type === 'page-next') {
        triggerPageTurn('next')
      } else if (action.type === 'page-prev') {
        triggerPageTurn('prev')
      } else if (action.type === 'toggle-controls') {
        setMobileControlsVisible((prev) => {
          if (prev) setSettingsOpen(false)
          return !prev
        })
        setDragOffset(0)
        setIsDragging(false)
      } else {
        setDragOffset(0)
        setIsDragging(false)
      }

      state.active = false
      state.isSwiping = false
      state.isLockedVertical = false
      state.longPressTriggered = false
    },
    [triggerPageTurn, clearMobileSelection]
  )

  useEffect(() => {
    touchStartRef.current = onTouchStartGeneral
    touchMoveRef.current = onTouchMoveGeneral
    touchEndRef.current = onTouchEndGeneral
  }, [onTouchStartGeneral, onTouchMoveGeneral, onTouchEndGeneral])

  // Calculate selection position relative to mainContainer with edge collision detection & boundary clamping
  const updateSelectionFromRange = useCallback((range: Range, iframeEl?: HTMLElement | null) => {
    const text = range.toString()?.trim()
    if (!text || text.length < 1) return

    const rects = range.getClientRects()
    const firstRect = rects.length > 0 ? rects[0] : range.getBoundingClientRect()
    const lastRect = rects.length > 0 ? rects[rects.length - 1] : firstRect

    if (firstRect.width === 0 && firstRect.height === 0) return

    const iframeRect = iframeEl ? iframeEl.getBoundingClientRect() : { top: 0, left: 0 }
    const container = mainContainerRef.current
    const containerRect = container?.getBoundingClientRect() || {
      top: 0,
      left: 0,
      width: window.innerWidth,
      height: window.innerHeight,
    }

    const activeRect = rects.length > 1 ? lastRect : firstRect
    const textCenterX = iframeRect.left + activeRect.left + activeRect.width / 2 - containerRect.left
    const textTopY = iframeRect.top + firstRect.top - containerRect.top
    const textBottomY = iframeRect.top + lastRect.bottom - containerRect.top

    // Toolbar dimensions (use measured or robust fallback)
    const tb = toolbarRef.current
    const toolbarWidth = tb?.offsetWidth || 340
    const toolbarHeight = tb?.offsetHeight || 44

    const pos = getClampedCoordinates({
      textCenterX,
      textTopY,
      textBottomY,
      containerWidth: containerRect.width,
      containerHeight: containerRect.height,
      toolbarWidth,
      toolbarHeight,
    })

    setSelectedText(text)
    setSelectionPosition({
      ...pos,
      rawCoords: { textCenterX, textTopY, textBottomY },
    })
    setShowSelectionBar(true)
  }, [])

  useEffect(() => {
    updateSelectionFromRangeRef.current = updateSelectionFromRange
  }, [updateSelectionFromRange])

  // Re-adjust toolbar position once measured to guarantee zero overflow
  useEffect(() => {
    if (showSelectionBar && toolbarRef.current && mainContainerRef.current) {
      const tb = toolbarRef.current
      const container = mainContainerRef.current
      const actualWidth = tb.offsetWidth
      const actualHeight = tb.offsetHeight
      const containerRect = container.getBoundingClientRect()

      setSelectionPosition((prev) => {
        if (!prev?.rawCoords) return prev
        const pos = getClampedCoordinates({
          textCenterX: prev.rawCoords.textCenterX,
          textTopY: prev.rawCoords.textTopY,
          textBottomY: prev.rawCoords.textBottomY,
          containerWidth: containerRect.width,
          containerHeight: containerRect.height,
          toolbarWidth: actualWidth,
          toolbarHeight: actualHeight,
        })

        if (
          Math.abs(pos.left - prev.left) > 1 ||
          Math.abs(pos.top - prev.top) > 1 ||
          Math.abs(pos.arrowX - prev.arrowX) > 1 ||
          pos.isFlipped !== prev.isFlipped
        ) {
          return {
            ...pos,
            rawCoords: prev.rawCoords,
          }
        }
        return prev
      })
    }
  }, [showSelectionBar, selectedText])

  // Clear selection popup on window resize
  useEffect(() => {
    const handleResize = () => {
      if (showSelectionBar) {
        setShowSelectionBar(false)
        setSelectionPosition(null)
      }
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [showSelectionBar])

  // Handle selection outside iframe (desktop only; mobile uses controlled long-press)
  const handleContainerMouseUp = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) return
    const sel = window.getSelection()
    const text = sel?.toString()?.trim()
    if (sel && text && text.length > 1 && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0)
      updateSelectionFromRange(range)
    }
  }

  // Save selected text as Quote
  const handleSaveAsQuote = async () => {
    if (!selectedText.trim()) return
    const textToSave = selectedText.trim()
    clearMobileSelection()

    await addQuote({
      bookId: currentBook.id,
      text: textToSave,
      page: currentPage,
      favorite: false,
    })

    showToast(`Quote saved (page ${currentPage})`)
    triggerAutoSave(progress, currentPage)
  }

  // Save selected text + user thought as Note
  const handleSaveNote = async () => {
    if (!noteInput.trim()) return
    const thought = noteInput.trim()
    const snippet = selectedText.trim()

    const fullNoteContent = snippet
      ? `${thought}\n\n— Quoted excerpt:\n“${snippet}”`
      : thought

    setNoteModalOpen(false)
    setNoteInput('')
    clearMobileSelection()

    await addNote({
      bookId: currentBook.id,
      text: fullNoteContent,
      page: currentPage,
      source: 'reader',
    })

    showToast(`Note saved (page ${currentPage})`)
    triggerAutoSave(progress, currentPage)
  }

  // File Upload handler for books with missing file
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setUploadError(null)
    setIsUploading(true)

    try {
      let resolvedFileUrl: string | null = null
      let resolvedFormat: 'epub' | 'pdf' = file.name.toLowerCase().endsWith('.pdf') ? 'pdf' : 'epub'

      const presignRes = await fetch('/api/upload/presign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'books',
          filename: file.name,
          sizeBytes: file.size,
          bookId: currentBook.id,
        }),
      })
      const presignData = await presignRes.json().catch(() => ({}))

      if (presignRes.ok && presignData.success && presignData.mode === 'presigned' && presignData.uploadUrl) {
        const putRes = await fetch(presignData.uploadUrl, {
          method: 'PUT',
          headers: presignData.requiredHeaders || { 'Content-Type': presignData.contentType },
          body: file,
        })
        if (!putRes.ok) {
          throw new Error('Error uploading file to cloud storage')
        }
        const confirmRes = await fetch('/api/upload/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: presignData.key, bookId: currentBook.id }),
        })
        const confirmData = await confirmRes.json().catch(() => ({}))
        if (!confirmRes.ok || !confirmData.success || !confirmData.fileUrl) {
          throw new Error(confirmData.message || 'Error confirming uploaded file')
        }
        resolvedFileUrl = confirmData.fileUrl
        if (presignData.format === 'pdf' || presignData.format === 'epub') {
          resolvedFormat = presignData.format
        }
      } else {
        const formData = new FormData()
        formData.append('file', file)
        formData.append('bookId', currentBook.id)

        const res = await fetch('/api/upload', {
          method: 'POST',
          body: formData,
        })

        const uploadData = await res.json()
        if (!res.ok || !uploadData.success) {
          throw new Error(uploadData.message || 'Error uploading file')
        }
        resolvedFileUrl = uploadData.fileUrl
        if (uploadData.format === 'pdf' || uploadData.format === 'epub') {
          resolvedFormat = uploadData.format
        }
      }

      if (resolvedFileUrl) {
        await updateBook(currentBook.id, {
          fileUrl: resolvedFileUrl,
          filePath: resolvedFileUrl,
          format: resolvedFormat,
        })
      }
    } catch (err: any) {
      console.error(err)
      setUploadError(err.message || 'Error uploading book file')
    } finally {
      setIsUploading(false)
    }
  }

  // Load EPUB safely and navigate directly to saved location
  useEffect(() => {
    if (!open || !activeFileUrl || !isEpub) return

    let isMounted = true
    let resizeObserver: ResizeObserver | null = null
    let removeResizeListeners: (() => void) | null = null
    const docCleanups: Array<() => void> = []
    const boundDocs = new WeakSet<Document>()
    setEpubLoading(true)
    setEpubError(null)

    const initEpub = async () => {
      try {
        const epubModule = await import('epubjs')
        const ePub =
          typeof epubModule.default === 'function'
            ? epubModule.default
            : (epubModule as any).default?.default || epubModule

        if (!isMounted || !viewerRef.current) return

        // Clean previous
        if (epubRenditionRef.current) {
          try {
            epubRenditionRef.current.destroy()
          } catch {}
          epubRenditionRef.current = null
        }
        if (epubBookRef.current) {
          try {
            epubBookRef.current.destroy()
          } catch {}
          epubBookRef.current = null
        }
        if (viewerRef.current) {
          viewerRef.current.innerHTML = ''
        }

        // Load ArrayBuffer via Local-First 2+2 IndexedDB EPUB cache (deduplicated & offline-capable)
        let epubBook: any
        try {
          const { buffer: arrayBuffer } = await loadBookBinaryWithCache({
            bookId: currentBook.id,
            fileUrl: activeFileUrl,
            usuario: currentUser?.usuario || currentBook.usuario || null,
            defaultBookKey:
              (currentBook as Book & { defaultBookKey?: string | null }).defaultBookKey || null,
          })
          epubBook = ePub(arrayBuffer)
        } catch (loadErr) {
          if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            throw new Error(
              "This book isn't downloaded for offline reading. Connect to the internet to open it."
            )
          }
          if (loadErr instanceof Error && loadErr.message.includes('integrity')) {
            throw loadErr
          }
          epubBook = ePub(activeFileUrl)
        }

        if (!isMounted || !viewerRef.current) return
        epubBookRef.current = epubBook

        const containerWidth = viewerRef.current.clientWidth || undefined
        const containerHeight = viewerRef.current.clientHeight || undefined
        const initialIsMobile = typeof window !== 'undefined' && window.innerWidth < 768

        const rendition = epubBook.renderTo(viewerRef.current, {
          width: containerWidth || '100%',
          height: containerHeight || '100%',
          flow: 'paginated',
          manager: 'default',
          spread: initialIsMobile ? 'none' : 'auto',
          minSpreadWidth: 860,
        })
        epubRenditionRef.current = rendition

        try {
          rendition.spread(initialIsMobile ? 'none' : 'auto', 860)
        } catch {}

        // Re-calculate layout columns & single/double spread dynamically on container resize
        let lastWidth = containerWidth || 0
        let lastHeight = containerHeight || 0
        let lastIsMobile = initialIsMobile

        const handleResize = (w: number, h: number) => {
          if (!isMounted || !epubRenditionRef.current) return
          const nowIsMobile = typeof window !== 'undefined' && window.innerWidth < 768
          const crossedBreakpoint = nowIsMobile !== lastIsMobile
          if (w > 50 && h > 50 && (w !== lastWidth || h !== lastHeight || crossedBreakpoint)) {
            lastWidth = w
            lastHeight = h
            lastIsMobile = nowIsMobile
            try {
              if (crossedBreakpoint) {
                epubRenditionRef.current.spread(nowIsMobile ? 'none' : 'auto', 860)
              }
              epubRenditionRef.current.resize(w, h)
              applyThemeToRendition(themeRef.current)
            } catch (e) {
              console.warn('Rendition resize error:', e)
            }
          }
        }

        if (typeof ResizeObserver !== 'undefined' && viewerRef.current) {
          resizeObserver = new ResizeObserver((entries) => {
            for (const entry of entries) {
              const rect = entry.contentRect
              handleResize(Math.floor(rect.width), Math.floor(rect.height))
            }
          })
          resizeObserver.observe(viewerRef.current)
        }

        const handleWindowResize = () => {
          if (viewerRef.current) {
            handleResize(viewerRef.current.clientWidth, viewerRef.current.clientHeight)
          }
        }
        window.addEventListener('resize', handleWindowResize)
        window.addEventListener('orientationchange', handleWindowResize)
        removeResizeListeners = () => {
          window.removeEventListener('resize', handleWindowResize)
          window.removeEventListener('orientationchange', handleWindowResize)
        }

        // Apply clean theme colors in epub.js
        rendition.themes.register('light', {
          'html, body': { background: '#ffffff', color: '#14171a', 'font-family': 'Georgia, serif' },
        })
        rendition.themes.register('sepia', {
          'html, body': { background: '#fbf0d9', color: '#5f4b32', 'font-family': 'Georgia, serif' },
        })
        rendition.themes.register('dark', {
          'html, body': { background: '#18181b', color: '#f4f4f5', 'font-family': 'Georgia, serif' },
        })

        applyThemeToRendition(themeRef.current)
        rendition.themes.fontSize(`${fontSize}%`)

        // Centralized iframe event listeners (prevents duplicate rendition + doc firing and cleans up cleanly)
        rendition.hooks.content.register((contents: any) => {
          applyThemeToRendition(themeRef.current)
          const doc = contents.document as Document | undefined
          if (!doc || boundDocs.has(doc)) return
          boundDocs.add(doc)

          const getIframeEl = () =>
            (doc.defaultView?.frameElement as HTMLElement | null) ||
            (viewerRef.current?.querySelector('iframe') as HTMLElement | null)

          const toContainerCoords = (rawX: number, rawY: number) => {
            const iframeEl = getIframeEl()
            const iframeRect = iframeEl?.getBoundingClientRect()
            const containerRect = mainContainerRef.current?.getBoundingClientRect()
            if (iframeRect && containerRect) {
              return {
                x: iframeRect.left + rawX - containerRect.left,
                y: iframeRect.top + rawY - containerRect.top,
                iframeEl,
              }
            }
            return { x: rawX, y: rawY, iframeEl }
          }

          const handleMouseUp = () => {
            if (!isMounted) return
            // Desktop mouse selection only; mobile uses controlled long-press
            if (typeof window !== 'undefined' && window.innerWidth < 768) return
            recordActivityRef.current?.()
            const win = contents.window
            const sel = win?.getSelection()
            if (sel && sel.rangeCount > 0 && sel.toString()?.trim()?.length > 1) {
              const range = sel.getRangeAt(0)
              updateSelectionFromRangeRef.current?.(range, getIframeEl())
            }
          }

          const handleMouseDown = () => {
            if (!isMounted) return
            if (typeof window !== 'undefined' && window.innerWidth < 768) return
            recordActivityRef.current?.()
            const win = contents.window
            const sel = win?.getSelection()
            if (!sel || sel.isCollapsed) {
              setShowSelectionBar(false)
              setSelectionPosition(null)
            }
          }

          const handleContextMenu = (e: Event) => {
            if (typeof window !== 'undefined' && window.innerWidth < 768) {
              e.preventDefault()
            }
          }

          const handleSelectionChange = () => {
            if (!isMounted) return
            if (typeof window !== 'undefined' && window.innerWidth < 768 && !isMobileSelectingRef.current) {
              return
            }
            const win = contents.window
            const sel = win?.getSelection()
            if (sel && sel.rangeCount > 0 && sel.toString()?.trim()?.length > 0) {
              const range = sel.getRangeAt(0)
              updateSelectionFromRangeRef.current?.(range, getIframeEl())
            }
          }

          const handleTouchStart = (e: TouchEvent) => {
            if (!isMounted) return
            if (e.touches.length !== 1) {
              touchEndRef.current?.(0, undefined, true)
              return
            }
            const t = e.touches[0]
            const { x, y, iframeEl } = toContainerCoords(t.clientX, t.clientY)
            const sel = contents.window?.getSelection()
            const hasSel = !!(sel && sel.toString()?.trim()?.length > 0)
            touchStartRef.current?.(x, y, {
              hasSelection: hasSel,
              rawX: t.clientX,
              rawY: t.clientY,
              doc,
              iframeEl,
            })
          }

          const handleTouchMove = (e: TouchEvent) => {
            if (!isMounted) return
            if (!e.touches || !e.touches[0]) return
            const t = e.touches[0]
            const { x, y } = toContainerCoords(t.clientX, t.clientY)
            touchMoveRef.current?.(x, y, () => {
              if (e.cancelable) e.preventDefault()
            })
          }

          const handleTouchEnd = (e: TouchEvent) => {
            if (!isMounted) return
            const t = e.changedTouches?.[0]
            if (!t) {
              touchEndRef.current?.(0, undefined, true)
              return
            }
            const { x, y } = toContainerCoords(t.clientX, t.clientY)
            touchEndRef.current?.(x, y)
          }

          const handleTouchCancel = () => {
            if (!isMounted) return
            touchEndRef.current?.(0, undefined, true)
          }

          doc.addEventListener('mouseup', handleMouseUp)
          doc.addEventListener('mousedown', handleMouseDown)
          doc.addEventListener('contextmenu', handleContextMenu)
          doc.addEventListener('selectionchange', handleSelectionChange)
          doc.addEventListener('touchstart', handleTouchStart, { passive: true })
          doc.addEventListener('touchmove', handleTouchMove, { passive: false })
          doc.addEventListener('touchend', handleTouchEnd, { passive: true })
          doc.addEventListener('touchcancel', handleTouchCancel, { passive: true })

          docCleanups.push(() => {
            try {
              doc.removeEventListener('mouseup', handleMouseUp)
              doc.removeEventListener('mousedown', handleMouseDown)
              doc.removeEventListener('contextmenu', handleContextMenu)
              doc.removeEventListener('selectionchange', handleSelectionChange)
              doc.removeEventListener('touchstart', handleTouchStart)
              doc.removeEventListener('touchmove', handleTouchMove)
              doc.removeEventListener('touchend', handleTouchEnd)
              doc.removeEventListener('touchcancel', handleTouchCancel)
            } catch {}
          })
        })

        // Also re-apply theme on rendered event
        rendition.on('rendered', () => {
          if (!isMounted) return
          applyThemeToRendition(themeRef.current)
        })

        // Desktop fallback for epub.js selected event (mobile uses controlled long-press)
        rendition.on('selected', (_cfiRange: string, contents: any) => {
          if (!isMounted) return
          if (typeof window !== 'undefined' && window.innerWidth < 768 && !isMobileSelectingRef.current) {
            return
          }
          const sel = contents?.window?.getSelection()
          if (sel && sel.rangeCount > 0 && sel.toString()?.trim()?.length > 1) {
            const range = sel.getRangeAt(0)
            const iframeEl = contents.document?.defaultView?.frameElement || viewerRef.current?.querySelector('iframe')
            updateSelectionFromRangeRef.current?.(range, iframeEl)
          }
        })

        // Clear selection popup when clicking outside selection (desktop)
        rendition.on('click', () => {
          if (!isMounted) return
          if (typeof window !== 'undefined' && window.innerWidth < 768) return
          setShowSelectionBar(false)
          setSelectionPosition(null)
        })

        // Determine saved location and page
        const savedProg = currentBook.progress || 0
        const savedPage =
          currentBook.pages > 0 && savedProg > 0
            ? Math.max(1, Math.round((currentBook.pages * savedProg) / 100))
            : 1

        setCurrentPage(savedPage)
        setProgress(savedProg)

        const savedCfi =
          currentBook.lastCfi ||
          (typeof window !== 'undefined'
            ? localStorage.getItem(`epub_cfi_${currentBook.id}`)
            : null)

        await epubBook.ready

        let targetLocation: string | undefined = undefined

        if (savedCfi) {
          targetLocation = savedCfi
        } else if (savedProg > 0 && savedProg < 100) {
          try {
            await epubBook.locations.generate(600)
            const cfi = epubBook.locations.cfiFromPercentage(savedProg / 100)
            if (cfi) {
              targetLocation = cfi
            }
          } catch (e) {
            console.warn('Locations generation fallback:', e)
          }

          if (!targetLocation && epubBook.spine?.items?.length) {
            const spineIndex = Math.min(
              epubBook.spine.items.length - 1,
              Math.max(0, Math.floor(epubBook.spine.items.length * (savedProg / 100)))
            )
            targetLocation = epubBook.spine.items[spineIndex].href
          }
        }

        // Display directly at saved page
        await rendition.display(targetLocation)

        if (!isMounted) return
        setEpubLoading(false)

        // Ensure background locations generation
        if (!epubBook.locations || !epubBook.locations.length || !epubBook.locations.length()) {
          epubBook.locations.generate(600).catch(() => {})
        }

        // Track relocation and auto-save without wiping saved page on first load
        let hasInitialized = false

        rendition.on('relocated', (location: any) => {
          if (!isMounted) return
          recordActivityRef.current?.()
          applyThemeToRendition(themeRef.current)
          if (location && location.start) {
            const totalSpineItems = epubBook.spine?.items?.length || 0
            const boundary = computeEpubBoundaryState(location, totalSpineItems)
            setEpubBoundary({ atStart: boundary.atStart, atEnd: boundary.atEnd })

            if (location.start.cfi && typeof window !== 'undefined') {
              try {
                localStorage.setItem(`epub_cfi_${currentBook.id}`, location.start.cfi)
              } catch {}
            }

            let pct: number | null = null
            if (
              typeof location.start.percentage === 'number' &&
              !isNaN(location.start.percentage) &&
              location.start.percentage > 0
            ) {
              pct = location.start.percentage
            } else if (
              epubBook.locations &&
              typeof epubBook.locations.length === 'function' &&
              epubBook.locations.length() > 0
            ) {
              const p = epubBook.locations.percentageFromCfi(location.start.cfi)
              if (typeof p === 'number' && !isNaN(p) && p > 0) {
                pct = p
              }
            } else if (epubBook.spine?.items?.length && location.start.index !== undefined) {
              pct = location.start.index / epubBook.spine.items.length
            }

            // Guard against resetting to page 1 on first relocation
            if (!hasInitialized) {
              hasInitialized = true
              trackerRef.current.recordNavigation({
                page: savedPage,
                locationKey: location.start.cfi || null,
                cfi: location.start.cfi || null,
                progress: savedProg,
                direction: 'initial',
              })
              if ((pct === null || pct === 0) && savedProg > 0) {
                setCurrentPage(savedPage)
                setProgress(savedProg)
                return
              }
            }

            if (pct !== null && !isNaN(pct) && pct >= 0) {
              const progPercent = Math.min(100, Math.max(0, Math.round(pct * 100)))
              const calculatedPage =
                currentBook.pages > 0
                  ? Math.max(1, Math.round((currentBook.pages * progPercent) / 100))
                  : Math.max(1, currentPageRef.current)

              setProgress(progPercent)
              setCurrentPage(calculatedPage)

              const navDir = lastNavDirectionRef.current
              lastNavDirectionRef.current = undefined
              const navRes = trackerRef.current.recordNavigation({
                page: calculatedPage,
                locationKey: location.start.cfi || String(calculatedPage),
                cfi: location.start.cfi || null,
                progress: progPercent,
                direction: navDir,
              })
              if (navRes.countedNewPage) {
                flushReadingSessionRef.current?.({ isFinal: false })
              }

              triggerAutoSave(progPercent, calculatedPage, location.start.cfi || null)

              // Refresh TTS segments only if TTS is actively running or paused within an open session
              if (
                ttsOpenRef.current &&
                (ttsRef.current.status === 'playing' || ttsRef.current.status === 'paused') &&
                !isPageTransitioningRef.current
              ) {
                setTimeout(() => {
                  if (
                    isMounted &&
                    ttsOpenRef.current &&
                    (ttsRef.current.status === 'playing' || ttsRef.current.status === 'paused')
                  ) {
                    refreshTtsSegmentsRef.current?.()
                  }
                }, 180)
              }
            } else if (location.start.cfi) {
              const navDir = lastNavDirectionRef.current
              lastNavDirectionRef.current = undefined
              const navRes = trackerRef.current.recordNavigation({
                page: currentPageRef.current,
                locationKey: location.start.cfi,
                cfi: location.start.cfi,
                progress: currentBook.progress || 0,
                direction: navDir,
              })
              if (navRes.countedNewPage) {
                flushReadingSessionRef.current?.({ isFinal: false })
              }
              triggerAutoSave(currentBook.progress || 0, currentPageRef.current, location.start.cfi)
            }
          }
        })
      } catch (err: any) {
        console.error('EPUB render error:', err)
        if (isMounted) {
          const msg = err instanceof Error ? err.message : ''
          const isExplicitOfflineOrIntegrity =
            msg.includes("isn't downloaded for offline reading") ||
            msg.includes('integrity verification')
          if (!isExplicitOfflineOrIntegrity) {
            emitEpubCacheEvent('parse_failed', 'personal')
          }
          setEpubError(
            isExplicitOfflineOrIntegrity
              ? msg
              : 'Could not display the EPUB directly in this browser. You can download it or track your reading manually.'
          )
          setEpubLoading(false)
        }
      }
    }

    const timer = setTimeout(() => {
      initEpub()
    }, 100)

    return () => {
      isMounted = false
      clearTimeout(timer)
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current)
        longPressTimerRef.current = null
      }
      docCleanups.forEach((cleanup) => cleanup())
      docCleanups.length = 0
      if (resizeObserver) {
        resizeObserver.disconnect()
      }
      if (removeResizeListeners) {
        removeResizeListeners()
      }
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current)
        autoSaveTimerRef.current = null
      }
      if (pendingProgressSaveRef.current) {
        const pending = pendingProgressSaveRef.current
        pendingProgressSaveRef.current = null
        updateBook(pending.bookId, pending.updates)
      }
      if (epubRenditionRef.current) {
        try {
          epubRenditionRef.current.destroy()
        } catch {}
        epubRenditionRef.current = null
      }
      if (epubBookRef.current) {
        try {
          epubBookRef.current.destroy()
        } catch {}
        epubBookRef.current = null
      }
    }
    // Intentionally scoped to file/book lifecycle; theme and fontSize updates are handled in the effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeFileUrl, isEpub, currentBook.id])

  // Update EPUB theme & font size
  useEffect(() => {
    applyThemeToRendition(theme)
    if (epubRenditionRef.current) {
      try {
        epubRenditionRef.current.themes.fontSize(`${fontSize}%`)
      } catch {}
    }
  }, [theme, fontSize, applyThemeToRendition])

  // Keyboard navigation
  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      recordUserActivity()

      // When inactivity validation modal is open, ignore general reader shortcuts
      if (inactivityModalOpen) {
        return
      }

      // Don't intercept arrow keys if user is typing in inputs or textareas
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        if (e.key === 'Escape') {
          setJumpInputOpen(false)
        }
        return
      }

      if (e.key === 'ArrowRight') {
        triggerPageTurn('next')
      } else if (e.key === 'ArrowLeft') {
        triggerPageTurn('prev')
      } else if (e.key === 'f' || e.key === 'F') {
        if (!noteModalOpen && !notesDrawerOpen) {
          setIsImmersive((prev) => !prev)
        }
      } else if (e.key === 'Escape') {
        if (isImmersive) {
          setIsImmersive(false)
        } else if (settingsOpen) {
          setSettingsOpen(false)
        } else if (jumpInputOpen) {
          setJumpInputOpen(false)
        } else if (noteModalOpen) {
          setNoteModalOpen(false)
        } else if (notesDrawerOpen) {
          setNotesDrawerOpen(false)
        } else {
          handleModalClose()
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, triggerPageTurn, isImmersive, settingsOpen, jumpInputOpen, noteModalOpen, notesDrawerOpen, handleModalClose, recordUserActivity, inactivityModalOpen])

  if (!open) return null

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-md flex items-center justify-center p-0 sm:p-4">
        <motion.div
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.98 }}
          transition={{ duration: 0.2 }}
          className={`w-full h-full max-h-[100dvh] rounded-none sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden relative transition-all duration-300 ${
            isImmersive
              ? 'max-w-none max-h-none sm:max-h-full sm:rounded-none'
              : 'max-w-6xl sm:max-h-[94vh]'
          } ${
            theme === 'dark'
              ? 'bg-zinc-900 text-zinc-100'
              : theme === 'sepia'
              ? 'bg-[#fbf0d9] text-[#5f4b32]'
              : 'bg-white text-gray-900'
          }`}
        >
          {/* MOBILE MINIMAL OVERLAY HEADER (< md): Toggles smoothly on center tap without layout shift */}
          {!isImmersive && (
            <header
              style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top, 0px))' }}
              className={`md:hidden absolute top-0 inset-x-0 px-4 pb-2.5 border-b flex items-center justify-between gap-3 z-30 transition-all duration-200 ease-out ${
                mobileControlsVisible
                  ? 'translate-y-0 opacity-100'
                  : '-translate-y-full opacity-0 pointer-events-none'
              } ${
                theme === 'dark'
                  ? 'bg-zinc-950/92 border-zinc-800 text-zinc-100'
                  : theme === 'sepia'
                  ? 'bg-[#f4e4c2]/94 border-[#ecd9b5] text-[#5f4b32]'
                  : 'bg-[#FBF9F7]/95 border-[#EAE4DE] text-[#38312B]'
              } backdrop-blur-md`}
            >
              <div className="min-w-0 flex-1">
                <h3 className="font-serif text-[16px] font-semibold truncate leading-snug">
                  {currentBook.title}
                </h3>
                <p
                  className={`text-[12.5px] truncate leading-tight mt-0.5 ${
                    theme === 'dark'
                      ? 'text-zinc-400'
                      : theme === 'sepia'
                      ? 'text-[#7c6548]'
                      : 'text-[#81766D]'
                  }`}
                >
                  {currentBook.author}
                </p>
              </div>
              <button
                type="button"
                onClick={handleModalClose}
                aria-label="Close reader"
                className={`min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-xl transition cursor-pointer shrink-0 ${
                  theme === 'dark'
                    ? 'text-zinc-400 active:bg-white/10 active:text-white'
                    : theme === 'sepia'
                    ? 'text-[#7c6548] active:bg-black/5'
                    : 'text-[#81766D] active:bg-[#EFE9E2] active:text-[#38312B]'
                }`}
                title="Close reader (Esc)"
              >
                <X size={20} />
              </button>
            </header>
          )}

          {/* DESKTOP HEADER (>= md) — Preserved */}
          {!isImmersive && (
            <header
              style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top, 0px))' }}
              className={`hidden md:flex px-6 py-2.5 border-b items-center justify-between gap-3 z-30 transition-colors shrink-0 ${
                theme === 'dark'
                  ? 'bg-zinc-950/80 border-zinc-800'
                  : theme === 'sepia'
                  ? 'bg-[#f4e4c2]/80 border-[#ecd9b5]'
                  : 'bg-white border-neutral-100 shadow-2xs'
              } backdrop-blur-md`}
            >
              {/* Left: Book info */}
              <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
                <button
                  onClick={handleModalClose}
                  aria-label="Close reader"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer text-neutral-600 hover:text-neutral-900 shrink-0 -ml-1"
                  title="Close reader (Esc)"
                >
                  <X size={20} />
                </button>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-bold truncate leading-tight">
                    {currentBook.title}
                  </h3>
                  <p className="text-xs opacity-65 truncate">
                    {currentBook.author}
                  </p>
                </div>
              </div>

              {/* Center: Discreet Reading Info Pill */}
              <div className="hidden md:flex items-center gap-2 px-3 py-1 rounded-full bg-neutral-100 border border-neutral-200/80 text-[11px] font-medium text-neutral-600 shrink-0">
                <span>Page {currentPage} of {totalPages}</span>
                <span className="opacity-40">•</span>
                <span
                  className="font-mono text-neutral-800 flex items-center gap-1 font-semibold"
                  title={inactivityModalOpen ? 'Paused due to inactivity' : 'Automatic reading timer'}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      inactivityModalOpen ? 'bg-neutral-400' : 'bg-emerald-500 animate-pulse'
                    }`}
                  />
                  {formatTime(secondsRead)}
                </span>
              </div>

              {/* Right: Consolidated Controls (Listen TTS, Aa Settings, Notes & Quotes, Immersive Mode) */}
              <div className="flex items-center gap-1 sm:gap-2 shrink-0 relative">
                {/* TTS Audio Player Trigger Button */}
                <button
                  onClick={toggleTTS}
                  className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border cursor-pointer ${
                    ttsOpen || tts.status === 'playing'
                      ? 'bg-indigo-600 hover:bg-indigo-700 text-white border-indigo-600 shadow-sm'
                      : 'bg-white hover:bg-neutral-50 text-neutral-800 border-neutral-200/90 hover:border-neutral-300 shadow-2xs'
                  }`}
                  title="Listen to book aloud (Text-to-Speech)"
                  aria-label="Listen to book"
                >
                  <Volume2
                    size={14}
                    className={tts.status === 'playing' ? 'animate-pulse text-white' : 'text-neutral-700'}
                  />
                  <span className="hidden sm:inline">
                    {tts.status === 'playing' ? 'Listening' : 'Listen'}
                  </span>
                </button>

                {/* Aa Settings Popover */}
                <div className="relative" ref={settingsRef}>
                  <button
                    onClick={() => setSettingsOpen(!settingsOpen)}
                    className={`flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border cursor-pointer ${
                      settingsOpen
                        ? 'bg-neutral-900 text-white border-neutral-900 shadow-sm'
                        : 'bg-white hover:bg-neutral-50 text-neutral-800 border-neutral-200/90 hover:border-neutral-300 shadow-2xs'
                    }`}
                    title="Reading settings (Theme, font, timer)"
                  >
                    <span
                      className={`font-serif font-bold text-xs tracking-tight px-1 py-0.5 rounded transition ${
                        settingsOpen
                          ? 'bg-neutral-800 text-white border border-white/20'
                          : 'bg-neutral-100 text-neutral-900 border border-neutral-200/70'
                      }`}
                    >
                      Aa
                    </span>
                    <span className="text-[11px] font-medium hidden sm:inline">Settings</span>
                  </button>

                  {/* Aa Settings Dropdown Menu */}
                  <AnimatePresence>
                    {settingsOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: 6, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 6, scale: 0.96 }}
                        transition={{ duration: 0.15, ease: 'easeOut' }}
                        className="fixed sm:absolute top-14 sm:top-full mt-2 left-3 right-3 sm:left-auto sm:right-0 max-w-sm sm:w-72 sm:max-w-[calc(100vw-1.5rem)] mx-auto sm:mx-0 bg-white dark:bg-zinc-900 border border-neutral-200/90 dark:border-zinc-800 rounded-2xl shadow-2xl p-4 z-50 space-y-4 text-neutral-800 dark:text-neutral-100 ring-1 ring-black/5"
                      >
                        {/* Theme */}
                        <div>
                          <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider block mb-2">Visual theme</span>
                          <div className="grid grid-cols-3 gap-1.5">
                            <button
                              onClick={() => setTheme('light')}
                              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                                theme === 'light'
                                  ? 'bg-neutral-900 text-white border-neutral-900 shadow-2xs'
                                  : 'bg-white hover:bg-neutral-50 text-neutral-700 border-neutral-200'
                              }`}
                            >
                              <Sun size={13} />
                              <span>Light</span>
                            </button>
                            <button
                              onClick={() => setTheme('sepia')}
                              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                                theme === 'sepia'
                                  ? 'bg-[#5f4b32] text-[#fbf0d9] border-[#5f4b32] shadow-2xs'
                                  : 'bg-[#fbf0d9] hover:bg-[#f4e4c2] text-[#5f4b32] border-[#ecd9b5]'
                              }`}
                            >
                              <BookOpen size={13} />
                              <span>Sepia</span>
                            </button>
                            <button
                              onClick={() => setTheme('dark')}
                              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                                theme === 'dark'
                                  ? 'bg-zinc-100 text-zinc-900 border-zinc-100 shadow-2xs'
                                  : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border-zinc-700'
                              }`}
                            >
                              <Moon size={13} />
                              <span>Dark</span>
                            </button>
                          </div>
                        </div>

                        {/* Font size (EPUB) */}
                        {isEpub && (
                          <div>
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">Font size</span>
                              <span className="text-xs font-mono font-bold text-neutral-600 dark:text-neutral-300">{fontSize}%</span>
                            </div>
                            <div className="flex items-center gap-1.5 bg-neutral-100/90 dark:bg-zinc-800 p-1 rounded-xl">
                              <button
                                onClick={() => setFontSize((s) => Math.max(70, s - 10))}
                                className="flex-1 py-1.5 rounded-lg hover:bg-white dark:hover:bg-zinc-700 transition flex items-center justify-center gap-1 text-xs font-bold cursor-pointer"
                              >
                                <ZoomOut size={13} />
                                <span>A-</span>
                              </button>
                              <button
                                onClick={() => setFontSize(100)}
                                className="px-2 py-1.5 text-[11px] font-semibold text-neutral-500 hover:text-neutral-900 cursor-pointer"
                              >
                                Reset
                              </button>
                              <button
                                onClick={() => setFontSize((s) => Math.min(180, s + 10))}
                                className="flex-1 py-1.5 rounded-lg hover:bg-white dark:hover:bg-zinc-700 transition flex items-center justify-center gap-1 text-xs font-bold cursor-pointer"
                              >
                                <ZoomIn size={13} />
                                <span>A+</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Reading Session (Automatic) */}
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                              Reading time
                            </span>
                            <span className="text-xs font-mono font-bold text-neutral-900 dark:text-white flex items-center gap-1.5">
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  inactivityModalOpen
                                    ? 'bg-neutral-400'
                                    : 'bg-emerald-500 animate-pulse'
                                }`}
                              />
                              {formatTime(secondsRead)}
                            </span>
                          </div>
                          <p className="text-[11px] text-neutral-500 dark:text-zinc-400">
                            Tracked automatically while reading or listening.
                          </p>
                        </div>

                        {/* Sync status */}
                        <div className="pt-2 border-t border-neutral-100 dark:border-zinc-800 flex items-center justify-between text-[11px] text-neutral-500">
                          <span>Sync</span>
                          {saveStatus === 'saving' ? (
                            <span className="flex items-center gap-1 text-indigo-500 font-medium">
                              <Loader2 size={11} className="animate-spin" /> Saving...
                            </span>
                          ) : saveStatus === 'saved' ? (
                            <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                              <Check size={11} /> Saved
                            </span>
                          ) : (
                            <span className="flex items-center gap-1 opacity-70">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Auto-save
                            </span>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Notes & Quotes Drawer Button */}
                <button
                  onClick={() => setNotesDrawerOpen(true)}
                  className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-xl text-xs font-semibold bg-white hover:bg-neutral-50 text-neutral-800 border border-neutral-200/90 hover:border-neutral-300 shadow-2xs transition-all cursor-pointer"
                  title="View notes and quotes for this book"
                >
                  <QuoteIcon size={13} className="text-neutral-700" />
                  <span className="hidden md:inline">Notes</span>
                  {bookQuotes.length + bookNotes.length > 0 && (
                    <span className="text-[9px] sm:text-[10px] bg-neutral-100 text-neutral-800 border border-neutral-200 px-1 sm:px-1.5 py-0.2 rounded-full font-bold">
                      {bookQuotes.length + bookNotes.length}
                    </span>
                  )}
                </button>

                {/* Immersive / Zen Mode Toggle */}
                <button
                  onClick={() => setIsImmersive(true)}
                  className="p-1.5 rounded-xl text-neutral-700 hover:text-neutral-900 bg-white hover:bg-neutral-50 border border-neutral-200/90 hover:border-neutral-300 shadow-2xs transition-all cursor-pointer"
                  title="Fullscreen immersive mode (F)"
                >
                  <Maximize2 size={15} />
                </button>
              </div>
            </header>
          )}

          {/* Toast Notification */}
          <AnimatePresence>
            {toastMsg && (
              <motion.div
                initial={{ opacity: 0, y: -20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="absolute top-16 left-1/2 -translate-x-1/2 z-50 bg-neutral-900 text-white text-xs px-4 py-2 rounded-xl shadow-xl border border-white/10 flex items-center gap-2"
              >
                <Sparkles size={14} className="text-neutral-300" />
                <span>{toastMsg}</span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Reader Body */}
          <main
            ref={mainContainerRef}
            onMouseDown={recordUserActivity}
            onMouseUp={handleContainerMouseUp}
            onTouchStart={(e) => {
              if (isEpub) return
              if (e.touches && e.touches[0]) {
                const sel = window.getSelection()
                const hasSel = !!(sel && sel.toString()?.trim()?.length > 1)
                const rect = mainContainerRef.current?.getBoundingClientRect()
                const x = rect ? e.touches[0].clientX - rect.left : e.touches[0].clientX
                const y = rect ? e.touches[0].clientY - rect.top : e.touches[0].clientY
                onTouchStartGeneral(x, y, { hasSelection: hasSel })
              }
            }}
            onTouchMove={(e) => {
              if (isEpub) return
              if (e.touches && e.touches[0]) {
                const rect = mainContainerRef.current?.getBoundingClientRect()
                const x = rect ? e.touches[0].clientX - rect.left : e.touches[0].clientX
                const y = rect ? e.touches[0].clientY - rect.top : e.touches[0].clientY
                onTouchMoveGeneral(x, y)
              }
            }}
            onTouchEnd={(e) => {
              if (isEpub) return
              const t = e.changedTouches?.[0]
              if (!t) {
                onTouchEndGeneral(0, undefined, true)
                return
              }
              const rect = mainContainerRef.current?.getBoundingClientRect()
              const x = rect ? t.clientX - rect.left : t.clientX
              const y = rect ? t.clientY - rect.top : t.clientY
              onTouchEndGeneral(x, y)
            }}
            onTouchCancel={() => {
              if (isEpub) return
              onTouchEndGeneral(0, undefined, true)
            }}
            className={`flex-1 min-h-0 w-full relative flex flex-col overflow-hidden select-text transition-colors duration-200 touch-none ${
              theme === 'dark'
                ? 'bg-zinc-900 text-zinc-100'
                : theme === 'sepia'
                ? 'bg-[#fbf0d9] text-[#5f4b32]'
                : 'bg-white text-gray-900'
            }`}
          >
            {/* Main Reading Canvas */}
            <div className="relative w-full h-full flex-1 min-h-0 flex flex-col overflow-hidden select-text">
              {/* If NO file is attached or physical format */}
              {!activeFileUrl ? (
                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center overflow-y-auto">
                  <div className="w-16 h-16 rounded-2xl bg-black/5 dark:bg-white/5 flex items-center justify-center mb-4">
                    <BookOpen size={28} className="opacity-65 stroke-[1.5]" aria-hidden="true" />
                  </div>
                  <h3 className="text-xl font-bold mb-1">Reading &amp; Tracking Mode</h3>
                  <p className="text-sm opacity-70 max-w-md mb-6 leading-relaxed">
                    This book has no digital file attached. You can still log reading sessions,
                    quotes, and notes while reading your print copy.
                  </p>

                  <div className="bg-black/5 dark:bg-white/5 p-5 rounded-2xl max-w-sm w-full border border-black/10 dark:border-white/10 text-center">
                    <p className="text-xs font-semibold mb-2">Have an EPUB or PDF file?</p>
                    <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 bg-gray-900 text-white dark:bg-white dark:text-gray-900 rounded-xl text-xs font-medium hover:opacity-90 transition">
                      <Upload size={14} />
                      <span>{isUploading ? 'Uploading...' : 'Attach digital file'}</span>
                      <input
                        type="file"
                        accept=".epub,.pdf"
                        className="hidden"
                        onChange={handleFileUpload}
                        disabled={isUploading}
                      />
                    </label>
                    {uploadError && (
                      <p className="text-xs text-rose-500 mt-2 bg-rose-50 dark:bg-rose-950/30 px-3 py-1 rounded-lg">
                        {uploadError}
                      </p>
                    )}
                  </div>
                </div>
              ) : isEpub ? (
                /* EPUB View */
                <div
                  className={`flex-1 min-h-0 relative w-full h-full flex flex-col overflow-hidden transition-colors duration-200 ${
                    theme === 'dark'
                      ? 'bg-zinc-900 text-zinc-100'
                      : theme === 'sepia'
                      ? 'bg-[#fbf0d9] text-[#5f4b32]'
                      : 'bg-white text-gray-900'
                  }`}
                >
                  {epubLoading && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-inherit z-20">
                      <div className="w-8 h-8 border-2 border-current border-t-transparent rounded-full animate-spin mb-3" />
                      <p className="text-xs opacity-70 font-medium">Loading book at page {currentPage}...</p>
                    </div>
                  )}

                  {epubError ? (
                    <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
                      <p className="text-sm opacity-80 mb-4">{epubError}</p>
                      <a
                        href={activeFileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-4 py-2 rounded-xl bg-gray-900 text-white dark:bg-white dark:text-gray-900 text-xs font-semibold"
                      >
                        Download or open file directly
                      </a>
                    </div>
                  ) : (
                    <div className="w-full h-full flex-1 min-h-0 flex flex-col overflow-hidden">
                      <div
                        ref={viewerRef}
                        className={`w-full h-full flex-1 min-h-0 max-w-5xl mx-auto px-0 md:px-8 overflow-hidden select-text transition-colors duration-200 ${
                          theme === 'dark'
                            ? 'bg-zinc-900 text-zinc-100'
                            : theme === 'sepia'
                            ? 'bg-[#fbf0d9] text-[#5f4b32]'
                            : 'bg-white text-gray-900'
                        }`}
                      />
                    </div>
                  )}
                </div>
              ) : isPdf ? (
                /* PDF View */
                <div className="flex-1 relative w-full h-full">
                  <iframe
                    src={`${activeFileUrl}#page=${currentPage}&toolbar=1`}
                    className="w-full h-full border-none"
                    title={currentBook.title}
                  />
                </div>
              ) : (
                /* Generic Reader View */
                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
                  <p className="text-sm opacity-70 mb-4">This format cannot be previewed in the standard reader.</p>
                  <a
                    href={activeFileUrl}
                    download
                    className="px-4 py-2 rounded-xl bg-gray-900 text-white text-xs font-semibold"
                  >
                    Download file
                  </a>
                </div>
              )}
            </div>

            {/* 3D Realistic Book Page Flip Layer */}
            <AnimatePresence>
              {(flipAnimation || (isDragging && Math.abs(dragOffset) > 12)) && (
                <div
                  className="absolute inset-0 pointer-events-none z-40 overflow-hidden"
                  style={{ perspective: 1800 }}
                >
                  {/* Dynamic ambient shadow on base page */}
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{
                      opacity: flipAnimation
                        ? 0.35
                        : Math.min(0.4, (Math.abs(dragOffset) / (typeof window !== 'undefined' ? window.innerWidth : 400)) * 0.6),
                    }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.25 }}
                    className="absolute inset-0 bg-black/25 dark:bg-black/50 pointer-events-none"
                  />

                  {/* The 3D Turning Page Leaf */}
                  <motion.div
                    key="flip-leaf"
                    initial={
                      flipAnimation
                        ? { rotateY: flipAnimation.direction === 'next' ? 0 : -180 }
                        : false
                    }
                    animate={
                      flipAnimation
                        ? { rotateY: flipAnimation.direction === 'next' ? -180 : 0 }
                        : {
                            rotateY:
                              dragOffset < 0
                                ? -Math.min(180, (Math.abs(dragOffset) / (typeof window !== 'undefined' ? window.innerWidth * 0.65 : 250)) * 180)
                                : -180 + Math.min(180, (Math.abs(dragOffset) / (typeof window !== 'undefined' ? window.innerWidth * 0.65 : 250)) * 180),
                          }
                    }
                    exit={{ opacity: 0 }}
                    transition={
                      flipAnimation
                        ? { duration: 0.38, ease: [0.22, 1, 0.36, 1] }
                        : { type: 'tween', duration: 0 }
                    }
                    style={{
                      transformOrigin: 'left center',
                      transformStyle: 'preserve-3d',
                    }}
                    className={`absolute inset-0 w-full h-full shadow-[0_15px_35px_rgba(0,0,0,0.45)] border-r ${
                      theme === 'dark'
                        ? 'bg-zinc-900 text-zinc-100 border-zinc-800'
                        : theme === 'sepia'
                        ? 'bg-[#fbf0d9] text-[#5f4b32] border-[#ebd8b3]'
                        : 'bg-white text-gray-900 border-neutral-200'
                    }`}
                  >
                    {/* Front of Page (visible from 0 to -90 deg) */}
                    <div
                      className="absolute inset-0 w-full h-full p-6 sm:p-10 flex flex-col justify-between overflow-hidden select-none"
                      style={{ backfaceVisibility: 'hidden' }}
                    >
                      <div className="flex justify-between items-center opacity-40 text-[11px] font-serif border-b border-current/15 pb-2">
                        <span className="truncate max-w-[200px]">{currentBook.title}</span>
                        <span>Page {currentPage}</span>
                      </div>

                      <div className="space-y-3.5 opacity-20 my-auto">
                        <div className="h-2.5 rounded-full bg-current w-full" />
                        <div className="h-2.5 rounded-full bg-current w-[92%]" />
                        <div className="h-2.5 rounded-full bg-current w-[96%]" />
                        <div className="h-2.5 rounded-full bg-current w-[86%]" />
                        <div className="h-2.5 rounded-full bg-current w-[94%]" />
                        <div className="h-2.5 rounded-full bg-current w-[88%]" />
                        <div className="h-2.5 rounded-full bg-current w-[95%]" />
                        <div className="h-2.5 rounded-full bg-current w-[75%]" />
                      </div>

                      {/* Spine Crease Shadow */}
                      <div className="absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-black/30 via-black/10 to-transparent pointer-events-none" />
                      <div className="absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-black/15 to-transparent pointer-events-none" />

                      <div className="flex justify-between items-center opacity-40 text-[11px] font-serif border-t border-current/15 pt-2">
                        <span>{currentBook.author || 'LitHub'}</span>
                        <span>{Math.round((currentPage / totalPages) * 100)}%</span>
                      </div>
                    </div>

                    {/* Back of Page (visible from -90 to -180 deg) */}
                    <div
                      className="absolute inset-0 w-full h-full p-6 sm:p-10 flex flex-col justify-between overflow-hidden select-none"
                      style={{
                        transform: 'rotateY(180deg)',
                        backfaceVisibility: 'hidden',
                      }}
                    >
                      <div className="flex justify-between items-center opacity-40 text-[11px] font-serif border-b border-current/15 pb-2">
                        <span>Page {dragOffset < 0 || flipAnimation?.direction === 'next' ? Math.min(totalPages, currentPage + 1) : Math.max(1, currentPage - 1)}</span>
                        <span className="truncate max-w-[200px]">{currentBook.title}</span>
                      </div>

                      <div className="space-y-3.5 opacity-20 my-auto">
                        <div className="h-2.5 rounded-full bg-current w-[90%]" />
                        <div className="h-2.5 rounded-full bg-current w-[95%]" />
                        <div className="h-2.5 rounded-full bg-current w-[85%]" />
                        <div className="h-2.5 rounded-full bg-current w-[93%]" />
                        <div className="h-2.5 rounded-full bg-current w-[88%]" />
                      </div>

                      {/* Reverse Spine Shadow */}
                      <div className="absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-black/30 via-black/10 to-transparent pointer-events-none" />
                      <div className="absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-black/15 to-transparent pointer-events-none" />

                      <div className="flex justify-between items-center opacity-40 text-[11px] font-serif border-t border-current/15 pt-2">
                        <span>{Math.round(((dragOffset < 0 || flipAnimation?.direction === 'next' ? Math.min(totalPages, currentPage + 1) : Math.max(1, currentPage - 1)) / totalPages) * 100)}%</span>
                        <span>{currentBook.author || 'LitHub'}</span>
                      </div>
                    </div>
                  </motion.div>
                </div>
              )}
            </AnimatePresence>

            {/* Mobile Touch Drag Indicator Badge */}
            <AnimatePresence>
              {isDragging && Math.abs(dragOffset) > 28 && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.85, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.85, y: 10 }}
                  transition={{ duration: 0.15 }}
                  className={`pointer-events-none fixed bottom-16 sm:bottom-20 z-50 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold backdrop-blur-md shadow-xl border border-black/10 dark:border-white/10 ${
                    dragOffset < 0
                      ? 'right-4 sm:right-8 bg-neutral-900/90 text-white dark:bg-white/95 dark:text-neutral-950'
                      : 'left-4 sm:left-8 bg-neutral-900/90 text-white dark:bg-white/95 dark:text-neutral-950'
                  }`}
                >
                  {dragOffset < 0 ? (
                    <>
                      <span>Next page</span>
                      <ChevronRight size={14} className="animate-pulse" />
                    </>
                  ) : (
                    <>
                      <ChevronLeft size={14} className="animate-pulse" />
                      <span>Previous page</span>
                    </>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Floating Selection Tool (Quote / Note) directly above selected text */}
            <AnimatePresence>
              {showSelectionBar && selectedText && selectionPosition && (
                <motion.div
                  ref={toolbarRef}
                  initial={{ opacity: 0, scale: 0.95, y: selectionPosition.isFlipped ? -6 : 6 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: selectionPosition.isFlipped ? -6 : 6 }}
                  transition={{ duration: 0.15, ease: 'easeOut' }}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                  }}
                  style={{
                    position: 'absolute',
                    left: `${selectionPosition.left}px`,
                    top: `${selectionPosition.top}px`,
                  }}
                  className="z-50 bg-white text-neutral-900 rounded-2xl px-3 py-1.5 shadow-xl border border-neutral-200/90 flex items-center gap-2 max-w-[calc(100%-32px)] select-none pointer-events-auto"
                >
                  {/* Arrow Indicator pointing directly at selected text */}
                  <div
                    style={{
                      left: `${selectionPosition.arrowX}px`,
                    }}
                    className={`absolute -translate-x-1/2 w-0 h-0 border-x-[6px] border-x-transparent pointer-events-none ${
                      selectionPosition.isFlipped
                        ? 'bottom-full -mb-[1px] border-b-[6px] border-b-white'
                        : 'top-full -mt-[1px] border-t-[6px] border-t-white'
                    }`}
                  />

                  <div className="max-w-[120px] sm:max-w-[170px] truncate text-xs text-neutral-500 italic font-serif">
                    «{selectedText}»
                  </div>

                  <div className="h-4 w-[1px] bg-neutral-200 shrink-0" />

                  {/* Quote button */}
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                    }}
                    onClick={handleSaveAsQuote}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-neutral-100 hover:bg-neutral-200/80 text-neutral-800 text-xs font-semibold transition active:scale-95 shrink-0 cursor-pointer"
                    title="Save as quote"
                  >
                    <QuoteIcon size={12} className="text-neutral-700" />
                    <span>Quote</span>
                  </button>

                  {/* Note button */}
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                    }}
                    onClick={() => {
                      setShowSelectionBar(false)
                      setNoteModalOpen(true)
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-semibold transition active:scale-95 shadow-xs shrink-0 cursor-pointer"
                    title="Add reading note"
                  >
                    <FileText size={12} />
                    <span>Note</span>
                  </button>

                  {/* Dismiss button */}
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                    }}
                    onClick={() => {
                      clearMobileSelection()
                    }}
                    className="p-1 rounded-lg text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 transition shrink-0 ml-0.5 cursor-pointer"
                    title="Close"
                  >
                    <X size={14} />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Immersive Exit Pill */}
            {isImmersive && (
              <motion.button
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                onClick={() => setIsImmersive(false)}
                className="absolute top-4 right-4 z-40 px-3.5 py-1.5 rounded-full bg-white/90 dark:bg-zinc-800/90 backdrop-blur-md shadow-lg border border-black/10 dark:border-white/10 text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-white flex items-center gap-2 transition cursor-pointer"
                title="Exit immersive mode (Esc or F)"
              >
                <Minimize2 size={14} />
                <span className="hidden sm:inline">Exit immersive</span>
              </motion.button>
            )}

            {/* Subtle Side Page Turners */}
            <button
              onClick={() => triggerPageTurn('prev')}
              disabled={isEpub ? epubBoundary.atStart : currentPage <= 1}
              className="absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 z-20 p-2.5 rounded-full bg-white/70 dark:bg-zinc-800/70 hover:bg-white dark:hover:bg-zinc-800 text-neutral-700 dark:text-neutral-200 shadow-md border border-black/5 dark:border-white/10 opacity-0 hover:opacity-100 transition-all duration-200 disabled:opacity-0 disabled:pointer-events-none hover:scale-105 active:scale-95 cursor-pointer"
              title="Previous page (←)"
            >
              <ChevronLeft size={18} />
            </button>

            <button
              onClick={() => triggerPageTurn('next')}
              disabled={isEpub ? epubBoundary.atEnd : currentPage >= totalPages}
              className="absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 z-20 p-2.5 rounded-full bg-white/70 dark:bg-zinc-800/70 hover:bg-white dark:hover:bg-zinc-800 text-neutral-700 dark:text-neutral-200 shadow-md border border-black/5 dark:border-white/10 opacity-0 hover:opacity-100 transition-all duration-200 disabled:opacity-0 disabled:pointer-events-none hover:scale-105 active:scale-95 cursor-pointer"
              title="Next page (→)"
            >
              <ChevronRight size={18} />
            </button>
          </main>

          {/* MOBILE OVERLAY BOTTOM BAR (< md): Row 1 Progress + Row 2 Reading Controls, toggles cleanly on center tap */}
          {!isImmersive && (
            <footer
              style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom, 0px))' }}
              className={`md:hidden absolute bottom-0 inset-x-0 border-t flex flex-col z-30 transition-all duration-200 ease-out ${
                mobileControlsVisible
                  ? 'translate-y-0 opacity-100'
                  : 'translate-y-full opacity-0 pointer-events-none'
              } ${
                theme === 'dark'
                  ? 'bg-zinc-950/95 border-zinc-800 text-zinc-100'
                  : theme === 'sepia'
                  ? 'bg-[#f4e4c2]/95 border-[#ecd9b5] text-[#5f4b32]'
                  : 'bg-[#FBF9F7]/95 border-[#EAE4DE] text-[#38312B]'
              } backdrop-blur-md`}
            >
              {/* Mobile Settings Popover (anchored above bottom bar) */}
              <AnimatePresence>
                {settingsOpen && (
                  <motion.div
                    ref={mobileSettingsRef}
                    initial={{ opacity: 0, y: 10, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 10, scale: 0.98 }}
                    transition={{ duration: 0.16, ease: 'easeOut' }}
                    className="absolute bottom-full mb-2 left-3 right-3 bg-[#FFFFFF] dark:bg-zinc-900 border border-[#EAE4DE] dark:border-zinc-800 rounded-2xl shadow-[0_12px_32px_rgba(56,49,43,0.14)] p-4 z-50 space-y-4 text-[#38312B] dark:text-neutral-100"
                  >
                    <div>
                      <span className="text-[10px] font-bold text-[#81766D] dark:text-neutral-400 uppercase tracking-wider block mb-2">
                        Visual theme
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setTheme('light')}
                          className={`flex items-center justify-center gap-1.5 min-h-[40px] py-2 px-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                            theme === 'light'
                              ? 'bg-[#38312B] text-[#FBF9F7] border-[#38312B]'
                              : 'bg-white text-[#38312B] border-[#EAE4DE]'
                          }`}
                        >
                          <Sun size={13} />
                          <span>Light</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setTheme('sepia')}
                          className={`flex items-center justify-center gap-1.5 min-h-[40px] py-2 px-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                            theme === 'sepia'
                              ? 'bg-[#5f4b32] text-[#fbf0d9] border-[#5f4b32]'
                              : 'bg-[#fbf0d9] text-[#5f4b32] border-[#ecd9b5]'
                          }`}
                        >
                          <BookOpen size={13} />
                          <span>Sepia</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setTheme('dark')}
                          className={`flex items-center justify-center gap-1.5 min-h-[40px] py-2 px-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                            theme === 'dark'
                              ? 'bg-zinc-100 text-zinc-900 border-zinc-100'
                              : 'bg-zinc-800 text-zinc-200 border-zinc-700'
                          }`}
                        >
                          <Moon size={13} />
                          <span>Dark</span>
                        </button>
                      </div>
                    </div>

                    {isEpub && (
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-[10px] font-bold text-[#81766D] dark:text-neutral-400 uppercase tracking-wider">
                            Font size
                          </span>
                          <span className="text-xs font-mono font-bold text-[#38312B] dark:text-neutral-300">
                            {fontSize}%
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 bg-[#F6F2EE] dark:bg-zinc-800 p-1 rounded-xl">
                          <button
                            type="button"
                            onClick={() => setFontSize((s) => Math.max(70, s - 10))}
                            className="flex-1 min-h-[38px] py-1.5 rounded-lg active:bg-white dark:active:bg-zinc-700 transition flex items-center justify-center gap-1 text-xs font-bold cursor-pointer"
                          >
                            <ZoomOut size={13} />
                            <span>A-</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setFontSize(100)}
                            className="px-3 min-h-[38px] text-[11px] font-semibold text-[#81766D] cursor-pointer"
                          >
                            Reset
                          </button>
                          <button
                            type="button"
                            onClick={() => setFontSize((s) => Math.min(180, s + 10))}
                            className="flex-1 min-h-[38px] py-1.5 rounded-lg active:bg-white dark:active:bg-zinc-700 transition flex items-center justify-center gap-1 text-xs font-bold cursor-pointer"
                          >
                            <ZoomIn size={13} />
                            <span>A+</span>
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="pt-2 border-t border-[#F0EAE4] dark:border-zinc-800 flex items-center justify-between text-[11px] text-[#81766D] dark:text-zinc-400">
                      <span className="font-mono font-medium text-[#38312B] dark:text-zinc-200 flex items-center gap-1.5">
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            inactivityModalOpen ? 'bg-neutral-400' : 'bg-emerald-500 animate-pulse'
                          }`}
                        />
                        {formatTime(secondsRead)}
                      </span>
                      {saveStatus === 'saving' ? (
                        <span className="flex items-center gap-1 text-indigo-500 font-medium">
                          <Loader2 size={11} className="animate-spin" /> Saving...
                        </span>
                      ) : saveStatus === 'saved' ? (
                        <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                          <Check size={11} /> Saved
                        </span>
                      ) : (
                        <span>Auto-save</span>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Row 1: Progress & Page Navigation */}
              <div className="px-2.5 pt-1.5 pb-1 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => triggerPageTurn('prev')}
                  disabled={isEpub ? epubBoundary.atStart : currentPage <= 1}
                  aria-label="Previous page"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl transition disabled:opacity-25 disabled:pointer-events-none cursor-pointer shrink-0 active:bg-black/5 dark:active:bg-white/10"
                >
                  <ChevronLeft size={19} />
                </button>

                <div className="flex-1 min-w-0 flex items-center gap-2">
                  <div className="relative shrink-0">
                    {jumpInputOpen ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault()
                          const p = parseInt(jumpInputVal)
                          if (!isNaN(p)) {
                            handlePageChange(p)
                          }
                          setJumpInputOpen(false)
                        }}
                      >
                        <input
                          type="number"
                          min={1}
                          max={totalPages}
                          autoFocus
                          value={jumpInputVal}
                          onChange={(e) => setJumpInputVal(e.target.value)}
                          onBlur={() => setJumpInputOpen(false)}
                          className="w-12 text-center py-0.5 px-1 rounded-lg border border-[#EAE4DE] dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs font-mono font-semibold focus:outline-none"
                        />
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setJumpInputVal(String(currentPage))
                          setJumpInputOpen(true)
                        }}
                        className="text-[12px] font-medium tabular-nums px-1.5 py-1 rounded-lg active:bg-black/5 dark:active:bg-white/10 cursor-pointer shrink-0"
                        title="Jump to page"
                      >
                        <span>{currentPage}</span>
                        <span className="opacity-55">/{totalPages}</span>
                      </button>
                    )}
                  </div>

                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={progress}
                    aria-label="Reading progress"
                    onChange={(e) => {
                      const val = Number(e.target.value)
                      const p = Math.max(1, Math.round((totalPages * val) / 100))
                      setCurrentPage(p)
                      setProgress(val)
                      jumpToPercentage(val)
                      triggerAutoSave(val, p)
                    }}
                    className={`flex-1 min-w-0 h-1.5 rounded-lg cursor-pointer ${
                      theme === 'dark' ? 'accent-zinc-100' : 'accent-[#38312B]'
                    }`}
                  />

                  <span className="text-[12px] font-mono font-medium opacity-75 w-9 text-right tabular-nums shrink-0">
                    {progress}%
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => triggerPageTurn('next')}
                  disabled={isEpub ? epubBoundary.atEnd : currentPage >= totalPages}
                  aria-label="Next page"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl transition disabled:opacity-25 disabled:pointer-events-none cursor-pointer shrink-0 active:bg-black/5 dark:active:bg-white/10"
                >
                  <ChevronRight size={19} />
                </button>
              </div>

              {/* Row 2: 4 Uniform Reading Controls (Font Settings, Read Aloud, Quotes, Fullscreen) */}
              <div
                className={`grid grid-cols-4 px-2 pt-0.5 border-t ${
                  theme === 'dark'
                    ? 'border-zinc-800/80'
                    : theme === 'sepia'
                    ? 'border-[#ecd9b5]/80'
                    : 'border-[#EAE4DE]/80'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSettingsOpen((o) => !o)}
                  aria-label="Font and reading settings"
                  title="Font settings"
                  className={`min-h-[44px] flex items-center justify-center rounded-xl transition cursor-pointer ${
                    settingsOpen
                      ? theme === 'dark'
                        ? 'text-white bg-white/10'
                        : 'text-[#38312B] bg-[#EFE9E2]/80'
                      : theme === 'dark'
                      ? 'text-zinc-400 active:text-white'
                      : 'text-[#81766D] active:text-[#38312B]'
                  }`}
                >
                  <span className="font-serif text-[16px] font-semibold tracking-tight leading-none">
                    Aa
                  </span>
                </button>

                <button
                  type="button"
                  onClick={toggleTTS}
                  aria-label="Read aloud"
                  title="Read aloud"
                  className={`min-h-[44px] flex items-center justify-center rounded-xl transition cursor-pointer ${
                    ttsOpen || tts.status === 'playing'
                      ? theme === 'dark'
                        ? 'text-indigo-400 bg-white/10'
                        : 'text-[#38312B] bg-[#EFE9E2]/80'
                      : theme === 'dark'
                      ? 'text-zinc-400 active:text-white'
                      : 'text-[#81766D] active:text-[#38312B]'
                  }`}
                >
                  <Volume2
                    size={18}
                    className={tts.status === 'playing' ? 'animate-pulse' : ''}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => setNotesDrawerOpen(true)}
                  aria-label="Quotes and notes"
                  title="Quotes"
                  className={`min-h-[44px] flex items-center justify-center rounded-xl transition cursor-pointer ${
                    theme === 'dark'
                      ? 'text-zinc-400 active:text-white'
                      : 'text-[#81766D] active:text-[#38312B]'
                  }`}
                >
                  <span className="relative inline-flex items-center justify-center">
                    <QuoteIcon size={17} />
                    {bookQuotes.length + bookNotes.length > 0 && (
                      <span
                        className={`absolute -top-1 -right-1.5 w-1.5 h-1.5 rounded-full ${
                          theme === 'dark' ? 'bg-zinc-200' : 'bg-[#38312B]'
                        }`}
                      />
                    )}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSettingsOpen(false)
                    setIsImmersive(true)
                  }}
                  aria-label="Fullscreen mode"
                  title="Fullscreen"
                  className={`min-h-[44px] flex items-center justify-center rounded-xl transition cursor-pointer ${
                    theme === 'dark'
                      ? 'text-zinc-400 active:text-white'
                      : 'text-[#81766D] active:text-[#38312B]'
                  }`}
                >
                  <Maximize2 size={17} />
                </button>
              </div>
            </footer>
          )}

          {/* DESKTOP BOTTOM BAR (>= md) — Preserved */}
          {!isImmersive && (
            <footer
              style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom, 0px))' }}
              className={`hidden md:flex px-6 py-2.5 border-t items-center justify-between gap-4 z-30 transition-colors shrink-0 ${
                theme === 'dark'
                  ? 'bg-zinc-950/80 border-zinc-800'
                  : theme === 'sepia'
                  ? 'bg-[#f4e4c2]/80 border-[#ecd9b5]'
                  : 'bg-white border-neutral-100 shadow-xs'
              } backdrop-blur-md`}
            >
              {/* Previous Page Button */}
              <button
                onClick={() => triggerPageTurn('prev')}
                disabled={isEpub ? epubBoundary.atStart : currentPage <= 1}
                aria-label="Previous page"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center gap-1.5 px-2.5 sm:px-3 rounded-xl border border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5 text-xs font-semibold transition disabled:opacity-30 disabled:pointer-events-none cursor-pointer shrink-0"
                title="Previous page (←)"
              >
                <ChevronLeft size={18} />
                <span className="hidden sm:inline">Previous</span>
              </button>

              {/* Center Scrubber & Quick Page Indicator */}
              <div className="flex-1 min-w-0 max-w-xl flex items-center gap-1.5 sm:gap-3">
                {/* Clickable Quick Jump Page Indicator */}
                <div className="relative shrink-0">
                  {jumpInputOpen ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        const p = parseInt(jumpInputVal)
                        if (!isNaN(p)) {
                          handlePageChange(p)
                        }
                        setJumpInputOpen(false)
                      }}
                      className="flex items-center gap-1"
                    >
                      <input
                        type="number"
                        min={1}
                        max={totalPages}
                        autoFocus
                        value={jumpInputVal}
                        onChange={(e) => setJumpInputVal(e.target.value)}
                        onBlur={() => setJumpInputOpen(false)}
                        className="w-12 sm:w-14 text-center py-0.5 px-1 rounded-lg border border-neutral-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-[11px] sm:text-xs font-mono font-bold focus:outline-none focus:ring-1 focus:ring-neutral-900"
                      />
                    </form>
                  ) : (
                    <button
                      onClick={() => {
                        setJumpInputVal(String(currentPage))
                        setJumpInputOpen(true)
                      }}
                      className="text-[11px] sm:text-xs font-semibold text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 px-1.5 sm:px-2 py-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition flex items-center gap-0.5 sm:gap-1 cursor-pointer shrink-0"
                      title="Click to jump to a specific page"
                    >
                      <span>{currentPage}</span>
                      <span className="opacity-50">/{totalPages}</span>
                    </button>
                  )}
                </div>

                {/* Slim Progress Slider */}
                <div className="flex-1 min-w-0 flex items-center gap-1.5 sm:gap-2">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={progress}
                    onChange={(e) => {
                      const val = Number(e.target.value)
                      const p = Math.max(1, Math.round((totalPages * val) / 100))
                      setCurrentPage(p)
                      setProgress(val)
                      jumpToPercentage(val)
                      triggerAutoSave(val, p)
                    }}
                    className="flex-1 min-w-0 h-1.5 rounded-lg accent-neutral-900 dark:accent-white cursor-pointer"
                  />
                  <span className="text-[10px] sm:text-[11px] font-mono font-bold opacity-60 w-7 sm:w-9 text-right shrink-0">
                    {progress}%
                  </span>
                </div>
              </div>

              {/* Next Page Button */}
              <button
                onClick={() => triggerPageTurn('next')}
                disabled={isEpub ? epubBoundary.atEnd : currentPage >= totalPages}
                className="flex items-center gap-1 sm:gap-1.5 p-2 sm:px-3 sm:py-1.5 rounded-xl border border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5 text-xs font-semibold transition disabled:opacity-30 disabled:pointer-events-none cursor-pointer shrink-0"
                title="Next page (→)"
              >
                <span className="hidden sm:inline">Next</span>
                <ChevronRight size={16} />
              </button>
            </footer>
          )}

          {/* Note Creation Modal */}
          <AnimatePresence>
            {noteModalOpen && (
              <div
                className="fixed inset-0 z-[130] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
                onClick={() => setNoteModalOpen(false)}
              >
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: 10 }}
                  onClick={(e) => e.stopPropagation()}
                  className="bg-white dark:bg-zinc-900 text-gray-900 dark:text-zinc-100 rounded-2xl shadow-2xl max-w-lg w-full max-h-[85dvh] flex flex-col p-4 sm:p-6 border border-gray-100 dark:border-zinc-800 space-y-3 sm:space-y-4 overflow-hidden"
                >
                  <div className="flex items-center justify-between shrink-0">
                    <div>
                      <h4 className="text-base font-bold flex items-center gap-2">
                        <FileText size={18} className="text-indigo-600 dark:text-indigo-400" />
                        <span>New Reading Note</span>
                      </h4>
                      <p className="text-xs text-gray-500 dark:text-zinc-400">
                        {currentBook.title} • Page {currentPage}
                      </p>
                    </div>
                    <button
                      onClick={() => setNoteModalOpen(false)}
                      className="p-1 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-white cursor-pointer"
                    >
                      <X size={18} />
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto space-y-3 sm:space-y-4 pr-1">
                    {selectedText && (
                      <div className="p-3 bg-neutral-100 dark:bg-zinc-800/80 border border-neutral-200 dark:border-zinc-700/60 rounded-xl text-xs text-neutral-800 dark:text-zinc-200 italic leading-relaxed">
                        “{selectedText}”
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-semibold mb-1 text-gray-700 dark:text-zinc-300">
                        Your thoughts or reflections:
                      </label>
                      <textarea
                        value={noteInput}
                        onChange={(e) => setNoteInput(e.target.value)}
                        rows={4}
                        placeholder="What did this passage make you think of? Write your notes here..."
                        className="w-full text-sm border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 rounded-xl p-3 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                        autoFocus
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 shrink-0 border-t border-black/5 dark:border-white/5">
                    <button
                      onClick={() => setNoteModalOpen(false)}
                      className="px-4 py-2 text-xs font-medium text-gray-600 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-800 rounded-xl transition cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleSaveNote}
                      disabled={!noteInput.trim()}
                      className="px-4 py-2 text-xs font-semibold bg-gray-900 text-white dark:bg-white dark:text-gray-900 hover:opacity-90 disabled:opacity-40 rounded-xl transition shadow-sm cursor-pointer"
                    >
                      Save Note
                    </button>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>

          {/* Notes & Quotes Drawer Side Panel */}
          <AnimatePresence>
            {notesDrawerOpen && (
              <div
                className="fixed inset-0 z-[125] bg-black/40 backdrop-blur-xs flex justify-end"
                onClick={() => setNotesDrawerOpen(false)}
              >
                <motion.div
                  initial={{ opacity: 0, x: 300 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 300 }}
                  transition={{ duration: 0.25, ease: 'easeOut' }}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-md h-full bg-white dark:bg-zinc-900 text-gray-900 dark:text-zinc-100 shadow-2xl flex flex-col border-l border-gray-200 dark:border-zinc-800"
                >
                  {/* Drawer Header */}
                  <div className="p-4 border-b border-gray-100 dark:border-zinc-800 flex items-center justify-between">
                    <div>
                      <h4 className="font-bold text-sm">Book Annotations</h4>
                      <p className="text-[11px] text-gray-500 dark:text-zinc-400 truncate max-w-[280px]">
                        {currentBook.title}
                      </p>
                    </div>
                    <button
                      onClick={() => setNotesDrawerOpen(false)}
                      className="p-1 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-white"
                    >
                      <X size={18} />
                    </button>
                  </div>

                  {/* Drawer Tabs */}
                  <div className="flex border-b border-gray-100 dark:border-zinc-800 text-xs font-semibold">
                    <button
                      onClick={() => setDrawerTab('quotes')}
                      className={`flex-1 py-2.5 text-center transition flex items-center justify-center gap-1.5 ${
                        drawerTab === 'quotes'
                          ? 'border-b-2 border-gray-900 dark:border-white font-bold'
                          : 'opacity-50 hover:opacity-100'
                      }`}
                    >
                      <QuoteIcon size={13} className="text-amber-500" />
                      <span>Quotes ({bookQuotes.length})</span>
                    </button>
                    <button
                      onClick={() => setDrawerTab('notes')}
                      className={`flex-1 py-2.5 text-center transition flex items-center justify-center gap-1.5 ${
                        drawerTab === 'notes'
                          ? 'border-b-2 border-gray-900 dark:border-white font-bold'
                          : 'opacity-50 hover:opacity-100'
                      }`}
                    >
                      <FileText size={13} className="text-indigo-500" />
                      <span>Notes ({bookNotes.length})</span>
                    </button>
                  </div>

                  {/* Drawer Content */}
                  <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {drawerTab === 'quotes' && (
                      <>
                        {bookQuotes.length === 0 ? (
                          <div className="py-12 text-center text-gray-400 space-y-2">
                            <QuoteIcon size={24} className="mx-auto opacity-30 text-amber-500" />
                            <p className="text-xs">No quotes saved for this book.</p>
                            <p className="text-[11px] opacity-70">
                              Select text in the book and tap &quot;Quote&quot;.
                            </p>
                          </div>
                        ) : (
                          bookQuotes.map((q) => (
                            <div
                              key={q.id}
                              className="group p-3 rounded-xl bg-gray-50 dark:bg-zinc-800/60 border border-gray-100 dark:border-zinc-800/80 relative text-xs space-y-2 hover:shadow-sm transition"
                            >
                              <p className="italic text-gray-800 dark:text-zinc-200 leading-relaxed">
                                “{q.text}”
                              </p>
                              <div className="flex items-center justify-between text-[11px] text-gray-400 pt-1 border-t border-black/5 dark:border-white/5">
                                <span>Page {q.page || '—'}</span>
                                <button
                                  onClick={() => deleteQuote(q.id)}
                                  className="text-gray-400 hover:text-red-500 opacity-60 sm:opacity-0 sm:group-hover:opacity-100 transition p-1.5 sm:p-1 cursor-pointer touch-manipulation"
                                  title="Delete quote"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                      </>
                    )}

                    {drawerTab === 'notes' && (
                      <>
                        {bookNotes.length === 0 ? (
                          <div className="py-12 text-center text-gray-400 space-y-2">
                            <FileText size={24} className="mx-auto opacity-30 text-indigo-500" />
                            <p className="text-xs">No notes saved for this book.</p>
                            <p className="text-[11px] opacity-70">
                              Select text and tap &quot;Note&quot; to record your thoughts.
                            </p>
                          </div>
                        ) : (
                          bookNotes.map((n) => (
                            <div
                              key={n.id}
                              className="group p-3 rounded-xl bg-gray-50 dark:bg-zinc-800/60 border border-gray-100 dark:border-zinc-800/80 relative text-xs space-y-2 hover:shadow-sm transition"
                            >
                              <p className="text-gray-800 dark:text-zinc-200 leading-relaxed whitespace-pre-wrap">
                                {n.text}
                              </p>
                              <div className="flex items-center justify-between text-[11px] text-gray-400 pt-1 border-t border-black/5 dark:border-white/5">
                                <span>Page {n.page || '—'}</span>
                                <button
                                  onClick={() => deleteNote(n.id)}
                                  className="text-gray-400 hover:text-red-500 opacity-60 sm:opacity-0 sm:group-hover:opacity-100 transition p-1.5 sm:p-1 cursor-pointer touch-manipulation"
                                  title="Delete note"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                      </>
                    )}
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>

          {/* TTS Mobile-First Audio Player */}
          <AnimatePresence>
            {ttsOpen && (
              <TTSPlayer
                currentBookTitle={currentBook.title}
                currentBookAuthor={currentBook.author}
                currentBookLanguage={currentBook.language || 'es'}
                currentPage={currentPage}
                totalPages={totalPages}
                segments={tts.segments}
                currentSegmentIndex={tts.currentSegmentIndex}
                status={tts.status}
                rate={tts.rate}
                voices={tts.voices}
                selectedVoice={tts.selectedVoice}
                isSupported={tts.isSupported}
                autoAdvancePage={tts.autoAdvancePage}
                onPlay={handleTtsPlay}
                onPause={tts.pause}
                onResume={tts.resume}
                onStop={tts.stop}
                onNextSegment={tts.nextSegment}
                onPrevSegment={tts.prevSegment}
                onSelectSegment={tts.selectSegment}
                onRateChange={tts.setRate}
                onVoiceChange={tts.setVoice}
                onToggleAutoAdvance={tts.toggleAutoAdvance}
                onClose={handleTtsClose}
              />
            )}
          </AnimatePresence>

          {/* Smart Reading Activity Check Modal (5 minutes inactivity + 30s countdown) */}
          <AnimatePresence>
            {inactivityModalOpen && (
              <div
                className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
                role="dialog"
                aria-modal="true"
                aria-labelledby="inactivity-dialog-title"
              >
                <motion.div
                  initial={{ opacity: 0, scale: 0.96, y: 8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, y: 8 }}
                  transition={{ duration: 0.18, ease: 'easeOut' }}
                  className="bg-[#FAF8F5] dark:bg-zinc-900 border border-[#EAE4DE] dark:border-zinc-800 rounded-2xl p-6 shadow-2xl max-w-sm w-full text-center space-y-5"
                >
                  <div className="space-y-2">
                    <h3
                      id="inactivity-dialog-title"
                      className="font-serif text-[22px] font-semibold text-[#38312B] dark:text-white leading-snug"
                    >
                      Are you still reading?
                    </h3>
                    <p className="text-[13px] text-[#81766D] dark:text-zinc-400 leading-relaxed px-1">
                      We haven&apos;t detected reading activity for a while. Confirm to keep your reading session active.
                    </p>
                  </div>
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={handleContinueReading}
                      className="w-full min-h-[46px] py-3 px-4 rounded-xl bg-[#38312B] hover:bg-[#2B2520] text-[#FBF9F7] font-medium text-sm transition cursor-pointer active:scale-[0.99] tabular-nums"
                    >
                      Yes, I&apos;m reading ({confirmationSeconds})
                    </button>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>
        </motion.div>
      </div>
    </AnimatePresence>
  )
}
