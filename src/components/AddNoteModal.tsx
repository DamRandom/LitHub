'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { ImagePlus, Loader2, Search, Trash2, X } from 'lucide-react'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth-context'
import { formatLocalDateKey } from '@/lib/reading-streak'
import { uploadQuoteImage, validateQuoteImageFile } from '@/lib/quote-image-upload'
import { useModalScrollLock } from '@/lib/use-modal-scroll-lock'

interface AddNoteModalProps {
  open: boolean
  mode?: 'note' | 'quote'
  fixedBookId?: string
  onClose: () => void
}

export default function AddNoteModal({
  open,
  mode = 'note',
  fixedBookId,
  onClose,
}: AddNoteModalProps) {
  const { data, addNote, addQuote } = useApp()
  const { isGuest } = useAuth()
  const isQuoteMode = mode === 'quote'

  const [selectedBookId, setSelectedBookId] = useState<string>(fixedBookId || '')
  const [bookSearch, setBookSearch] = useState('')
  const [text, setText] = useState('')
  const [reflection, setReflection] = useState('')
  const [dateKey, setDateKey] = useState<string>(() => formatLocalDateKey(new Date()))
  const [page, setPage] = useState('')
  const [chapter, setChapter] = useState('')
  const [pendingFile, setPendingFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setSelectedBookId(fixedBookId || data.books[0]?.id || '')
    setBookSearch('')
    setText('')
    setReflection('')
    setDateKey(formatLocalDateKey(new Date()))
    setPage('')
    setChapter('')
    setPendingFile(null)
    setPreviewUrl(null)
    setError(null)
    setIsSaving(false)
  }, [open, mode, fixedBookId, data.books])

  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl)
      }
    }
  }, [previewUrl])

  useModalScrollLock(open, () => {
    if (!isSaving) onClose()
  })

  const fixedBook = useMemo(
    () => (fixedBookId ? data.books.find((b) => b.id === fixedBookId) ?? null : null),
    [fixedBookId, data.books]
  )

  const filteredBooks = useMemo(() => {
    const q = bookSearch.trim().toLowerCase()
    if (!q) return data.books
    return data.books.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        (b.author || '').toLowerCase().includes(q)
    )
  }, [data.books, bookSearch])

  if (!open) return null

  const handleSelectPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    const validationError = validateQuoteImageFile(file)
    if (validationError) {
      setError(validationError)
      return
    }
    if (previewUrl && previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl)
    }
    setError(null)
    setPendingFile(file)
    setPreviewUrl(URL.createObjectURL(file))
  }

  const handleRemovePhoto = () => {
    if (previewUrl && previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl)
    }
    setPendingFile(null)
    setPreviewUrl(null)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSaving) return

    const targetBookId = fixedBookId || selectedBookId
    if (!targetBookId) {
      setError('Please select a book.')
      return
    }
    const trimmedText = text.trim()
    if (!trimmedText) {
      setError(isQuoteMode ? 'Quote text is required.' : 'Note content is required.')
      return
    }

    if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      setError('Please select a valid date.')
      return
    }

    let parsedPage: number | undefined
    if (!isQuoteMode && page.trim() !== '') {
      const n = Number(page.trim())
      if (!Number.isInteger(n) || n < 0) {
        setError('Page must be a valid non-negative integer.')
        return
      }
      parsedPage = n
    }

    setIsSaving(true)
    setError(null)

    let uploadedImageUrl = ''
    if (pendingFile) {
      const uploadRes = await uploadQuoteImage(pendingFile, isGuest)
      if (!uploadRes.ok || !uploadRes.imageUrl) {
        setError(uploadRes.error || 'Could not upload photo.')
        setIsSaving(false)
        return
      }
      uploadedImageUrl = uploadRes.imageUrl
    }

    // Store noon UTC for the chosen calendar date so local timezone rendering never shifts the day
    const createdAtIso = `${dateKey}T12:00:00.000Z`

    if (isQuoteMode) {
      const created = await addQuote({
        bookId: targetBookId,
        text: trimmedText,
        favorite: false,
        imageUrl: uploadedImageUrl || undefined,
        createdAt: createdAtIso,
      })
      setIsSaving(false)
      if (!created) {
        setError('Could not save quote. Please try again.')
        return
      }
      onClose()
      return
    }

    const created = await addNote({
      bookId: targetBookId,
      text: trimmedText,
      reflection: reflection.trim() ? reflection.trim().slice(0, 5000) : null,
      imageUrl: uploadedImageUrl || undefined,
      page: parsedPage,
      chapter: chapter.trim() ? chapter.trim().slice(0, 200) : undefined,
      source: 'manual',
      createdAt: createdAtIso,
    })
    setIsSaving(false)

    if (!created) {
      setError('Could not save note. Please try again.')
      return
    }

    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-[125] bg-neutral-950/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-hidden overscroll-none"
      onClick={() => {
        if (!isSaving) onClose()
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-note-modal-title"
    >
      <div
        className="w-full max-w-md max-h-[90dvh] rounded-2xl bg-[#FFFFFF] border border-[#EAE4DE] lithub-surface-lg flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#EAE4DE] shrink-0">
          <div className="min-w-0">
            <h3
              id="add-note-modal-title"
              className="font-serif text-xl font-semibold text-[#38312B] leading-tight"
            >
              {isQuoteMode ? 'Add quote' : 'Add note'}
            </h3>
            {fixedBook && (
              <p className="text-xs text-[#81766D] mt-1 truncate">
                {fixedBook.title} — {fixedBook.author}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Close"
            className="p-1.5 rounded-full text-[#81766D] hover:text-[#38312B] hover:bg-[#F6F2EE] disabled:opacity-50 transition cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4">
            {error && (
              <div
                role="alert"
                className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium"
              >
                {error}
              </div>
            )}

            {/* 1. BOOK (required) */}
            {!fixedBookId && (
              <div className="space-y-2">
                <label
                  htmlFor="manual-entry-book"
                  className="block text-xs font-medium text-[#38312B]"
                >
                  Book
                </label>
                {data.books.length > 5 && (
                  <div className="relative group">
                    <Search
                      size={14}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A49A91] group-focus-within:text-[#38312B] transition-colors pointer-events-none"
                    />
                    <input
                      type="text"
                      value={bookSearch}
                      onChange={(e) => setBookSearch(e.target.value)}
                      placeholder="Search books by title or author..."
                      className="w-full min-h-[40px] pl-8.5 pr-3 py-1.5 border-0 border-b border-[#DDD5CC] focus:border-[#38312B] rounded-t-lg rounded-b-none bg-[#F7F4EF]/80 focus:bg-[#F5F1EB] shadow-[inset_0_2px_4px_rgba(56,49,43,0.045)] focus:shadow-[inset_0_2px_5px_rgba(56,49,43,0.075)] text-xs text-[#38312B] placeholder:text-[#A49A91] focus:outline-none transition-all"
                    />
                  </div>
                )}
                <select
                  id="manual-entry-book"
                  required
                  value={selectedBookId}
                  disabled={isSaving || filteredBooks.length === 0}
                  onChange={(e) => {
                    setError(null)
                    setSelectedBookId(e.target.value)
                  }}
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FAF8F5] border border-[#EAE4DE] text-sm text-[#38312B] focus:outline-none focus:ring-2 focus:ring-[#A49A91]"
                >
                  {filteredBooks.length === 0 ? (
                    <option value="">No matching books</option>
                  ) : (
                    filteredBooks.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title} — {b.author}
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            {/* 2. TEXT (required) */}
            <div>
              <label
                htmlFor="manual-entry-text"
                className="block text-xs font-medium text-[#38312B] mb-1.5"
              >
                {isQuoteMode ? 'Quote' : 'Note'}
              </label>
              <textarea
                id="manual-entry-text"
                rows={4}
                required
                maxLength={isQuoteMode ? 5000 : 10000}
                value={text}
                disabled={isSaving}
                onChange={(e) => {
                  setError(null)
                  setText(e.target.value)
                }}
                placeholder={isQuoteMode ? 'Write the quote excerpt...' : 'Write your note...'}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAF8F5] border border-[#EAE4DE] text-sm text-[#38312B] placeholder:text-[#A49A91] focus:outline-none focus:ring-2 focus:ring-[#A49A91] resize-none leading-relaxed"
              />
            </div>

            {/* PERSONAL REFLECTION (Notes mode ONLY) */}
            {!isQuoteMode && (
              <div>
                <label
                  htmlFor="manual-entry-reflection"
                  className="block text-xs font-medium text-[#38312B] mb-1.5"
                >
                  Personal reflection <span className="text-[#A49A91] font-normal">(optional)</span>
                </label>
                <textarea
                  id="manual-entry-reflection"
                  rows={2}
                  maxLength={5000}
                  value={reflection}
                  disabled={isSaving}
                  onChange={(e) => setReflection(e.target.value)}
                  placeholder="Add your own interpretation or reflection..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAF8F5] border border-[#EAE4DE] text-sm text-[#38312B] placeholder:text-[#A49A91] focus:outline-none focus:ring-2 focus:ring-[#A49A91] resize-none leading-relaxed"
                />
              </div>
            )}

            {/* 3. PHOTO (optional) */}
            <div>
              <span className="block text-xs font-medium text-[#38312B] mb-1.5">
                Photo <span className="text-[#A49A91] font-normal">(optional)</span>
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={handleSelectPhoto}
                className="hidden"
              />
              {previewUrl ? (
                <div className="relative rounded-xl overflow-hidden border border-[#EAE4DE] bg-[#FAF8F5]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={previewUrl}
                    alt="Selected preview"
                    className="w-full max-h-48 object-cover"
                  />
                  <button
                    type="button"
                    onClick={handleRemovePhoto}
                    disabled={isSaving}
                    aria-label="Remove photo"
                    className="absolute top-2 right-2 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-full bg-neutral-900/75 text-white hover:bg-neutral-900 transition cursor-pointer"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isSaving}
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-dashed border-[#D8CFC6] bg-[#FAF8F5]/70 hover:bg-[#F3EFE8] text-xs font-medium text-[#81766D] hover:text-[#38312B] inline-flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  <ImagePlus size={15} />
                  <span>Add photo</span>
                </button>
              )}
            </div>

            {/* 4. DATE (defaults to today, editable) */}
            <div>
              <label
                htmlFor="manual-entry-date"
                className="block text-xs font-medium text-[#38312B] mb-1.5"
              >
                Date
              </label>
              <input
                id="manual-entry-date"
                type="date"
                required
                value={dateKey}
                disabled={isSaving}
                onChange={(e) => {
                  setError(null)
                  setDateKey(e.target.value)
                }}
                className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-[#FAF8F5] border border-[#EAE4DE] text-sm text-[#38312B] focus:outline-none focus:ring-2 focus:ring-[#A49A91]"
              />
            </div>

            {/* Optional Page & Chapter for Notes mode */}
            {!isQuoteMode && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="manual-note-page"
                    className="block text-xs font-medium text-[#38312B] mb-1.5"
                  >
                    Page <span className="text-[#A49A91] font-normal">(optional)</span>
                  </label>
                  <input
                    id="manual-note-page"
                    type="number"
                    min={0}
                    step={1}
                    value={page}
                    disabled={isSaving}
                    onChange={(e) => {
                      setError(null)
                      setPage(e.target.value)
                    }}
                    placeholder="e.g. 142"
                    className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-[#FAF8F5] border border-[#EAE4DE] text-sm text-[#38312B] placeholder:text-[#A49A91] focus:outline-none focus:ring-2 focus:ring-[#A49A91]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="manual-note-chapter"
                    className="block text-xs font-medium text-[#38312B] mb-1.5"
                  >
                    Chapter <span className="text-[#A49A91] font-normal">(optional)</span>
                  </label>
                  <input
                    id="manual-note-chapter"
                    type="text"
                    maxLength={200}
                    value={chapter}
                    disabled={isSaving}
                    onChange={(e) => setChapter(e.target.value)}
                    placeholder="e.g. Chapter 4"
                    className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-[#FAF8F5] border border-[#EAE4DE] text-sm text-[#38312B] placeholder:text-[#A49A91] focus:outline-none focus:ring-2 focus:ring-[#A49A91]"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="px-5 py-3.5 border-t border-[#EAE4DE] bg-[#FFFFFF] flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="min-h-[40px] px-4 py-2 rounded-xl text-sm font-medium text-[#81766D] hover:text-[#38312B] hover:bg-[#F6F2EE] disabled:opacity-50 transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving || !text.trim() || (!fixedBookId && !selectedBookId)}
              className="min-h-[40px] px-5 py-2 rounded-xl bg-[#38312B] hover:bg-[#2B2520] disabled:opacity-45 text-[#FBF9F7] text-sm font-medium inline-flex items-center justify-center gap-2 transition cursor-pointer"
            >
              {isSaving && <Loader2 size={14} className="animate-spin" />}
              <span>{isSaving ? 'Saving...' : isQuoteMode ? 'Save quote' : 'Save note'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
