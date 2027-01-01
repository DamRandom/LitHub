'use client'

import { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X, Star, BookOpen, Heart, Trash2, Pencil, Loader2, Upload } from 'lucide-react'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth-context'
import { getBookReadActionLabel } from '@/lib/ui-state'
import {
  BOOK_STATUS_LABELS,
  buildStatusTransitionUpdates,
  EDITABLE_BOOK_STATUS_OPTIONS,
} from '@/lib/reading-list'
import { formatLocalDateKey } from '@/lib/reading-streak'
import {
  computeReadingDurationDays,
  formatReadingDurationDays,
} from '@/lib/reading-lifecycle'
import { isFutureCalendarDate, isValidCalendarDateKey } from '@/lib/validation'
import { uploadBookCoverFile, validateSelectedCoverFile } from '@/lib/cover-upload'
import { useModalScrollLock } from '@/lib/use-modal-scroll-lock'
import { Book } from '@/lib/store'
import NotesList from './NotesList'
import QuotesList from './QuotesList'
import SessionLogger from './SessionLogger'
import FinishBookModal from './FinishBookModal'
import ReadingHistoryModal from './ReadingHistoryModal'
import { hasRealBookRating } from '@/lib/finish-book'
import {
  formatCycleOrdinal,
  getVisibleReadingHistorySummary,
} from '@/lib/reading-history'

interface Props {
  book: Book
  onClose: () => void
}

const STATUS_LABELS: Record<Book['status'], string> = BOOK_STATUS_LABELS

function formatEditorialDate(dateStr?: string | null): string {
  if (!dateStr) return '—'
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim())
  if (isoMatch) {
    const year = Number(isoMatch[1])
    const month = Number(isoMatch[2]) - 1
    const day = Number(isoMatch[3])
    const d = new Date(year, month, day)
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    }
  }
  return dateStr.slice(0, 10)
}

type Tab = 'info' | 'notes' | 'quotes' | 'sessions'

interface EditFormState {
  title: string
  author: string
  description: string
  sagaId: string
  status: Book['status']
  dateStarted: string
  dateFinished: string
  rating: number
}

function buildEditForm(b: Book): EditFormState {
  return {
    title: b.title || '',
    author: b.author || '',
    description: b.description || '',
    sagaId: b.sagaId || '',
    status: b.status || 'unread',
    dateStarted: b.dateStarted ? b.dateStarted.slice(0, 10) : '',
    dateFinished: b.dateFinished ? b.dateFinished.slice(0, 10) : '',
    rating: hasRealBookRating(b.rating) ? (b.rating as number) : 0,
  }
}

export default function BookDetailModal({ book, onClose }: Props) {
  const { updateBook, rereadBook, deleteBook, data, openReader } = useApp()
  const { isGuest } = useAuth()
  const currentBook = data.books.find((b) => b.id === book.id) || book
  const todayLocal = formatLocalDateKey(new Date())

  const [activeTab, setActiveTab] = useState<Tab>('info')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const [editForm, setEditForm] = useState<EditFormState>(() => buildEditForm(currentBook))
  const [pendingCoverFile, setPendingCoverFile] = useState<File | null>(null)
  const [pendingCoverPreview, setPendingCoverPreview] = useState<string | null>(null)
  const [isUploadingCover, setIsUploadingCover] = useState(false)
  const [isSavingEdit, setIsSavingEdit] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)
  const [showFinishModal, setShowFinishModal] = useState(false)
  const [isFinishingBook, setIsFinishingBook] = useState(false)
  const [finishModalError, setFinishModalError] = useState<string | null>(null)
  const [showFullHistoryModal, setShowFullHistoryModal] = useState(false)

  useEffect(() => {
    return () => {
      if (pendingCoverPreview && pendingCoverPreview.startsWith('blob:')) {
        URL.revokeObjectURL(pendingCoverPreview)
      }
    }
  }, [pendingCoverPreview])

  function clearPendingCover() {
    if (pendingCoverPreview && pendingCoverPreview.startsWith('blob:')) {
      URL.revokeObjectURL(pendingCoverPreview)
    }
    setPendingCoverPreview(null)
    setPendingCoverFile(null)
  }

  function handleCloseModal() {
    if (isSavingEdit || isUploadingCover || showFinishModal || isFinishingBook || showFullHistoryModal) return
    clearPendingCover()
    onClose()
  }

  useModalScrollLock(true, handleCloseModal)

  const series = data.collections.find((c) => c.id === currentBook.sagaId)
  const quotes = data.quotes.filter((q) => q.bookId === currentBook.id)
  const notes = data.notes.filter((n) => n.bookId === currentBook.id)
  const readingDurationLabel =
    currentBook.status === 'finished'
      ? formatReadingDurationDays(
          computeReadingDurationDays(currentBook.dateStarted, currentBook.dateFinished)
        )
      : null
  const readingHistorySummary = getVisibleReadingHistorySummary(currentBook, 3)
  const hasOpenCycle = readingHistorySummary.allCycles.some((c) => !c.finishedAt)
  const [isStartingReread, setIsStartingReread] = useState(false)

  function handleStatusChange(status: Book['status']) {
    if (status === currentBook.status) return
    if (status === 'finished') {
      setFinishModalError(null)
      setShowFinishModal(true)
      return
    }
    const updates = buildStatusTransitionUpdates(currentBook, status)
    if (Object.keys(updates).length > 0) {
      updateBook(currentBook.id, updates)
    }
  }

  async function handleConfirmFinish(values: {
    dateFinished: string
    rating: number
    personalReview: string | null
  }) {
    setIsFinishingBook(true)
    setFinishModalError(null)
    const statusUpdates = buildStatusTransitionUpdates(currentBook, 'finished')
    const result = await updateBook(currentBook.id, {
      ...statusUpdates,
      dateFinished: values.dateFinished,
      rating: values.rating,
      personalReview: values.personalReview,
    })
    setIsFinishingBook(false)
    if (!result.ok) {
      setFinishModalError(result.error || 'Could not save finished book. Please try again.')
      return
    }
    setShowFinishModal(false)
  }

  function handleCancelFinish() {
    if (isFinishingBook) return
    setShowFinishModal(false)
    setFinishModalError(null)
  }

  async function handleStartReread(openDigitalReader: boolean) {
    if (isStartingReread || hasOpenCycle) return
    setIsStartingReread(true)
    const res = await rereadBook(currentBook.id)
    setIsStartingReread(false)
    if (res.ok && res.book && openDigitalReader && currentBook.format !== 'physical') {
      onClose()
      openReader(res.book)
    }
  }

  async function handleStartOrContinueReading() {
    if (currentBook.status === 'finished') {
      await handleStartReread(true)
      return
    }
    let bookToOpen = currentBook
    if (currentBook.status !== 'reading') {
      const statusUpdates = buildStatusTransitionUpdates(currentBook, 'reading')
      if (Object.keys(statusUpdates).length > 0) {
        updateBook(currentBook.id, statusUpdates)
        bookToOpen = { ...currentBook, ...statusUpdates }
      }
    }
    onClose()
    openReader(bookToOpen)
  }

  function handleToggleFavorite() {
    updateBook(currentBook.id, { favorite: !currentBook.favorite })
  }

  function handleDelete() {
    deleteBook(currentBook.id)
    onClose()
  }

  function handleStartEdit() {
    clearPendingCover()
    setEditForm(buildEditForm(currentBook))
    setEditError(null)
    setConfirmDelete(false)
    setIsEditing(true)
  }

  function handleCancelEdit() {
    if (isSavingEdit || isUploadingCover) return
    clearPendingCover()
    setIsEditing(false)
    setEditError(null)
  }

  function handleEditCoverSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    const check = validateSelectedCoverFile(file)
    if (!check.valid) {
      setEditError(check.error)
      return
    }

    setEditError(null)
    if (pendingCoverPreview && pendingCoverPreview.startsWith('blob:')) {
      URL.revokeObjectURL(pendingCoverPreview)
    }
    setPendingCoverFile(file)
    setPendingCoverPreview(URL.createObjectURL(file))
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault()
    if (isSavingEdit || isUploadingCover) return
    setEditError(null)

    const trimmedTitle = editForm.title.trim()
    const trimmedAuthor = editForm.author.trim()
    if (!trimmedTitle) {
      setEditError('Title is required.')
      return
    }
    if (!trimmedAuthor) {
      setEditError('Author is required.')
      return
    }

    const nextDateStarted = editForm.dateStarted.trim() || null
    if (nextDateStarted) {
      if (!isValidCalendarDateKey(nextDateStarted)) {
        setEditError('Please select a valid started date.')
        return
      }
      if (isFutureCalendarDate(nextDateStarted)) {
        setEditError('Started date cannot be in the future.')
        return
      }
    }

    const nextDateFinished =
      editForm.status === 'finished' ? editForm.dateFinished.trim() || todayLocal : null
    if (nextDateFinished) {
      if (!isValidCalendarDateKey(nextDateFinished)) {
        setEditError('Please select a valid finished date.')
        return
      }
      if (isFutureCalendarDate(nextDateFinished)) {
        setEditError('Finished date cannot be in the future.')
        return
      }
    }

    if (nextDateStarted && nextDateFinished && nextDateFinished < nextDateStarted) {
      setEditError('Finished date cannot be earlier than started date.')
      return
    }

    // Build diff-only updates (never overwrites format, fileUrl, or unrelated metadata)
    const updates: Partial<Book> = {}
    if (trimmedTitle !== currentBook.title) updates.title = trimmedTitle
    if (trimmedAuthor !== currentBook.author) updates.author = trimmedAuthor
    if (editForm.description.trim() !== (currentBook.description || '')) {
      updates.description = editForm.description.trim()
    }
    const nextSagaId = editForm.sagaId || null
    if (nextSagaId !== (currentBook.sagaId || null)) {
      updates.sagaId = nextSagaId
    }

    const currentDateStarted = currentBook.dateStarted ? currentBook.dateStarted.slice(0, 10) : null
    const currentDateFinished = currentBook.dateFinished ? currentBook.dateFinished.slice(0, 10) : null

    if (editForm.status !== currentBook.status) {
      const statusUpdates = buildStatusTransitionUpdates(currentBook, editForm.status)
      Object.assign(updates, statusUpdates)
    }

    if (nextDateStarted !== currentDateStarted) {
      updates.dateStarted = nextDateStarted
    }
    if (editForm.status === 'finished' && nextDateFinished !== currentDateFinished) {
      updates.dateFinished = nextDateFinished
    } else if (editForm.status !== 'finished' && currentDateFinished !== null) {
      updates.dateFinished = null
    }

    const currentRating = hasRealBookRating(currentBook.rating) ? (currentBook.rating as number) : 0
    const nextRating =
      editForm.rating >= 1 && editForm.rating <= 5 ? editForm.rating : 0
    if (nextRating !== currentRating) {
      updates.rating = nextRating
    }

    if (Object.keys(updates).length === 0 && !pendingCoverFile) {
      setIsEditing(false)
      return
    }

    setIsSavingEdit(true)

    if (pendingCoverFile) {
      setIsUploadingCover(true)
      const uploadResult = await uploadBookCoverFile(pendingCoverFile, isGuest)
      setIsUploadingCover(false)
      if (!uploadResult.ok || !uploadResult.coverImage) {
        setEditError(uploadResult.error || 'Could not upload the new cover image.')
        setIsSavingEdit(false)
        return
      }
      updates.coverImage = uploadResult.coverImage
    }

    const result = await updateBook(currentBook.id, updates)
    setIsSavingEdit(false)

    if (!result.ok) {
      setEditError(result.error || 'Could not save changes. Please try again.')
      return
    }

    clearPendingCover()
    setIsEditing(false)
  }

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: 'info', label: 'Info' },
    { key: 'notes', label: 'Notes', count: notes.length },
    { key: 'quotes', label: 'Quotes', count: quotes.length },
    { key: 'sessions', label: 'Sessions' },
  ]

  return (
    <>
      <AnimatePresence>
        <div
          key="book-detail-backdrop"
          className="fixed inset-0 bg-neutral-950/60 backdrop-blur-md flex items-center justify-center z-[100] p-2.5 sm:p-4 overflow-hidden overscroll-none animate-fadeIn"
          onClick={handleCloseModal}
        >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          className="bg-[#FBF9F7] md:bg-[#FFFFFF] rounded-2xl sm:rounded-3xl lithub-surface-lg border border-[#EAE4DE] max-w-2xl w-full max-h-[94dvh] sm:max-h-[90vh] flex flex-col overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {isEditing ? (
            /* FULL BOOK METADATA EDIT VIEW */
            <form onSubmit={handleSaveEdit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#EAE4DE] md:border-neutral-100 bg-[#FFFFFF] shrink-0">
                <div>
                  <h2 className="font-serif md:font-sans text-[18px] sm:text-lg font-semibold md:font-bold text-[#38312B] md:text-neutral-900 leading-tight">
                    Edit Book Details
                  </h2>
                  <p className="text-xs text-[#81766D] md:text-neutral-500 mt-0.5 truncate max-w-[240px] sm:max-w-md">
                    {currentBook.title}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  disabled={isSavingEdit}
                  aria-label="Cancel editing"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-[#A49A91] hover:text-[#38312B] transition cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-6">
                {editError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700 font-medium"
                  >
                    {editError}
                  </div>
                )}

                {/* Cover image editor */}
                <fieldset className="space-y-2.5" disabled={isSavingEdit || isUploadingCover}>
                  <legend className="text-[11px] font-semibold uppercase tracking-wider text-[#81766D] md:text-neutral-500">
                    Book cover
                  </legend>
                  <div className="flex items-center gap-4">
                    <div className="relative w-16 h-24 rounded-none bg-[#F3EFE8] border border-[#EAE4DE] overflow-hidden shrink-0 flex items-center justify-center text-[#A49A91]">
                      {pendingCoverPreview || currentBook.coverImage ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={pendingCoverPreview || currentBook.coverImage || ''}
                          alt={currentBook.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <BookOpen size={20} className="stroke-[1.6]" aria-hidden="true" />
                      )}
                      {isUploadingCover && (
                        <div className="absolute inset-0 bg-[#38312B]/55 flex items-center justify-center">
                          <Loader2 size={16} className="animate-spin text-[#FAF8F5]" />
                        </div>
                      )}
                    </div>

                    <div className="space-y-2 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <label
                          htmlFor="edit-book-cover"
                          className={`min-h-[38px] px-3.5 py-2 rounded-xl border border-[#EAE4DE] bg-[#FFFFFF] hover:bg-[#F3EFE8]/70 text-xs font-medium text-[#38312B] inline-flex items-center gap-1.5 transition-colors ${
                            isSavingEdit || isUploadingCover ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                          }`}
                        >
                          <Upload size={13} className="text-[#81766D]" aria-hidden="true" />
                          <span>{currentBook.coverImage || pendingCoverPreview ? 'Change cover' : 'Upload cover'}</span>
                          <input
                            id="edit-book-cover"
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif"
                            disabled={isSavingEdit || isUploadingCover}
                            className="hidden"
                            onChange={handleEditCoverSelect}
                          />
                        </label>

                        {pendingCoverFile && (
                          <button
                            type="button"
                            onClick={clearPendingCover}
                            disabled={isSavingEdit || isUploadingCover}
                            className="min-h-[38px] px-3 py-2 rounded-xl text-xs font-medium text-[#81766D] hover:text-[#38312B] transition-colors cursor-pointer disabled:opacity-50"
                          >
                            Revert
                          </button>
                        )}
                      </div>
                      <p className="text-[11.5px] text-[#81766D] leading-snug">
                        {pendingCoverFile
                          ? `Selected: ${pendingCoverFile.name}`
                          : 'JPEG, PNG, WebP or HEIC up to 10 MB.'}
                      </p>
                    </div>
                  </div>
                </fieldset>

                {/* Group 1: Basic information */}
                <fieldset className="space-y-3.5" disabled={isSavingEdit}>
                  <legend className="text-[11px] font-semibold uppercase tracking-wider text-[#81766D] md:text-neutral-500">
                    Basic information
                  </legend>

                  <div>
                    <label htmlFor="edit-book-title" className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1">
                      Title *
                    </label>
                    <input
                      id="edit-book-title"
                      type="text"
                      required
                      value={editForm.title}
                      onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))}
                      className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 text-sm text-[#38312B] md:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400"
                      placeholder="Book title"
                    />
                  </div>

                  <div>
                    <label htmlFor="edit-book-author" className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1">
                      Author *
                    </label>
                    <input
                      id="edit-book-author"
                      type="text"
                      required
                      value={editForm.author}
                      onChange={(e) => setEditForm((f) => ({ ...f, author: e.target.value }))}
                      className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 text-sm text-[#38312B] md:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400"
                      placeholder="Author name"
                    />
                  </div>

                  <div>
                    <label htmlFor="edit-book-description" className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1">
                      Description
                    </label>
                    <textarea
                      id="edit-book-description"
                      rows={4}
                      value={editForm.description}
                      onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 text-sm text-[#38312B] md:text-neutral-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400 resize-y"
                      placeholder="Synopsis or notes about this book..."
                    />
                  </div>
                </fieldset>

                {/* Group 2: Series & Reading Dates */}
                <fieldset className="space-y-3.5 pt-4 border-t border-[#EAE4DE] md:border-neutral-100" disabled={isSavingEdit}>
                  <legend className="text-[11px] font-semibold uppercase tracking-wider text-[#81766D] md:text-neutral-500">
                    Reading details
                  </legend>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="edit-book-status" className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1">
                        Status
                      </label>
                      <select
                        id="edit-book-status"
                        value={editForm.status}
                        onChange={(e) => {
                          const nextStatus = e.target.value as Book['status']
                          const today = formatLocalDateKey(new Date())
                          setEditError(null)
                          setEditForm((f) => ({
                            ...f,
                            status: nextStatus,
                            dateStarted:
                              nextStatus === 'reading'
                                ? currentBook.status === 'finished'
                                  ? today
                                  : f.dateStarted || today
                                : f.dateStarted,
                            dateFinished:
                              nextStatus === 'finished'
                                ? f.dateFinished || today
                                : '',
                          }))
                        }}
                        className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 text-sm text-[#38312B] md:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400"
                      >
                        {EDITABLE_BOOK_STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="edit-book-series" className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1">
                        Series
                      </label>
                      <select
                        id="edit-book-series"
                        value={editForm.sagaId}
                        onChange={(e) => setEditForm((f) => ({ ...f, sagaId: e.target.value }))}
                        className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 text-sm text-[#38312B] md:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400"
                      >
                        <option value="">No series</option>
                        {data.collections.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className={`grid grid-cols-1 ${editForm.status === 'finished' ? 'sm:grid-cols-2' : ''} gap-3.5`}>
                    <div>
                      <label htmlFor="edit-book-started" className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1">
                        Started date
                      </label>
                      <input
                        id="edit-book-started"
                        type="date"
                        max={todayLocal}
                        value={editForm.dateStarted}
                        onChange={(e) => {
                          setEditError(null)
                          setEditForm((f) => ({ ...f, dateStarted: e.target.value }))
                        }}
                        className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 text-sm text-[#38312B] md:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400"
                      />
                    </div>

                    {editForm.status === 'finished' && (
                      <div>
                        <label htmlFor="edit-book-finished" className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1">
                          Finished date
                        </label>
                        <input
                          id="edit-book-finished"
                          type="date"
                          min={editForm.dateStarted || undefined}
                          max={todayLocal}
                          value={editForm.dateFinished}
                          onChange={(e) => {
                            setEditError(null)
                            setEditForm((f) => ({ ...f, dateFinished: e.target.value }))
                          }}
                          className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 text-sm text-[#38312B] md:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400"
                        />
                      </div>
                    )}

                    {(editForm.status === 'finished' || editForm.rating > 0) && (
                      <div className="sm:col-span-2">
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="block text-xs font-medium text-[#38312B] md:text-neutral-700">
                            Rating
                          </span>
                          {editForm.rating > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditError(null)
                                setEditForm((f) => ({ ...f, rating: 0 }))
                              }}
                              className="text-[11px] font-medium text-[#81766D] hover:text-[#38312B] md:text-neutral-500 md:hover:text-neutral-900 transition cursor-pointer"
                            >
                              Clear rating
                            </button>
                          )}
                        </div>
                        <div className="flex items-center gap-1" role="radiogroup" aria-label="Book rating">
                          {[1, 2, 3, 4, 5].map((star) => {
                            const isFilled = editForm.rating >= star
                            return (
                              <button
                                key={star}
                                type="button"
                                onClick={() => {
                                  setEditError(null)
                                  setEditForm((f) => ({ ...f, rating: star }))
                                }}
                                role="radio"
                                aria-checked={editForm.rating === star}
                                aria-label={`${star} ${star === 1 ? 'star' : 'stars'}`}
                                className={`p-1.5 rounded-lg transition cursor-pointer ${
                                  isFilled
                                    ? 'text-amber-500'
                                    : 'text-[#D6CEC6] md:text-neutral-300 hover:text-[#A49A91] md:hover:text-neutral-500'
                                }`}
                              >
                                <Star size={20} fill={isFilled ? 'currentColor' : 'none'} className="stroke-[1.75]" />
                              </button>
                            )
                          })}
                          <span className="ml-2 text-xs text-[#81766D] md:text-neutral-500 tabular-nums">
                            {editForm.rating > 0 ? `${editForm.rating} / 5` : 'Not rated'}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </fieldset>
              </div>

              <div className="px-4 sm:px-6 py-3.5 border-t border-[#EAE4DE] md:border-neutral-100 bg-[#FFFFFF] flex items-center justify-end gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  disabled={isSavingEdit}
                  className="min-h-[42px] px-4 py-2 rounded-xl text-sm font-medium text-[#81766D] md:text-neutral-600 active:bg-[#F6F2EE] md:hover:bg-neutral-100 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-[#38312B] md:bg-neutral-900 active:bg-[#2B2520] md:hover:bg-neutral-800 disabled:opacity-50 text-[#FBF9F7] md:text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  {(isSavingEdit || isUploadingCover) && <Loader2 size={15} className="animate-spin" />}
                  <span>
                    {isUploadingCover
                      ? 'Uploading cover...'
                      : isSavingEdit
                      ? 'Saving...'
                      : 'Save changes'}
                  </span>
                </button>
              </div>
            </form>
          ) : (
            <>
              {/* MOBILE EDITORIAL HEADER (< md) */}
              <div className="md:hidden px-4 pt-3.5 pb-4 border-b border-[#EAE4DE] bg-[#FFFFFF] shrink-0">
                <div className="flex gap-3.5 items-start">
                  {/* Left: Cover image */}
                  <div className="w-[92px] flex-shrink-0 aspect-[2/3] rounded-none overflow-hidden bg-[#F6F2EE] border border-[#EAE4DE]/80 shadow-[0_4px_14px_rgba(56,49,43,0.1)]">
                    {currentBook.coverImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={currentBook.coverImage} alt={currentBook.title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center p-2 text-center bg-[#F6F2EE]">
                        <span className="font-serif text-xs text-[#81766D] line-clamp-3">{currentBook.title}</span>
                      </div>
                    )}
                  </div>

                  {/* Right: Upper-right controls above, full-width book info + status/progress below */}
                  <div className="flex-1 min-w-0 flex flex-col">
                    <div className="flex items-center justify-end gap-0.5 -mt-1 -mr-1.5 mb-0.5">
                      <button
                        type="button"
                        onClick={handleToggleFavorite}
                        aria-label={currentBook.favorite ? 'Remove from favorites' : 'Add to favorites'}
                        className={`min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full transition cursor-pointer ${
                          currentBook.favorite ? 'text-red-500' : 'text-[#A49A91] active:text-[#38312B]'
                        }`}
                      >
                        <Heart size={17} fill={currentBook.favorite ? 'currentColor' : 'none'} />
                      </button>
                      <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close"
                        className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[#A49A91] active:text-[#38312B] transition cursor-pointer"
                      >
                        <X size={18} />
                      </button>
                    </div>

                    <div className="min-w-0">
                      <h2 className="font-serif text-[21px] font-semibold text-[#38312B] leading-snug tracking-tight">
                        {currentBook.title}
                      </h2>
                      {series && (
                        <p className="text-[14.5px] font-medium text-[#5A5047] mt-0.5 leading-snug">
                          {series.name}
                        </p>
                      )}
                      <p className="text-[13px] font-normal text-[#81766D] mt-0.5 leading-snug">
                        {currentBook.author}
                      </p>
                    </div>

                    {/* Plain text status + compact progress tightly grouped */}
                    <div className="mt-2.5 space-y-1.5">
                      <p className="text-[12.5px] font-medium text-[#38312B] leading-none">
                        {STATUS_LABELS[currentBook.status]}
                      </p>

                      {currentBook.status === 'reading' && (
                        <div className="flex items-center gap-2.5">
                          <div className="flex-1 bg-[#EAE4DE] rounded-full h-1.5 overflow-hidden">
                            <div
                              className="h-full bg-[#38312B] rounded-full transition-all"
                              style={{ width: `${currentBook.progress}%` }}
                            />
                          </div>
                          <span className="text-[12.5px] font-medium text-[#38312B] tabular-nums flex-shrink-0">
                            {currentBook.progress}%
                          </span>
                        </div>
                      )}

                      {currentBook.status === 'finished' && (
                        <div className="flex items-center gap-1 pt-0.5">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              type="button"
                              key={star}
                              onClick={() => updateBook(currentBook.id, { rating: star })}
                              aria-label={`Rate ${star} out of 5`}
                              className={`p-0.5 transition cursor-pointer ${
                                (currentBook.rating || 0) >= star ? 'text-[#38312B]' : 'text-[#DDD5CC]'
                              }`}
                            >
                              <Star size={14} fill="currentColor" />
                            </button>
                          ))}
                          <span className="text-[11.5px] text-[#81766D] ml-1">
                            {currentBook.rating ? `${currentBook.rating}/5` : 'Not rated'}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Primary reading action positioned naturally below book info */}
                <button
                  type="button"
                  onClick={handleStartOrContinueReading}
                  className="mt-3.5 w-full min-h-[44px] px-4 py-2.5 bg-[#38312B] active:bg-[#2B2520] text-[#FBF9F7] rounded-xl text-[13.5px] font-medium transition-colors flex items-center justify-center cursor-pointer"
                >
                  {getBookReadActionLabel(currentBook.status)}
                </button>
              </div>

              {/* DESKTOP HEADER (>= md) — Preserved */}
              <div className="hidden md:flex gap-5 p-6 pb-5 border-b border-neutral-100 bg-neutral-50/40 shrink-0">
                <div className="book-spine-effect flex-shrink-0 w-24 h-36 rounded-none overflow-hidden bg-neutral-100 shadow-md">
                  {currentBook.coverImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={currentBook.coverImage} alt={currentBook.title} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-neutral-400">
                      <BookOpen size={26} className="stroke-[1.5]" aria-hidden="true" />
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="text-xl font-bold text-neutral-900 leading-tight tracking-tight line-clamp-2">{currentBook.title}</h2>
                      <p className="text-xs text-neutral-500 mt-0.5 font-medium truncate">by <span className="text-neutral-800 font-semibold">{currentBook.author}</span></p>
                      {series && (
                        <span className="inline-block text-[10px] font-semibold bg-neutral-100 text-neutral-600 px-2 py-0.5 rounded-full mt-1 border border-neutral-200/60 truncate max-w-[180px]">
                          {series.name}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button
                        type="button"
                        onClick={handleToggleFavorite}
                        aria-label={currentBook.favorite ? 'Remove from favorites' : 'Add to favorites'}
                        className={`p-1.5 rounded-full transition cursor-pointer ${currentBook.favorite ? 'text-red-500' : 'text-gray-300 hover:text-gray-500'}`}
                      >
                        <Heart size={16} fill={currentBook.favorite ? 'currentColor' : 'none'} />
                      </button>
                      <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close"
                        className="p-1.5 rounded-full text-gray-400 hover:text-gray-700 transition cursor-pointer"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  </div>

                  {/* Status */}
                  <div className="flex flex-wrap gap-2 mt-3">
                    {(Object.keys(STATUS_LABELS) as Book['status'][]).map((s) => (
                      <button
                        type="button"
                        key={s}
                        onClick={() => handleStatusChange(s)}
                        className={`text-xs font-medium px-2.5 py-1 rounded-full transition cursor-pointer ${
                          currentBook.status === s
                            ? 'bg-neutral-900 text-white'
                            : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200/80'
                        }`}
                      >
                        {STATUS_LABELS[s]}
                      </button>
                    ))}
                  </div>

                  {/* Read-only Progress */}
                  {currentBook.status === 'reading' && (
                    <div className="mt-3">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 bg-gray-200 rounded-full h-2">
                          <div
                            className="h-full bg-gray-800 rounded-full transition-all"
                            style={{ width: `${currentBook.progress}%` }}
                          />
                        </div>
                        <span className="text-xs text-gray-600 font-medium tabular-nums">
                          {currentBook.progress}%
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Rating */}
                  {currentBook.status === 'finished' && (
                    <div className="flex items-center gap-1 mt-2">
                      {[1, 2, 3, 4, 5].map((star) => {
                        const isFilled = hasRealBookRating(currentBook.rating) && (currentBook.rating || 0) >= star
                        return (
                          <button
                            type="button"
                            key={star}
                            onClick={() => updateBook(currentBook.id, { rating: star })}
                            aria-label={`Rate ${star} out of 5`}
                            className={`transition cursor-pointer ${
                              isFilled
                                ? 'text-amber-500'
                                : 'text-neutral-300 hover:text-neutral-500'
                            }`}
                          >
                            <Star size={14} fill={isFilled ? 'currentColor' : 'none'} className="stroke-[1.75]" />
                          </button>
                        )
                      })}
                      <span className="text-[11px] text-neutral-500 ml-1 tabular-nums">
                        {hasRealBookRating(currentBook.rating) ? `${currentBook.rating}/5` : 'Not rated'}
                      </span>
                    </div>
                  )}

                  {/* Action: Open Reader */}
                  <div className="mt-4 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleStartOrContinueReading}
                      className="flex items-center gap-2 px-4 py-2 bg-neutral-900 hover:bg-neutral-800 text-white rounded-xl text-xs font-semibold shadow-sm hover:shadow-md hover:scale-[1.02] active:scale-[0.98] transition-all cursor-pointer"
                    >
                      <BookOpen size={13} />
                      <span>{getBookReadActionLabel(currentBook.status)}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* MOBILE INTERNAL NAVIGATION (< md): Uniform 4-column tabs, subtle dot on Quotes only */}
              <div className="md:hidden grid grid-cols-4 border-b border-[#EAE4DE] bg-[#FFFFFF] px-2 shrink-0">
                {tabs.map((tab) => {
                  const isActive = activeTab === tab.key
                  const showQuoteDot = tab.key === 'quotes' && quotes.length > 0
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActiveTab(tab.key)}
                      className={`relative min-h-[44px] flex items-center justify-center text-[13px] border-b-2 transition-colors -mb-px cursor-pointer ${
                        isActive
                          ? 'border-[#38312B] text-[#38312B] font-semibold'
                          : 'border-transparent text-[#81766D] font-normal active:text-[#38312B]'
                      }`}
                    >
                      <span className="relative inline-flex items-center">
                        {tab.label}
                        {showQuoteDot && (
                          <span
                            aria-label="Has saved quotes"
                            className="absolute -top-0.5 -right-2.5 w-1.5 h-1.5 rounded-full bg-[#38312B]"
                          />
                        )}
                      </span>
                    </button>
                  )
                })}
              </div>

              {/* DESKTOP TABS (>= md) — Preserved */}
              <div className="hidden md:flex border-b border-neutral-100 px-6 gap-2 pt-2 bg-neutral-50/20 overflow-x-auto no-scrollbar shrink-0">
                {tabs.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveTab(tab.key)}
                    className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-all -mb-px cursor-pointer shrink-0 ${
                      activeTab === tab.key
                        ? 'border-neutral-900 text-neutral-900'
                        : 'border-transparent text-neutral-400 hover:text-neutral-700'
                    }`}
                  >
                    {tab.label}
                    {tab.count !== undefined && tab.count > 0 && (
                      <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full ${
                        activeTab === tab.key ? 'bg-neutral-900 text-white' : 'bg-neutral-100 text-neutral-500'
                      }`}>
                        {tab.count}
                      </span>
                    )}
                  </button>
                ))}
              </div>

              {/* Tab content */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6">
                {activeTab === 'info' && (
                  <div className="space-y-4">
                    {currentBook.description && (
                      <div>
                        <h3 className="text-[11px] md:text-xs font-semibold text-[#81766D] md:text-gray-500 uppercase tracking-wide mb-1.5">
                          Synopsis
                        </h3>
                        <p className="text-[14px] text-[#38312B]/90 md:text-gray-700 leading-relaxed">
                          {currentBook.description}
                        </p>
                      </div>
                    )}

                    {/* MOBILE (< md): Editorial Book Details */}
                    <div className="md:hidden pt-4 border-t border-[#EAE4DE] space-y-3.5">
                      <h3 className="text-[11px] font-semibold text-[#81766D] uppercase tracking-wider">
                        Book details
                      </h3>

                      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                        <div className="min-w-0">
                          <dt className="text-[11.5px] text-[#81766D] leading-tight">Started</dt>
                          <dd className="text-[13.5px] font-medium text-[#38312B] leading-snug tabular-nums mt-0.5">
                            {formatEditorialDate(currentBook.dateStarted)}
                          </dd>
                        </div>

                        {currentBook.status === 'finished' && currentBook.dateFinished && (
                          <div className="min-w-0">
                            <dt className="text-[11.5px] text-[#81766D] leading-tight">Finished</dt>
                            <dd className="text-[13.5px] font-medium text-[#38312B] leading-snug tabular-nums mt-0.5">
                              {formatEditorialDate(currentBook.dateFinished)}
                            </dd>
                          </div>
                        )}

                        {readingDurationLabel && (
                          <div className="min-w-0 col-span-2">
                            <dt className="text-[11.5px] text-[#81766D] leading-tight">Reading duration</dt>
                            <dd className="text-[13.5px] font-medium text-[#38312B] leading-snug tabular-nums mt-0.5">
                              {readingDurationLabel}
                            </dd>
                          </div>
                        )}
                      </dl>
                    </div>

                    {/* DESKTOP (>= md): Clean reading dates & duration grid */}
                    <div className="hidden md:grid grid-cols-2 gap-3">
                      {currentBook.dateStarted && (
                        <div className="bg-gray-50 rounded-xl p-3">
                          <p className="text-xs text-gray-500">Started</p>
                          <p className="font-semibold text-gray-900">
                            {formatEditorialDate(currentBook.dateStarted)}
                          </p>
                        </div>
                      )}
                      {currentBook.status === 'finished' && currentBook.dateFinished && (
                        <div className="bg-gray-50 rounded-xl p-3">
                          <p className="text-xs text-gray-500">Finished</p>
                          <p className="font-semibold text-gray-900">
                            {formatEditorialDate(currentBook.dateFinished)}
                          </p>
                        </div>
                      )}
                      {readingDurationLabel && (
                        <div className="bg-gray-50 rounded-xl p-3 col-span-2">
                          <p className="text-xs text-gray-500">Reading duration</p>
                          <p className="font-semibold text-gray-900 tabular-nums">
                            {readingDurationLabel}
                          </p>
                        </div>
                      )}
                    </div>

                    {(readingHistorySummary.totalCount > 0 || currentBook.status === 'finished') && (
                      <div className="pt-4 border-t border-[#EAE4DE] md:border-neutral-100 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-[11px] font-semibold text-[#81766D] uppercase tracking-wider">
                            Reading History
                          </h3>
                          {readingHistorySummary.totalCount > 0 && (
                            <span className="text-[11px] text-[#A49A91] tabular-nums">
                              {readingHistorySummary.totalCount}{' '}
                              {readingHistorySummary.totalCount === 1 ? 'read' : 'reads'}
                            </span>
                          )}
                        </div>

                        {readingHistorySummary.visibleCycles.length > 0 && (
                          <div className="grid grid-cols-1 gap-2.5">
                            {readingHistorySummary.visibleCycles.map((cycle) => {
                              const cycleDur = formatReadingDurationDays(
                                computeReadingDurationDays(cycle.startedAt, cycle.finishedAt)
                              )
                              const hasCycleRating = hasRealBookRating(cycle.rating)
                              return (
                                <article
                                  key={cycle.id || `cycle-${cycle.cycleNumber}`}
                                  className="rounded-xl bg-[#FAF8F5] md:bg-neutral-50/70 border border-[#EAE4DE] md:border-neutral-200/80 px-3.5 py-3 space-y-1.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className="font-serif md:font-sans text-[14px] md:text-xs font-semibold text-[#38312B] md:text-neutral-900">
                                        {formatCycleOrdinal(cycle.cycleNumber)}
                                      </span>
                                      {!cycle.finishedAt && (
                                        <span className="text-[10.5px] font-medium text-[#81766D] bg-[#FFFFFF] border border-[#EAE4DE] px-1.5 py-0.5 rounded-full">
                                          In progress
                                        </span>
                                      )}
                                    </div>
                                    {hasCycleRating && (
                                      <div
                                        className="flex items-center gap-0.5 text-amber-500 shrink-0"
                                        aria-label={`Rated ${cycle.rating} out of 5`}
                                      >
                                        {[1, 2, 3, 4, 5].map((star) => (
                                          <Star
                                            key={star}
                                            size={12}
                                            fill={(cycle.rating || 0) >= star ? 'currentColor' : 'none'}
                                            className={(cycle.rating || 0) >= star ? 'text-amber-500' : 'text-[#DFD8D0]'}
                                          />
                                        ))}
                                      </div>
                                    )}
                                  </div>

                                  <p className="text-[11.5px] text-[#81766D] md:text-neutral-500 tabular-nums">
                                    {cycle.startedAt ? formatEditorialDate(cycle.startedAt) : '—'}
                                    {' — '}
                                    {cycle.finishedAt ? formatEditorialDate(cycle.finishedAt) : 'In progress'}
                                    {cycleDur ? ` · ${cycleDur}` : ''}
                                  </p>

                                  {cycle.personalReview && cycle.personalReview.trim() !== '' && (
                                    <p className="text-xs text-[#38312B]/85 md:text-neutral-700 leading-relaxed line-clamp-2 pt-0.5">
                                      {cycle.personalReview}
                                    </p>
                                  )}
                                </article>
                              )
                            })}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          {readingHistorySummary.hasMore ? (
                            <button
                              type="button"
                              onClick={() => setShowFullHistoryModal(true)}
                              className="text-xs font-medium text-[#38312B] md:text-neutral-800 hover:underline decoration-[#C4BBB2] cursor-pointer"
                            >
                              View all reading history
                            </button>
                          ) : (
                            <span />
                          )}

                          {currentBook.status === 'finished' && !hasOpenCycle && (
                            <button
                              type="button"
                              disabled={isStartingReread}
                              onClick={() => handleStartReread(false)}
                              className="min-h-[36px] px-3.5 py-1.5 rounded-xl border border-[#EAE4DE] md:border-neutral-200 bg-[#FFFFFF] hover:bg-[#FAF8F5] md:hover:bg-neutral-50 text-xs font-medium text-[#38312B] md:text-neutral-800 disabled:opacity-50 transition cursor-pointer"
                            >
                              {isStartingReread ? 'Starting...' : 'Read again'}
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* MOBILE (< md): Discreet descriptive digital-book info block without redundant Open reader button */}
                    <div className="md:hidden pt-3 border-t border-[#EAE4DE]">
                      <p className="text-[13px] font-medium text-[#38312B]">
                        {currentBook.fileUrl || currentBook.filePath
                          ? `Digital book (${currentBook.format?.toUpperCase() || 'EBOOK'})`
                          : 'No file attached'}
                      </p>
                      <p className="text-[12.5px] text-[#81766D] mt-0.5 leading-relaxed">
                        {currentBook.fileUrl || currentBook.filePath
                          ? 'Available for full-screen reading with automatic progress sync.'
                          : 'Use Continue to open the reader and attach an .epub or .pdf file.'}
                      </p>
                    </div>

                    {/* DESKTOP (>= md): Preserved digital book block */}
                    <div className="hidden md:flex bg-gray-50 border border-gray-100 rounded-xl p-4 items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold text-gray-900">
                          {currentBook.fileUrl || currentBook.filePath ? `Digital book (${currentBook.format?.toUpperCase() || 'EBOOK'})` : 'No file attached'}
                        </p>
                        <p className="text-[11px] text-gray-500">
                          {currentBook.fileUrl || currentBook.filePath
                            ? 'You can read this book full screen and save your progress.'
                            : 'Open the reader to select and upload an .epub or .pdf file.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onClose()
                          openReader(currentBook)
                        }}
                        className="flex items-center gap-2 bg-gray-900 hover:bg-gray-800 text-white text-xs font-semibold px-4 py-2 rounded-xl transition cursor-pointer"
                      >
                        <BookOpen size={14} />
                        <span>Open reader</span>
                      </button>
                    </div>

                    {/* Bottom Actions: Edit + Delete book */}
                    <div className="pt-4 border-t border-[#EAE4DE] md:border-gray-100 flex items-center justify-between gap-3">
                      {!confirmDelete ? (
                        <>
                          <button
                            type="button"
                            onClick={handleStartEdit}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 -ml-3 rounded-xl text-[13.5px] font-medium text-[#38312B] md:text-neutral-800 active:bg-[#F6F2EE] md:hover:bg-neutral-100 transition cursor-pointer"
                          >
                            <Pencil size={14} className="text-[#81766D] md:text-neutral-500" />
                            <span>Edit</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setConfirmDelete(true)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-2.5 py-1.5 -mr-2.5 rounded-xl text-[13px] font-normal text-red-600/90 md:text-red-500 hover:text-red-700 transition cursor-pointer"
                          >
                            <Trash2 size={14} />
                            <span>Delete book</span>
                          </button>
                        </>
                      ) : (
                        <div className="flex items-center justify-end gap-3 w-full">
                          <span className="text-sm text-red-600 font-medium">Are you sure?</span>
                          <button
                            type="button"
                            onClick={handleDelete}
                            className="min-h-[36px] bg-red-500 text-white text-xs font-medium px-3 py-1.5 rounded-lg hover:bg-red-600 transition cursor-pointer"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(false)}
                            className="min-h-[36px] px-2 text-xs text-[#81766D] md:text-gray-500 hover:text-gray-700 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {activeTab === 'notes' && <NotesList bookId={currentBook.id} />}
                {activeTab === 'quotes' && <QuotesList bookId={currentBook.id} />}
                {activeTab === 'sessions' && <SessionLogger bookId={currentBook.id} />}
              </div>
            </>
          )}
          </motion.div>
        </div>
      </AnimatePresence>

      <FinishBookModal
        open={showFinishModal}
        bookTitle={currentBook.title}
        dateStarted={currentBook.dateStarted}
        initialDateFinished={currentBook.dateFinished}
        initialRating={currentBook.rating}
        isSubmitting={isFinishingBook}
        submitError={finishModalError}
        onConfirm={handleConfirmFinish}
        onCancel={handleCancelFinish}
      />

      <ReadingHistoryModal
        open={showFullHistoryModal}
        book={currentBook}
        onClose={() => setShowFullHistoryModal(false)}
      />
    </>
  )
}
