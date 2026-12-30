'use client'

import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X, Star, BookOpen, Heart, Trash2, Pencil, Plus, Loader2 } from 'lucide-react'
import { useApp } from '@/lib/context'
import { getBookReadActionLabel } from '@/lib/ui-state'
import { buildStatusTransitionUpdates, EDITABLE_BOOK_STATUS_OPTIONS } from '@/lib/reading-list'
import { Book } from '@/lib/store'
import NotesList from './NotesList'
import QuotesList from './QuotesList'
import SessionLogger from './SessionLogger'

interface Props {
  book: Book
  onClose: () => void
}

const STATUS_LABELS: Record<Book['status'], string> = {
  reading: 'Reading',
  finished: 'Finished',
  unread: 'To Read',
  abandoned: 'Abandoned',
}

const STATUS_COLORS: Record<Book['status'], string> = {
  reading: 'bg-blue-100 text-blue-700',
  finished: 'bg-green-100 text-green-700',
  unread: 'bg-gray-100 text-gray-600',
  abandoned: 'bg-red-100 text-red-700',
}

const LANGUAGE_LABELS: Record<string, string> = {
  en: 'English',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  pt: 'Portuguese',
}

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

function formatLanguageLabel(lang?: string | null): string {
  if (!lang) return ''
  const trimmed = lang.trim()
  const lower = trimmed.toLowerCase()
  return LANGUAGE_LABELS[lower] || trimmed
}

type Tab = 'info' | 'notes' | 'quotes' | 'sessions'

interface EditFormState {
  title: string
  author: string
  description: string
  sagaId: string
  status: Book['status']
  tags: string[]
  pages: string
  publisher: string
  isbn: string
  language: string
  dateStarted: string
}

function buildEditForm(b: Book): EditFormState {
  return {
    title: b.title || '',
    author: b.author || '',
    description: b.description || '',
    sagaId: b.sagaId || '',
    status: b.status || 'unread',
    tags: Array.isArray(b.tags) ? [...b.tags] : [],
    pages: b.pages > 0 ? String(b.pages) : '',
    publisher: b.publisher || '',
    isbn: b.isbn || '',
    language: b.language || '',
    dateStarted: b.dateStarted ? b.dateStarted.slice(0, 10) : '',
  }
}

export default function BookDetailModal({ book, onClose }: Props) {
  const { updateBook, deleteBook, data, openReader } = useApp()
  const currentBook = data.books.find((b) => b.id === book.id) || book

  const [activeTab, setActiveTab] = useState<Tab>('info')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const [editForm, setEditForm] = useState<EditFormState>(() => buildEditForm(currentBook))
  const [tagInput, setTagInput] = useState('')
  const [isSavingEdit, setIsSavingEdit] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  const collection = data.collections.find((c) => c.id === currentBook.sagaId)
  const quotes = data.quotes.filter((q) => q.bookId === currentBook.id)
  const notes = data.notes.filter((n) => n.bookId === currentBook.id)

  function handleStatusChange(status: Book['status']) {
    const updates: Partial<Book> = { status }
    if (status === 'reading' && !currentBook.dateStarted) {
      updates.dateStarted = new Date().toISOString().slice(0, 10)
    }
    if (status === 'finished') {
      updates.progress = 100
      if (!currentBook.dateFinished) updates.dateFinished = new Date().toISOString().slice(0, 10)
    }
    updateBook(currentBook.id, updates)
  }

  function handleToggleFavorite() {
    updateBook(currentBook.id, { favorite: !currentBook.favorite })
  }

  function handleDelete() {
    deleteBook(currentBook.id)
    onClose()
  }

  function handleStartEdit() {
    setEditForm(buildEditForm(currentBook))
    setTagInput('')
    setEditError(null)
    setConfirmDelete(false)
    setIsEditing(true)
  }

  function handleCancelEdit() {
    setIsEditing(false)
    setEditError(null)
    setTagInput('')
  }

  function handleAddTag() {
    const cleaned = tagInput.trim().replace(/^#/, '')
    if (!cleaned) return
    if (!editForm.tags.some((t) => t.toLowerCase() === cleaned.toLowerCase())) {
      setEditForm((prev) => ({ ...prev, tags: [...prev.tags, cleaned] }))
    }
    setTagInput('')
  }

  function handleRemoveTag(tagToRemove: string) {
    setEditForm((prev) => ({
      ...prev,
      tags: prev.tags.filter((t) => t !== tagToRemove),
    }))
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault()
    if (isSavingEdit) return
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

    const parsedPages = editForm.pages.trim() === '' ? 0 : Number(editForm.pages)
    if (!Number.isInteger(parsedPages) || parsedPages < 0 || parsedPages > 100000) {
      setEditError('Pages must be a valid non-negative whole number.')
      return
    }

    // Include any pending text in tagInput as a tag before saving
    const finalTags = [...editForm.tags]
    const pendingTag = tagInput.trim().replace(/^#/, '')
    if (pendingTag && !finalTags.some((t) => t.toLowerCase() === pendingTag.toLowerCase())) {
      finalTags.push(pendingTag)
    }

    // Build diff-only updates (never sends id, usuario, format, fileUrl, progress, or lastCfi)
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
    const currentTags = Array.isArray(currentBook.tags) ? currentBook.tags : []
    if (JSON.stringify(finalTags) !== JSON.stringify(currentTags)) {
      updates.tags = finalTags
    }
    if (parsedPages !== (currentBook.pages || 0)) {
      updates.pages = parsedPages
    }
    if (editForm.publisher.trim() !== (currentBook.publisher || '')) {
      updates.publisher = editForm.publisher.trim()
    }
    if (editForm.isbn.trim() !== (currentBook.isbn || '')) {
      updates.isbn = editForm.isbn.trim()
    }
    const trimmedLang = editForm.language.trim()
    if (trimmedLang && trimmedLang !== (currentBook.language || '')) {
      updates.language = trimmedLang
    }
    const nextDateStarted = editForm.dateStarted.trim() || null
    const currentDateStarted = currentBook.dateStarted ? currentBook.dateStarted.slice(0, 10) : null
    if (nextDateStarted !== currentDateStarted) {
      updates.dateStarted = nextDateStarted
    }

    // Apply reading status transition rules only when status actually changed
    if (editForm.status !== currentBook.status) {
      const statusUpdates = buildStatusTransitionUpdates(currentBook, editForm.status)
      Object.assign(updates, statusUpdates)
      // Preserve explicit user-entered started date if they also edited it
      if (nextDateStarted !== currentDateStarted) {
        updates.dateStarted = nextDateStarted
      }
    }

    if (Object.keys(updates).length === 0) {
      setIsEditing(false)
      setTagInput('')
      return
    }

    setIsSavingEdit(true)
    const result = await updateBook(currentBook.id, updates)
    setIsSavingEdit(false)

    if (!result.ok) {
      setEditError(result.error || 'Could not save changes. Please try again.')
      return
    }

    setTagInput('')
    setIsEditing(false)
  }

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: 'info', label: 'Info' },
    { key: 'notes', label: 'Notes', count: notes.length },
    { key: 'quotes', label: 'Quotes', count: quotes.length },
    { key: 'sessions', label: 'Sessions' },
  ]

  const formattedFormat =
    currentBook.format === 'physical'
      ? 'Physical'
      : currentBook.format
      ? currentBook.format.toUpperCase()
      : '—'

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 bg-neutral-950/60 backdrop-blur-md flex items-center justify-center z-[100] p-2.5 sm:p-4 animate-fadeIn"
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          className="bg-[#FBF9F7] md:bg-white/95 md:backdrop-blur-2xl rounded-2xl sm:rounded-3xl shadow-[0_25px_60px_-15px_rgba(0,0,0,0.28)] border border-[#EAE4DE] md:border-neutral-200/90 max-w-2xl w-full max-h-[94dvh] sm:max-h-[90vh] flex flex-col overflow-hidden md:ring-1 md:ring-black/5"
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

              <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-6">
                {editError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700 font-medium"
                  >
                    {editError}
                  </div>
                )}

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

                {/* Group 2: Organization */}
                <fieldset className="space-y-3.5 pt-4 border-t border-[#EAE4DE] md:border-neutral-100" disabled={isSavingEdit}>
                  <legend className="text-[11px] font-semibold uppercase tracking-wider text-[#81766D] md:text-neutral-500">
                    Organization
                  </legend>

                  <div>
                    <label htmlFor="edit-book-status" className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1">
                      Reading Status
                    </label>
                    <select
                      id="edit-book-status"
                      value={editForm.status}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, status: e.target.value as Book['status'] }))
                      }
                      className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 text-sm text-[#38312B] md:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400"
                    >
                      {EDITABLE_BOOK_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                      {currentBook.status === 'abandoned' && (
                        <option value="abandoned">Abandoned</option>
                      )}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="edit-book-collection" className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1">
                      Collection
                    </label>
                    <select
                      id="edit-book-collection"
                      value={editForm.sagaId}
                      onChange={(e) => setEditForm((f) => ({ ...f, sagaId: e.target.value }))}
                      className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 text-sm text-[#38312B] md:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400"
                    >
                      <option value="">No collection</option>
                      {data.collections.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="edit-book-tag-input" className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1">
                      Tags
                    </label>
                    {editForm.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mb-2">
                        {editForm.tags.map((tag) => (
                          <span
                            key={tag}
                            className="inline-flex items-center gap-1 text-xs bg-[#F6F2EE] md:bg-neutral-100 text-[#38312B] md:text-neutral-700 border border-[#EAE4DE] md:border-neutral-200 px-2.5 py-1 rounded-full"
                          >
                            <span>#{tag}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveTag(tag)}
                              aria-label={`Remove tag ${tag}`}
                              className="text-[#81766D] hover:text-red-600 transition cursor-pointer p-0.5"
                            >
                              <X size={12} />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <input
                        id="edit-book-tag-input"
                        type="text"
                        value={tagInput}
                        onChange={(e) => setTagInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ',') {
                            e.preventDefault()
                            handleAddTag()
                          }
                        }}
                        className="flex-1 min-w-0 min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 text-sm text-[#38312B] md:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400"
                        placeholder="Add a tag..."
                      />
                      <button
                        type="button"
                        onClick={handleAddTag}
                        className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F2EE] md:bg-neutral-100 border border-[#EAE4DE] md:border-neutral-200 text-xs font-medium text-[#38312B] md:text-neutral-800 inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Plus size={14} />
                        <span>Add</span>
                      </button>
                    </div>
                  </div>
                </fieldset>

                {/* Group 3: Publication details */}
                <fieldset className="space-y-3.5 pt-4 border-t border-[#EAE4DE] md:border-neutral-100" disabled={isSavingEdit}>
                  <legend className="text-[11px] font-semibold uppercase tracking-wider text-[#81766D] md:text-neutral-500">
                    Publication details
                  </legend>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="edit-book-publisher" className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1">
                        Publisher
                      </label>
                      <input
                        id="edit-book-publisher"
                        type="text"
                        value={editForm.publisher}
                        onChange={(e) => setEditForm((f) => ({ ...f, publisher: e.target.value }))}
                        className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 text-sm text-[#38312B] md:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400"
                        placeholder="e.g. Penguin"
                      />
                    </div>

                    <div>
                      <label htmlFor="edit-book-isbn" className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1">
                        ISBN
                      </label>
                      <input
                        id="edit-book-isbn"
                        type="text"
                        value={editForm.isbn}
                        onChange={(e) => setEditForm((f) => ({ ...f, isbn: e.target.value }))}
                        className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 text-sm text-[#38312B] md:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400"
                        placeholder="978-..."
                      />
                    </div>

                    <div>
                      <label htmlFor="edit-book-language" className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1">
                        Language
                      </label>
                      <input
                        id="edit-book-language"
                        type="text"
                        value={editForm.language}
                        onChange={(e) => setEditForm((f) => ({ ...f, language: e.target.value }))}
                        className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 text-sm text-[#38312B] md:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400"
                        placeholder="en, es..."
                      />
                    </div>

                    <div>
                      <label htmlFor="edit-book-pages" className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1">
                        Pages
                      </label>
                      <input
                        id="edit-book-pages"
                        type="number"
                        min={0}
                        max={100000}
                        value={editForm.pages}
                        onChange={(e) => setEditForm((f) => ({ ...f, pages: e.target.value }))}
                        className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 text-sm text-[#38312B] md:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400"
                        placeholder="0"
                      />
                    </div>

                    <div>
                      <label htmlFor="edit-book-started" className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1">
                        Started
                      </label>
                      <input
                        id="edit-book-started"
                        type="date"
                        value={editForm.dateStarted}
                        onChange={(e) => setEditForm((f) => ({ ...f, dateStarted: e.target.value }))}
                        className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 text-sm text-[#38312B] md:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400"
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1">
                        Format
                      </span>
                      <div className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F2EE]/80 md:bg-neutral-50 border border-[#EAE4DE] md:border-neutral-200 text-sm text-[#81766D] md:text-neutral-500 flex items-center justify-between">
                        <span className="font-medium text-[#38312B]/80 md:text-neutral-700">{formattedFormat}</span>
                        <span className="text-[11px] text-[#A49A91]">Read-only</span>
                      </div>
                    </div>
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
                  {isSavingEdit && <Loader2 size={15} className="animate-spin" />}
                  <span>{isSavingEdit ? 'Saving...' : 'Save changes'}</span>
                </button>
              </div>
            </form>
          ) : (
            <>
              {/* MOBILE EDITORIAL HEADER (< md) */}
              <div className="md:hidden px-4 pt-3.5 pb-4 border-b border-[#EAE4DE] bg-[#FFFFFF] shrink-0">
                <div className="flex gap-3.5 items-start">
                  {/* Left: Cover image */}
                  <div className="w-[92px] flex-shrink-0 aspect-[2/3] rounded-xl overflow-hidden bg-[#F6F2EE] border border-[#EAE4DE]/80 shadow-[0_4px_14px_rgba(56,49,43,0.1)]">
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
                      {collection && (
                        <p className="text-[14.5px] font-medium text-[#5A5047] mt-0.5 leading-snug">
                          {collection.name}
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
                  onClick={() => {
                    onClose()
                    openReader(currentBook)
                  }}
                  className="mt-3.5 w-full min-h-[44px] px-4 py-2.5 bg-[#38312B] active:bg-[#2B2520] text-[#FBF9F7] rounded-xl text-[13.5px] font-medium transition-colors flex items-center justify-center cursor-pointer"
                >
                  {getBookReadActionLabel(currentBook.status)}
                </button>
              </div>

              {/* DESKTOP HEADER (>= md) — Preserved */}
              <div className="hidden md:flex gap-5 p-6 pb-5 border-b border-neutral-100 bg-neutral-50/40 shrink-0">
                <div className="book-spine-effect flex-shrink-0 w-24 h-36 rounded-lg overflow-hidden bg-neutral-100 shadow-md">
                  {currentBook.coverImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={currentBook.coverImage} alt={currentBook.title} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-3xl">📖</div>
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="text-xl font-bold text-neutral-900 leading-tight tracking-tight line-clamp-2">{currentBook.title}</h2>
                      <p className="text-xs text-neutral-500 mt-0.5 font-medium truncate">by <span className="text-neutral-800 font-semibold">{currentBook.author}</span></p>
                      {collection && (
                        <span className="inline-block text-[10px] font-semibold bg-neutral-100 text-neutral-600 px-2 py-0.5 rounded-full mt-1 border border-neutral-200/60 truncate max-w-[180px]">
                          {collection.name}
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
                            ? STATUS_COLORS[s] + ' ring-2 ring-offset-1 ring-current'
                            : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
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
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          type="button"
                          key={star}
                          onClick={() => updateBook(currentBook.id, { rating: star })}
                          className={`transition cursor-pointer ${(currentBook.rating || 0) >= star ? 'text-neutral-900' : 'text-neutral-200 hover:text-neutral-400'}`}
                        >
                          <Star size={14} fill="currentColor" />
                        </button>
                      ))}
                      <span className="text-[11px] text-gray-400 ml-1">
                        {currentBook.rating ? `${currentBook.rating}/5` : 'Not rated'}
                      </span>
                    </div>
                  )}

                  {/* Action: Open Reader */}
                  <div className="mt-4 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClose()
                        openReader(currentBook)
                      }}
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
              <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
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

                    {/* MOBILE (< md): Editorial Book Details (no individual cards, no input-like borders) */}
                    <div className="md:hidden pt-4 border-t border-[#EAE4DE] space-y-3.5">
                      <h3 className="text-[11px] font-semibold text-[#81766D] uppercase tracking-wider">
                        Book details
                      </h3>

                      <dl className="space-y-3">
                        <div className="grid grid-cols-3 gap-x-3 gap-y-3">
                          <div className="min-w-0">
                            <dt className="text-[11.5px] text-[#81766D] leading-tight">Pages</dt>
                            <dd className="text-[13.5px] font-medium text-[#38312B] leading-snug tabular-nums mt-0.5">
                              {currentBook.pages > 0 ? currentBook.pages : '—'}
                            </dd>
                          </div>
                          <div className="min-w-0">
                            <dt className="text-[11.5px] text-[#81766D] leading-tight">Format</dt>
                            <dd className="text-[13.5px] font-medium text-[#38312B] leading-snug mt-0.5">
                              {formattedFormat}
                            </dd>
                          </div>
                          <div className="min-w-0">
                            <dt className="text-[11.5px] text-[#81766D] leading-tight">Started</dt>
                            <dd className="text-[13px] font-medium text-[#38312B] leading-snug tabular-nums mt-0.5">
                              {formatEditorialDate(currentBook.dateStarted)}
                            </dd>
                          </div>

                          {currentBook.language && (
                            <div className="min-w-0">
                              <dt className="text-[11.5px] text-[#81766D] leading-tight">Language</dt>
                              <dd className="text-[13.5px] font-medium text-[#38312B] leading-snug mt-0.5">
                                {formatLanguageLabel(currentBook.language)}
                              </dd>
                            </div>
                          )}

                          {currentBook.dateFinished && (
                            <div className="min-w-0 col-span-2">
                              <dt className="text-[11.5px] text-[#81766D] leading-tight">Finished</dt>
                              <dd className="text-[13px] font-medium text-[#38312B] leading-snug tabular-nums mt-0.5">
                                {formatEditorialDate(currentBook.dateFinished)}
                              </dd>
                            </div>
                          )}
                        </div>

                        {currentBook.publisher && (
                          <div>
                            <dt className="text-[11.5px] text-[#81766D] leading-tight">Publisher</dt>
                            <dd className="text-[13.5px] font-medium text-[#38312B] leading-snug mt-0.5">
                              {currentBook.publisher}
                            </dd>
                          </div>
                        )}

                        {currentBook.isbn && (
                          <div>
                            <dt className="text-[11.5px] text-[#81766D] leading-tight">ISBN</dt>
                            <dd className="text-[13.5px] font-medium text-[#38312B] leading-snug tabular-nums mt-0.5">
                              {currentBook.isbn}
                            </dd>
                          </div>
                        )}
                      </dl>
                    </div>

                    {/* DESKTOP (>= md): Preserved metadata grid */}
                    <div className="hidden md:grid grid-cols-2 gap-3">
                      {currentBook.pages > 0 && (
                        <div className="bg-gray-50 rounded-xl p-3">
                          <p className="text-xs text-gray-500">Pages</p>
                          <p className="font-semibold text-gray-900">{currentBook.pages}</p>
                        </div>
                      )}
                      {currentBook.format && (
                        <div className="bg-gray-50 rounded-xl p-3">
                          <p className="text-xs text-gray-500">Format</p>
                          <p className="font-semibold text-gray-900 capitalize">{currentBook.format}</p>
                        </div>
                      )}
                      {currentBook.dateStarted && (
                        <div className="bg-gray-50 rounded-xl p-3">
                          <p className="text-xs text-gray-500">Started</p>
                          <p className="font-semibold text-gray-900">{currentBook.dateStarted}</p>
                        </div>
                      )}
                      {currentBook.dateFinished && (
                        <div className="bg-gray-50 rounded-xl p-3">
                          <p className="text-xs text-gray-500">Finished</p>
                          <p className="font-semibold text-gray-900">{currentBook.dateFinished}</p>
                        </div>
                      )}
                      {currentBook.publisher && (
                        <div className="bg-gray-50 rounded-xl p-3 col-span-2">
                          <p className="text-xs text-gray-500">Publisher</p>
                          <p className="font-semibold text-gray-900">{currentBook.publisher}</p>
                        </div>
                      )}
                      {currentBook.isbn && (
                        <div className="bg-gray-50 rounded-xl p-3 col-span-2">
                          <p className="text-xs text-gray-500">ISBN</p>
                          <p className="font-medium text-gray-700 text-sm">{currentBook.isbn}</p>
                        </div>
                      )}
                    </div>

                    {currentBook.tags && currentBook.tags.length > 0 && (
                      <div>
                        <h3 className="text-[11px] md:text-xs font-semibold text-[#81766D] md:text-gray-500 uppercase tracking-wide mb-1.5">
                          Tags
                        </h3>
                        <div className="flex flex-wrap gap-1.5">
                          {currentBook.tags.map((tag) => (
                            <span key={tag} className="text-xs bg-[#F6F2EE] md:bg-gray-100 text-[#81766D] md:text-gray-600 px-2.5 py-1 rounded-full">
                              #{tag}
                            </span>
                          ))}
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
  )
}
