'use client'

import { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Heart,
  Book,
  Pencil,
  Trash2,
  Check,
  X,
  AlertCircle,
  Copy,
  MoreHorizontal,
  RotateCcw,
  ImagePlus,
  Loader2,
  Plus,
} from 'lucide-react'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth-context'
import { resolveAsyncViewState } from '@/lib/ui-state'
import { uploadQuoteImage, validateQuoteImageFile } from '@/lib/quote-image-upload'
import type { Note, Quote } from '@/lib/store'
import AddNoteModal from './AddNoteModal'
import EditorialAddButton from './ui/EditorialAddButton'

interface QuotesProps {
  embeddedInTabs?: boolean
}

function formatQuoteDate(raw?: string): string {
  if (!raw) return ''
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function toDateInputValue(raw?: string): string {
  if (!raw) return ''
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return ''
  return d.toISOString().slice(0, 10)
}

export default function Quotes({ embeddedInTabs = false }: QuotesProps) {
  const {
    data,
    isLoadingData,
    hasLoadedData,
    loadError,
    refresh,
    updateQuote,
    markQuoteAsRead,
    resetQuoteReadCount,
    deleteQuote,
    updateNote,
    deleteNote,
  } = useApp()
  const { isGuest } = useAuth()

  const [sectionTab, setSectionTab] = useState<'quotes' | 'notes'>('quotes')
  const [createModalMode, setCreateModalMode] = useState<'note' | 'quote' | null>(null)
  const [editNoteId, setEditNoteId] = useState<string | null>(null)
  const [editNoteText, setEditNoteText] = useState('')
  const [editNoteReflection, setEditNoteReflection] = useState('')
  const [editNoteDate, setEditNoteDate] = useState('')
  const [editNoteOriginalDate, setEditNoteOriginalDate] = useState('')
  const [editNotePage, setEditNotePage] = useState('')
  const [editNoteChapter, setEditNoteChapter] = useState('')
  const [editNoteImageUrl, setEditNoteImageUrl] = useState('')
  const [editNotePendingFile, setEditNotePendingFile] = useState<File | null>(null)
  const [editNotePreviewUrl, setEditNotePreviewUrl] = useState<string | null>(null)
  const [editNoteImageRemoved, setEditNoteImageRemoved] = useState(false)
  const [editNoteSaving, setEditNoteSaving] = useState(false)
  const [editNoteError, setEditNoteError] = useState<string | null>(null)
  const editNoteFileInputRef = useRef<HTMLInputElement>(null)

  // Edit state (supports text, optional image, and date)
  const [editId, setEditId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [editDate, setEditDate] = useState('')
  const [editOriginalDate, setEditOriginalDate] = useState('')
  const [editImageUrl, setEditImageUrl] = useState<string>('')
  const [editPendingFile, setEditPendingFile] = useState<File | null>(null)
  const [editPreviewUrl, setEditPreviewUrl] = useState<string | null>(null)
  const [editImageRemoved, setEditImageRemoved] = useState(false)
  const [editSaving, setEditSaving] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)
  const editFileInputRef = useRef<HTMLInputElement>(null)

  // Contextual three-dot menu & inline confirmation states
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null)
  const [confirmAction, setConfirmAction] = useState<{
    quoteId: string
    type: 'reset_read' | 'delete'
  } | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [justMarkedReadId, setJustMarkedReadId] = useState<string | null>(null)

  const quotes = [...data.quotes].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  )
  const notes = [...data.notes].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  )

  // Close contextual menu on outside click or Escape
  useEffect(() => {
    if (!menuOpenId) return
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest('[data-quote-menu]')) return
      setMenuOpenId(null)
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpenId(null)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [menuOpenId])

  // Revoke object preview URL on cleanup
  useEffect(() => {
    return () => {
      if (editPreviewUrl && editPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(editPreviewUrl)
      }
    }
  }, [editPreviewUrl])

  function startEdit(quote: Quote) {
    setMenuOpenId(null)
    setConfirmAction(null)
    const dateVal = toDateInputValue(quote.createdAt)
    setEditId(quote.id)
    setEditText(quote.text)
    setEditDate(dateVal)
    setEditOriginalDate(dateVal)
    setEditImageUrl(quote.imageUrl || '')
    setEditPendingFile(null)
    setEditPreviewUrl(null)
    setEditImageRemoved(false)
    setEditError(null)
  }

  function cancelEdit() {
    if (editPreviewUrl && editPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(editPreviewUrl)
    }
    setEditId(null)
    setEditText('')
    setEditImageUrl('')
    setEditPendingFile(null)
    setEditPreviewUrl(null)
    setEditImageRemoved(false)
    setEditError(null)
  }

  function handleSelectEditImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    const err = validateQuoteImageFile(file)
    if (err) {
      setEditError(err)
      return
    }
    setEditError(null)
    if (editPreviewUrl && editPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(editPreviewUrl)
    }
    setEditPendingFile(file)
    setEditPreviewUrl(URL.createObjectURL(file))
    setEditImageRemoved(false)
  }

  function handleRemoveEditImage() {
    if (editPreviewUrl && editPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(editPreviewUrl)
    }
    setEditPendingFile(null)
    setEditPreviewUrl(null)
    setEditImageUrl('')
    setEditImageRemoved(true)
    setEditError(null)
  }

  async function saveEdit(quote: Quote) {
    const trimmed = editText.trim()
    if (!trimmed) {
      setEditError('Quote text cannot be empty.')
      return
    }

    setEditSaving(true)
    setEditError(null)

    let nextImageUrl: string | undefined = undefined
    if (editPendingFile) {
      const uploadRes = await uploadQuoteImage(editPendingFile, isGuest)
      if (!uploadRes.ok || !uploadRes.imageUrl) {
        setEditError(uploadRes.error || 'Could not upload image.')
        setEditSaving(false)
        return
      }
      nextImageUrl = uploadRes.imageUrl
    } else if (editImageRemoved) {
      nextImageUrl = ''
    }

    const updates: Partial<Quote> = { text: trimmed }
    if (nextImageUrl !== undefined) {
      updates.imageUrl = nextImageUrl
    }
    if (editDate && editDate !== editOriginalDate) {
      updates.createdAt = `${editDate}T12:00:00.000Z`
    }

    await updateQuote(quote.id, updates)
    setEditSaving(false)
    cancelEdit()
  }

  async function handleCopyQuote(quote: Quote) {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(quote.text)
      }
      setCopiedId(quote.id)
      setTimeout(() => {
        setCopiedId((prev) => (prev === quote.id ? null : prev))
      }, 1800)
    } catch {
      /* ignore clipboard permission errors */
    }
  }

  async function handleMarkAsRead(quote: Quote) {
    setJustMarkedReadId(quote.id)
    setTimeout(() => {
      setJustMarkedReadId((prev) => (prev === quote.id ? null : prev))
    }, 900)
    await markQuoteAsRead(quote.id)
  }

  async function handleConfirmModalAction() {
    if (!confirmAction) return
    const { quoteId, type } = confirmAction
    setConfirmAction(null)
    if (type === 'reset_read') {
      await resetQuoteReadCount(quoteId)
    } else {
      await deleteQuote(quoteId)
    }
  }

  const viewState = resolveAsyncViewState({
    isLoading: isLoadingData,
    hasLoaded: hasLoadedData,
    error: loadError,
    itemCount: sectionTab === 'notes' ? notes.length : quotes.length,
  })

  function startGlobalNoteEdit(note: Note) {
    if (editNotePreviewUrl && editNotePreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(editNotePreviewUrl)
    }
    const dateVal = toDateInputValue(note.createdAt)
    setEditNoteId(note.id)
    setEditNoteText(note.text)
    setEditNoteReflection(note.reflection || '')
    setEditNoteDate(dateVal)
    setEditNoteOriginalDate(dateVal)
    setEditNotePage(note.page !== undefined && note.page !== null ? String(note.page) : '')
    setEditNoteChapter(note.chapter || '')
    setEditNoteImageUrl(note.imageUrl || '')
    setEditNotePendingFile(null)
    setEditNotePreviewUrl(null)
    setEditNoteImageRemoved(false)
    setEditNoteError(null)
  }

  function cancelGlobalNoteEdit() {
    if (editNotePreviewUrl && editNotePreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(editNotePreviewUrl)
    }
    setEditNoteId(null)
    setEditNotePendingFile(null)
    setEditNotePreviewUrl(null)
    setEditNoteImageRemoved(false)
    setEditNoteError(null)
  }

  function handleSelectGlobalNoteImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const err = validateQuoteImageFile(file)
    if (err) {
      setEditNoteError(err)
      return
    }
    if (editNotePreviewUrl && editNotePreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(editNotePreviewUrl)
    }
    setEditNoteError(null)
    setEditNotePendingFile(file)
    setEditNotePreviewUrl(URL.createObjectURL(file))
    setEditNoteImageRemoved(false)
  }

  async function saveGlobalNoteEdit(id: string) {
    if (!editNoteText.trim() || editNoteSaving) return
    setEditNoteSaving(true)
    setEditNoteError(null)

    let nextImageUrl: string | undefined
    if (editNotePendingFile) {
      const uploadRes = await uploadQuoteImage(editNotePendingFile, isGuest)
      if (!uploadRes.ok || !uploadRes.imageUrl) {
        setEditNoteError(uploadRes.error || 'Could not upload photo.')
        setEditNoteSaving(false)
        return
      }
      nextImageUrl = uploadRes.imageUrl
    } else if (editNoteImageRemoved) {
      nextImageUrl = ''
    }

    const parsedPage = editNotePage.trim() !== '' ? parseInt(editNotePage.trim(), 10) : undefined
    await updateNote(id, {
      text: editNoteText.trim(),
      reflection: editNoteReflection.trim() ? editNoteReflection.trim().slice(0, 5000) : null,
      page: parsedPage !== undefined && !Number.isNaN(parsedPage) && parsedPage >= 0 ? parsedPage : undefined,
      chapter: editNoteChapter.trim() || undefined,
      ...(nextImageUrl !== undefined ? { imageUrl: nextImageUrl } : {}),
      ...(editNoteDate && editNoteDate !== editNoteOriginalDate
        ? { createdAt: `${editNoteDate}T12:00:00.000Z` }
        : {}),
    })
    setEditNoteSaving(false)
    cancelGlobalNoteEdit()
  }

  return (
    <section className="relative py-1 md:py-4 px-0 md:px-2 max-w-2xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-3">
        {!embeddedInTabs ? (
          <header>
            <h1 className="font-serif md:font-sans text-[28px] md:text-2xl font-semibold md:font-bold text-[#38312B] md:text-neutral-900 leading-[1.15] tracking-tight">
              {sectionTab === 'notes' ? 'Your Notes' : 'Your Quotes'}
            </h1>
            <p className="text-[#81766D] md:text-neutral-500 text-[14px] md:text-[13px] mt-1 md:mt-0.5 leading-snug">
              {sectionTab === 'notes'
                ? 'Personal notes across your library'
                : 'Your favorite excerpts & reflections'}
            </p>
          </header>
        ) : (
          <header className="hidden md:block">
            <h2 className="text-2xl font-bold text-neutral-900 tracking-tight">
              {sectionTab === 'notes' ? 'Your Notes' : 'Your Quotes'}
            </h2>
            <p className="text-neutral-500 text-[13px] mt-0.5">
              {sectionTab === 'notes'
                ? 'Personal notes across your library'
                : 'Your favorite excerpts & reflections'}
            </p>
          </header>
        )}

        <EditorialAddButton
          label={sectionTab === 'notes' ? 'Add note' : 'Add quote'}
          onClick={() => setCreateModalMode(sectionTab === 'notes' ? 'note' : 'quote')}
          className="hidden md:inline-flex"
        />
      </div>

      {/* Editorial Quotes / Notes switcher */}
      <div className="flex items-center gap-5 border-b border-[#EAE4DE] md:border-neutral-200/80">
        <button
          type="button"
          onClick={() => setSectionTab('quotes')}
          className={`pb-2.5 text-sm font-medium border-b-2 -mb-px transition cursor-pointer ${
            sectionTab === 'quotes'
              ? 'border-[#38312B] md:border-neutral-900 text-[#38312B] md:text-neutral-900'
              : 'border-transparent text-[#81766D] md:text-neutral-500 hover:text-[#38312B]'
          }`}
        >
          Quotes <span className="text-xs opacity-70 tabular-nums">({quotes.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSectionTab('notes')}
          className={`pb-2.5 text-sm font-medium border-b-2 -mb-px transition cursor-pointer ${
            sectionTab === 'notes'
              ? 'border-[#38312B] md:border-neutral-900 text-[#38312B] md:text-neutral-900'
              : 'border-transparent text-[#81766D] md:text-neutral-500 hover:text-[#38312B]'
          }`}
        >
          Notes <span className="text-xs opacity-70 tabular-nums">({notes.length})</span>
        </button>
      </div>

      {sectionTab === 'notes' ? (
        viewState === 'loading' ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2.5">
            <div className="w-6 h-6 border-2 border-[#38312B] md:border-neutral-800 border-t-transparent rounded-full animate-spin" />
            <p className="text-xs text-[#81766D] md:text-neutral-500">Loading notes…</p>
          </div>
        ) : viewState === 'error' ? (
          <div className="text-center py-10 px-4 md:bg-neutral-50/60 md:rounded-3xl md:border md:border-neutral-200">
            <AlertCircle size={22} className="text-[#8A2C2C] mx-auto mb-2 stroke-[1.7]" />
            <h3 className="font-serif md:font-sans text-base font-semibold text-[#38312B] md:text-neutral-900">
              Could not load notes
            </h3>
            <p className="text-[13px] text-[#81766D] md:text-neutral-500 max-w-sm mx-auto mt-1 mb-4">
              {loadError}
            </p>
            <button
              type="button"
              onClick={() => refresh()}
              className="min-h-[40px] px-4 py-2 bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white rounded-xl text-xs font-medium cursor-pointer"
            >
              Try again
            </button>
          </div>
        ) : viewState === 'empty' ? (
          <div className="text-center py-12 px-4 border-t border-[#EAE4DE] md:border md:border-dashed md:border-neutral-200 md:rounded-2xl md:bg-neutral-50/50">
            <h3 className="font-serif md:font-sans text-[17px] font-semibold text-[#38312B] md:text-neutral-900">
              No notes yet
            </h3>
            <p className="text-[13.5px] text-[#81766D] md:text-neutral-500 max-w-sm mx-auto mt-1 leading-relaxed">
              Add manual notes for any book in your library, even without an EPUB or PDF file.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {notes.map((note) => {
              const book = data.books.find((b) => b.id === note.bookId)
              const isEditingNote = editNoteId === note.id
              return (
                <article
                  key={note.id}
                  className="group bg-[#FFFFFF] border border-[#EAE4DE] rounded-2xl p-4 lithub-surface-sm lithub-surface-sm-interactive space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-serif md:font-sans text-[15px] font-semibold text-[#38312B] md:text-neutral-900 truncate">
                        {book?.title || 'Untitled book'}
                      </p>
                      {book?.author && (
                        <p className="text-xs text-[#81766D] md:text-neutral-500 truncate">
                          {book.author}
                        </p>
                      )}
                    </div>
                    <span className="text-[11.5px] text-[#A49A91] md:text-neutral-400 shrink-0 tabular-nums">
                      {formatQuoteDate(note.createdAt)}
                    </span>
                  </div>

                  {isEditingNote ? (
                    <div className="space-y-2.5">
                      {editNoteError && (
                        <p className="text-xs text-red-600 font-medium">{editNoteError}</p>
                      )}
                      <textarea
                        value={editNoteText}
                        onChange={(e) => setEditNoteText(e.target.value)}
                        rows={3}
                        placeholder="Write your note..."
                        className="w-full text-sm text-[#38312B] border border-[#EAE4DE] rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#A49A91] resize-none"
                        autoFocus
                      />
                      <textarea
                        value={editNoteReflection}
                        onChange={(e) => setEditNoteReflection(e.target.value)}
                        rows={2}
                        placeholder="Personal reflection (optional)"
                        className="w-full text-xs text-[#38312B] border border-[#EAE4DE] rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#A49A91] resize-none"
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="date"
                          value={editNoteDate}
                          onChange={(e) => setEditNoteDate(e.target.value)}
                          aria-label="Note date"
                          className="text-xs text-[#38312B] border border-[#EAE4DE] rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#A49A91]"
                        />
                        <input
                          type="number"
                          min={0}
                          value={editNotePage}
                          onChange={(e) => setEditNotePage(e.target.value)}
                          placeholder="Page (optional)"
                          className="text-xs text-[#38312B] border border-[#EAE4DE] rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#A49A91]"
                        />
                        <input
                          type="text"
                          value={editNoteChapter}
                          onChange={(e) => setEditNoteChapter(e.target.value)}
                          placeholder="Chapter (optional)"
                          className="text-xs text-[#38312B] border border-[#EAE4DE] rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#A49A91]"
                        />
                      </div>
                      <div>
                        <input
                          ref={editNoteFileInputRef}
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          onChange={handleSelectGlobalNoteImage}
                          className="hidden"
                        />
                        {(editNotePreviewUrl || (!editNoteImageRemoved ? editNoteImageUrl : '')) ? (
                          <div className="relative rounded-xl overflow-hidden border border-[#EAE4DE]">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={editNotePreviewUrl || editNoteImageUrl}
                              alt="Note photo"
                              className="w-full max-h-48 object-cover"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                setEditNotePendingFile(null)
                                setEditNotePreviewUrl(null)
                                setEditNoteImageRemoved(true)
                              }}
                              aria-label="Remove photo"
                              className="absolute top-2 right-2 p-1.5 rounded-full bg-neutral-900/75 text-white cursor-pointer"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => editNoteFileInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 text-xs text-[#81766D] hover:text-[#38312B] px-3 py-1.5 rounded-lg border border-dashed border-[#D8CFC6] cursor-pointer"
                          >
                            <ImagePlus size={13} />
                            <span>Add photo</span>
                          </button>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={editNoteSaving || !editNoteText.trim()}
                          onClick={() => saveGlobalNoteEdit(note.id)}
                          className="flex items-center gap-1 text-xs bg-[#38312B] md:bg-neutral-900 text-white px-3 py-1.5 rounded-lg disabled:opacity-50 cursor-pointer"
                        >
                          {editNoteSaving ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                          Save
                        </button>
                        <button
                          type="button"
                          disabled={editNoteSaving}
                          onClick={cancelGlobalNoteEdit}
                          className="flex items-center gap-1 text-xs text-[#81766D] hover:text-[#38312B] px-2 py-1.5 cursor-pointer"
                        >
                          <X size={12} /> Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="text-sm text-[#38312B] md:text-neutral-800 leading-relaxed whitespace-pre-wrap">
                        {note.text}
                      </p>
                      {note.reflection && note.reflection.trim() !== '' && (
                        <div className="pl-3 border-l-2 border-[#EAE4DE] space-y-0.5">
                          <p className="text-[10.5px] font-medium uppercase tracking-wider text-[#A49A91]">
                            Personal reflection
                          </p>
                          <p className="text-xs text-[#81766D] md:text-neutral-600 leading-relaxed whitespace-pre-wrap">
                            {note.reflection}
                          </p>
                        </div>
                      )}
                      {note.imageUrl && note.imageUrl.trim() !== '' && (
                        <div className="rounded-xl overflow-hidden border border-[#EAE4DE]">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={note.imageUrl}
                            alt="Note photo"
                            loading="lazy"
                            decoding="async"
                            className="w-full max-h-64 object-cover"
                          />
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#81766D] md:text-neutral-500">
                          {note.page !== undefined && note.page !== null && (
                            <span className="tabular-nums">p. {note.page}</span>
                          )}
                          {note.chapter && <span>{note.chapter}</span>}
                        </div>
                        <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition">
                          <button
                            type="button"
                            onClick={() => startGlobalNoteEdit(note)}
                            aria-label="Edit note"
                            className="min-w-[36px] min-h-[36px] flex items-center justify-center text-[#81766D] hover:text-[#38312B] rounded-lg hover:bg-[#F6F2EE] transition cursor-pointer"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteNote(note.id)}
                            aria-label="Delete note"
                            className="min-w-[36px] min-h-[36px] flex items-center justify-center text-[#81766D] hover:text-red-600 rounded-lg hover:bg-red-50 transition cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </article>
              )
            })}
          </div>
        )
      ) : viewState === 'loading' ? (
        <div className="py-12 flex flex-col items-center justify-center gap-2.5">
          <div className="w-6 h-6 border-2 border-[#38312B] md:border-neutral-800 border-t-transparent rounded-full animate-spin" />
          <p className="text-xs text-[#81766D] md:text-neutral-500">Loading quotes…</p>
        </div>
      ) : viewState === 'error' ? (
        <div className="text-center py-10 px-4 md:bg-neutral-50/60 md:rounded-3xl md:border md:border-neutral-200">
          <AlertCircle size={22} className="text-[#8A2C2C] mx-auto mb-2 stroke-[1.7]" />
          <h3 className="font-serif md:font-sans text-base font-semibold text-[#38312B] md:text-neutral-900">
            Could not load quotes
          </h3>
          <p className="text-[13px] text-[#81766D] md:text-neutral-500 max-w-sm mx-auto mt-1 mb-4">
            {loadError}
          </p>
          <button
            type="button"
            onClick={() => refresh()}
            className="min-h-[40px] px-4 py-2 bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white rounded-xl text-xs font-medium cursor-pointer"
          >
            Try again
          </button>
        </div>
      ) : viewState === 'empty' ? (
        <div className="text-center py-12 px-4 border-t border-[#EAE4DE] md:border md:border-dashed md:border-neutral-200 md:rounded-2xl md:bg-neutral-50/50">
          <h3 className="font-serif md:font-sans text-[17px] font-semibold text-[#38312B] md:text-neutral-900">
            No quotes yet
          </h3>
          <p className="text-[13.5px] text-[#81766D] md:text-neutral-500 max-w-sm mx-auto mt-1 leading-relaxed">
            Save your favorite excerpts and visual notes while reading or from any book&apos;s details.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[#EAE4DE] md:divide-neutral-200/80">
          <AnimatePresence>
            {quotes.map((quote, i) => {
              const book = data.books.find((b) => b.id === quote.bookId)
              const isEditing = editId === quote.id
              const readCount = quote.readCount ?? 0
              const formattedDate = formatQuoteDate(quote.createdAt)
              const activeEditPreview = editPreviewUrl || (!editImageRemoved ? editImageUrl : '')
              const isMenuOpen = menuOpenId === quote.id
              const isCopied = copiedId === quote.id
              const isJustRead = justMarkedReadId === quote.id

              return (
                <motion.article
                  layout
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  transition={{ duration: 0.2, delay: Math.min(i * 0.03, 0.12) }}
                  key={quote.id}
                  className="py-6 first:pt-2 space-y-4"
                >
                  {/* 1. Book Info + Creation Date */}
                  <div className="flex items-center justify-between gap-3">
                    {book ? (
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-9 h-[54px] flex-shrink-0 bg-[#F6F2EE] rounded-none overflow-hidden relative shadow-[0_2px_6px_rgba(56,49,43,0.1)]">
                          {book.coverImage?.trim() ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={book.coverImage}
                              alt={book.title}
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[#A49A91]">
                              <Book size={13} />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-serif md:font-sans text-[15.5px] font-semibold text-[#38312B] md:text-neutral-900 leading-snug truncate">
                            {book.title}
                          </p>
                          <p className="text-[13px] text-[#81766D] md:text-neutral-500 truncate mt-0.5">
                            {book.author}
                            {quote.page ? ` · p. ${quote.page}` : ''}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="min-w-0 flex-1" />
                    )}

                    {formattedDate && (
                      <time
                        dateTime={quote.createdAt}
                        className="text-[12px] text-[#A49A91] md:text-neutral-400 shrink-0 tabular-nums"
                      >
                        {formattedDate}
                      </time>
                    )}
                  </div>

                  {isEditing ? (
                    <div className="space-y-3 bg-[#FFFFFF] border border-[#EAE4DE] lithub-surface-sm rounded-2xl p-4">
                      {editError && (
                        <p className="text-xs text-[#8A2C2C] bg-[#FDF2F2] border border-[#F5D0D0] rounded-xl px-3 py-2">
                          {editError}
                        </p>
                      )}

                      {/* Optional Image Editor */}
                      <div className="space-y-2">
                        <input
                          ref={editFileInputRef}
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          onChange={handleSelectEditImage}
                          className="hidden"
                        />

                        {activeEditPreview ? (
                          <div className="space-y-2">
                            <div className="relative rounded-xl overflow-hidden bg-[#F6F2EE] border border-[#EAE4DE]">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={activeEditPreview}
                                alt="Quote attachment preview"
                                className="w-full h-auto max-h-[360px] object-contain mx-auto"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => editFileInputRef.current?.click()}
                                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F4EFEA] text-[#38312B] text-xs font-medium cursor-pointer"
                              >
                                <ImagePlus size={14} />
                                <span>Replace image</span>
                              </button>
                              <button
                                type="button"
                                onClick={handleRemoveEditImage}
                                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-[#8A2C2C] hover:bg-red-50 cursor-pointer"
                              >
                                <X size={14} />
                                <span>Remove image</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => editFileInputRef.current?.click()}
                            className="min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#EAE4DE] bg-[#FAF8F5] text-xs font-medium text-[#38312B] hover:bg-[#F3EFE8] transition cursor-pointer"
                          >
                            <ImagePlus size={14} className="text-[#81766D]" />
                            <span>Add optional image</span>
                          </button>
                        )}
                      </div>

                      <textarea
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        rows={4}
                        className="w-full text-[16px] text-[#38312B] border border-[#EAE4DE] rounded-xl px-3.5 py-2.5 bg-[#FAF8F5] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#A49A91] resize-y font-serif leading-relaxed"
                        autoFocus
                      />

                      <div>
                        <label className="block text-[11px] font-medium text-[#81766D] mb-1">
                          Date
                        </label>
                        <input
                          type="date"
                          value={editDate}
                          onChange={(e) => setEditDate(e.target.value)}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#FAF8F5] border border-[#EAE4DE] text-xs text-[#38312B] focus:outline-none focus:ring-2 focus:ring-[#A49A91]"
                        />
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={editSaving}
                          onClick={() => saveEdit(quote)}
                          className="min-h-[40px] inline-flex items-center gap-1.5 text-xs font-medium bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white px-4 py-2 rounded-xl disabled:opacity-50 cursor-pointer"
                        >
                          {editSaving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                          <span>{editSaving ? 'Saving…' : 'Save changes'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={editSaving}
                          onClick={cancelEdit}
                          className="min-h-[40px] inline-flex items-center gap-1 text-xs font-medium text-[#81766D] px-3 py-2 rounded-xl cursor-pointer"
                        >
                          <X size={14} />
                          <span>Cancel</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* 2. Optional Image (rendered ONLY when present) */}
                      {quote.imageUrl && quote.imageUrl.trim() !== '' && (
                        <div className="w-full overflow-hidden rounded-xl bg-[#F6F2EE]/60">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={quote.imageUrl}
                            alt={book ? `Visual note from ${book.title}` : 'Quote visual note'}
                            loading="lazy"
                            className="w-full h-auto max-h-[480px] object-contain rounded-xl mx-auto"
                          />
                        </div>
                      )}

                      {/* 3. Full Quote Text (editorial serif, never truncated) */}
                      <blockquote className="font-serif text-[18px] sm:text-[19px] leading-[1.68] text-[#38312B] md:text-neutral-800 whitespace-pre-wrap break-words">
                        {quote.text}
                      </blockquote>

                      {/* 4. Discreet Actions Bar */}
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-1">
                          {/* A. Mark as Read + discreet readCount */}
                          <button
                            type="button"
                            onClick={() => handleMarkAsRead(quote)}
                            aria-label={`Mark quote as read (${readCount} reads)`}
                            className={`min-h-[38px] px-2.5 rounded-xl inline-flex items-center gap-1.5 text-[12.5px] transition-colors cursor-pointer ${
                              isJustRead
                                ? 'bg-[#DDE9DF] text-[#38312B] font-medium'
                                : 'text-[#81766D] hover:text-[#38312B] hover:bg-[#F4EFEA]/80'
                            }`}
                          >
                            <Check size={15} className="stroke-[1.9]" />
                            <span className="tabular-nums">{readCount}</span>
                          </button>

                          {/* B. Favorite */}
                          <button
                            type="button"
                            onClick={() => updateQuote(quote.id, { favorite: !quote.favorite })}
                            aria-label={quote.favorite ? 'Remove from favorites' : 'Add to favorites'}
                            className="min-w-[38px] min-h-[38px] rounded-xl inline-flex items-center justify-center hover:bg-[#F4EFEA]/80 active:scale-105 transition cursor-pointer"
                          >
                            <Heart
                              size={15}
                              fill={quote.favorite ? '#C4534A' : 'none'}
                              className={quote.favorite ? 'text-[#C4534A]' : 'text-[#81766D]'}
                            />
                          </button>

                          {/* C. Copy quote text */}
                          <button
                            type="button"
                            onClick={() => handleCopyQuote(quote)}
                            aria-label="Copy quote text"
                            className={`min-h-[38px] px-2.5 rounded-xl inline-flex items-center gap-1.5 text-[12px] transition-colors cursor-pointer ${
                              isCopied
                                ? 'text-[#38312B] bg-[#F4EFEA] font-medium'
                                : 'text-[#81766D] hover:text-[#38312B] hover:bg-[#F4EFEA]/80'
                            }`}
                          >
                            {isCopied ? <Check size={14} /> : <Copy size={14} />}
                            {isCopied && <span>Copied</span>}
                          </button>
                        </div>

                        {/* Contextual Three-Dot Menu */}
                        <div className="relative" data-quote-menu>
                          <button
                            type="button"
                            onClick={() => setMenuOpenId((prev) => (prev === quote.id ? null : quote.id))}
                            aria-label="More quote options"
                            aria-expanded={isMenuOpen}
                            aria-haspopup="menu"
                            className="min-w-[38px] min-h-[38px] rounded-xl inline-flex items-center justify-center text-[#81766D] hover:text-[#38312B] hover:bg-[#F4EFEA]/80 transition-colors cursor-pointer"
                          >
                            <MoreHorizontal size={17} />
                          </button>

                          {isMenuOpen && (
                            <div
                              role="menu"
                              className="absolute right-0 bottom-full mb-1.5 w-48 bg-[#FFFFFF] border border-[#EAE4DE] rounded-2xl lithub-surface-lg p-1.5 z-40 animate-fadeIn"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => startEdit(quote)}
                                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl text-[13px] text-[#38312B] hover:bg-[#FAF7F4] flex items-center gap-2.5 text-left cursor-pointer"
                              >
                                <Pencil size={14} className="text-[#81766D]" />
                                <span>Edit quote</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMenuOpenId(null)
                                  setConfirmAction({ quoteId: quote.id, type: 'reset_read' })
                                }}
                                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl text-[13px] text-[#38312B] hover:bg-[#FAF7F4] flex items-center gap-2.5 text-left cursor-pointer"
                              >
                                <RotateCcw size={14} className="text-[#81766D]" />
                                <span>Reset read count</span>
                              </button>
                              <div className="my-1 border-t border-[#F0EAE4]" />
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMenuOpenId(null)
                                  setConfirmAction({ quoteId: quote.id, type: 'delete' })
                                }}
                                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl text-[13px] text-[#8A2C2C] hover:bg-red-50/80 flex items-center gap-2.5 text-left cursor-pointer"
                              >
                                <Trash2 size={14} className="text-[#8A2C2C]" />
                                <span>Delete quote</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Inline confirmation for Reset read count or Delete quote */}
                      {confirmAction?.quoteId === quote.id && (
                        <div className="rounded-xl bg-[#FAF8F5] border border-[#EAE4DE] px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 animate-fadeIn">
                          <p className="text-xs text-[#38312B]">
                            {confirmAction.type === 'reset_read'
                              ? 'Reset read count back to 0? Text and image will remain unchanged.'
                              : 'Delete this quote permanently? The book will not be affected.'}
                          </p>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={handleConfirmModalAction}
                              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium cursor-pointer ${
                                confirmAction.type === 'delete'
                                  ? 'bg-[#8A2C2C] text-white'
                                  : 'bg-[#38312B] text-[#FBF9F7]'
                              }`}
                            >
                              {confirmAction.type === 'reset_read' ? 'Reset' : 'Delete'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmAction(null)}
                              className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium text-[#81766D] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </motion.article>
              )
            })}
          </AnimatePresence>
        </div>
      )}
      {/* Mobile contextual floating creation button for both Quotes and Notes tabs */}
      <div className="md:hidden fixed bottom-20 right-4 z-40">
        <button
          type="button"
          onClick={() => setCreateModalMode(sectionTab === 'notes' ? 'note' : 'quote')}
          aria-label={sectionTab === 'notes' ? 'Add note' : 'Add quote'}
          className="inline-flex items-center gap-1.5 min-h-[46px] px-4 py-2.5 rounded-full bg-[#38312B] active:bg-[#2B2520] text-[#FBF9F7] text-xs font-medium shadow-[0_8px_22px_rgba(56,49,43,0.28)] transition cursor-pointer"
        >
          <Plus size={15} />
          <span>{sectionTab === 'notes' ? 'Add note' : 'Add quote'}</span>
        </button>
      </div>

      <AddNoteModal
        open={createModalMode !== null}
        mode={createModalMode ?? 'note'}
        onClose={() => setCreateModalMode(null)}
      />
    </section>
  )
}
