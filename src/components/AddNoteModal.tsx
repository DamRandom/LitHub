'use client'

import { useEffect, useMemo, useState } from 'react'
import { Loader2, Search, X } from 'lucide-react'
import { useApp } from '@/lib/context'
import { useModalScrollLock } from '@/lib/use-modal-scroll-lock'

interface AddNoteModalProps {
  open: boolean
  fixedBookId?: string
  onClose: () => void
}

export default function AddNoteModal({
  open,
  fixedBookId,
  onClose,
}: AddNoteModalProps) {
  const { data, addNote } = useApp()

  const [selectedBookId, setSelectedBookId] = useState<string>(fixedBookId || '')
  const [bookSearch, setBookSearch] = useState('')
  const [text, setText] = useState('')
  const [page, setPage] = useState('')
  const [chapter, setChapter] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setSelectedBookId(fixedBookId || data.books[0]?.id || '')
    setBookSearch('')
    setText('')
    setPage('')
    setChapter('')
    setError(null)
    setIsSaving(false)
  }, [open, fixedBookId, data.books])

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
      setError('Note content is required.')
      return
    }

    let parsedPage: number | undefined
    if (page.trim() !== '') {
      const n = Number(page.trim())
      if (!Number.isInteger(n) || n < 0) {
        setError('Page must be a valid non-negative integer.')
        return
      }
      parsedPage = n
    }

    setIsSaving(true)
    setError(null)
    const created = await addNote({
      bookId: targetBookId,
      text: trimmedText,
      page: parsedPage,
      chapter: chapter.trim() ? chapter.trim().slice(0, 200) : undefined,
      source: 'manual',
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
        className="w-full max-w-md rounded-2xl bg-[#FFFFFF] border border-[#EAE4DE] lithub-surface-lg overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#EAE4DE]">
          <div className="min-w-0">
            <h3
              id="add-note-modal-title"
              className="font-serif text-xl font-semibold text-[#38312B] leading-tight"
            >
              Add note
            </h3>
            {fixedBook && (
              <p className="text-xs text-[#81766D] mt-1 truncate">
                {fixedBook.title}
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

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium"
            >
              {error}
            </div>
          )}

          {!fixedBookId && (
            <div className="space-y-2">
              <label
                htmlFor="manual-note-book"
                className="block text-xs font-medium text-[#38312B]"
              >
                Book
              </label>
              {data.books.length > 5 && (
                <div className="relative">
                  <Search
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A49A91]"
                  />
                  <input
                    type="text"
                    value={bookSearch}
                    onChange={(e) => setBookSearch(e.target.value)}
                    placeholder="Search books by title or author..."
                    className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl bg-[#FAF8F5] border border-[#EAE4DE] text-xs text-[#38312B] placeholder:text-[#A49A91] focus:outline-none focus:ring-2 focus:ring-[#A49A91]"
                  />
                </div>
              )}
              <select
                id="manual-note-book"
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

          <div>
            <label
              htmlFor="manual-note-text"
              className="block text-xs font-medium text-[#38312B] mb-1.5"
            >
              Note
            </label>
            <textarea
              id="manual-note-text"
              rows={4}
              required
              maxLength={10000}
              value={text}
              disabled={isSaving}
              onChange={(e) => {
                setError(null)
                setText(e.target.value)
              }}
              placeholder="Write your note..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAF8F5] border border-[#EAE4DE] text-sm text-[#38312B] placeholder:text-[#A49A91] focus:outline-none focus:ring-2 focus:ring-[#A49A91] resize-none leading-relaxed"
            />
          </div>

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

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#EAE4DE]">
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
              <span>{isSaving ? 'Saving...' : 'Save note'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
