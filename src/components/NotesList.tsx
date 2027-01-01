'use client'

import { useEffect, useRef, useState } from 'react'
import { Plus, Pencil, Trash2, Check, X, ImagePlus, Loader2 } from 'lucide-react'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth-context'
import type { Note } from '@/lib/store'
import { uploadQuoteImage, validateQuoteImageFile } from '@/lib/quote-image-upload'
import AddNoteModal from './AddNoteModal'
import EditorialAddButton from './ui/EditorialAddButton'

interface Props {
  bookId: string
}

function formatNoteDate(raw?: string): string {
  if (!raw) return ''
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })
}

function toDateInputValue(raw?: string): string {
  if (!raw) return ''
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return ''
  return d.toISOString().slice(0, 10)
}

export default function NotesList({ bookId }: Props) {
  const { data, updateNote, deleteNote } = useApp()
  const { isGuest } = useAuth()
  const notes = [...data.notes]
    .filter((n) => n.bookId === bookId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

  const [addModalOpen, setAddModalOpen] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [editReflection, setEditReflection] = useState('')
  const [editDate, setEditDate] = useState('')
  const [editOriginalDate, setEditOriginalDate] = useState('')
  const [editPage, setEditPage] = useState('')
  const [editChapter, setEditChapter] = useState('')
  const [editImageUrl, setEditImageUrl] = useState('')
  const [editPendingFile, setEditPendingFile] = useState<File | null>(null)
  const [editPreviewUrl, setEditPreviewUrl] = useState<string | null>(null)
  const [editImageRemoved, setEditImageRemoved] = useState(false)
  const [editSaving, setEditSaving] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)
  const editFileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    return () => {
      if (editPreviewUrl && editPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(editPreviewUrl)
      }
    }
  }, [editPreviewUrl])

  function startEdit(note: Note) {
    if (editPreviewUrl && editPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(editPreviewUrl)
    }
    const dateVal = toDateInputValue(note.createdAt)
    setEditId(note.id)
    setEditText(note.text)
    setEditReflection(note.reflection || '')
    setEditDate(dateVal)
    setEditOriginalDate(dateVal)
    setEditPage(note.page !== undefined && note.page !== null ? String(note.page) : '')
    setEditChapter(note.chapter || '')
    setEditImageUrl(note.imageUrl || '')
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
    setEditPendingFile(null)
    setEditPreviewUrl(null)
    setEditImageRemoved(false)
    setEditError(null)
  }

  function handleEditPhotoSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const validationErr = validateQuoteImageFile(file)
    if (validationErr) {
      setEditError(validationErr)
      return
    }
    if (editPreviewUrl && editPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(editPreviewUrl)
    }
    setEditError(null)
    setEditPendingFile(file)
    setEditPreviewUrl(URL.createObjectURL(file))
    setEditImageRemoved(false)
  }

  async function saveEdit(id: string) {
    if (!editText.trim() || editSaving) return
    setEditSaving(true)
    setEditError(null)

    let nextImageUrl: string | undefined
    if (editPendingFile) {
      const uploadRes = await uploadQuoteImage(editPendingFile, isGuest)
      if (!uploadRes.ok || !uploadRes.imageUrl) {
        setEditError(uploadRes.error || 'Could not upload photo.')
        setEditSaving(false)
        return
      }
      nextImageUrl = uploadRes.imageUrl
    } else if (editImageRemoved) {
      nextImageUrl = ''
    }

    const parsedPage = editPage.trim() !== '' ? parseInt(editPage.trim(), 10) : undefined
    const updates: Partial<Note> = {
      text: editText.trim(),
      reflection: editReflection.trim() ? editReflection.trim().slice(0, 5000) : null,
      page: parsedPage !== undefined && !Number.isNaN(parsedPage) && parsedPage >= 0 ? parsedPage : undefined,
      chapter: editChapter.trim() || undefined,
      ...(nextImageUrl !== undefined ? { imageUrl: nextImageUrl } : {}),
      ...(editDate && editDate !== editOriginalDate ? { createdAt: `${editDate}T12:00:00.000Z` } : {}),
    }

    await updateNote(id, updates)
    setEditSaving(false)
    cancelEdit()
  }

  return (
    <div className="relative space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-[#81766D] md:text-neutral-500 tabular-nums">
          {notes.length} {notes.length === 1 ? 'note' : 'notes'}
        </p>
        <EditorialAddButton
          label="Add note"
          onClick={() => setAddModalOpen(true)}
          className="hidden md:inline-flex"
        />
      </div>

      {notes.length === 0 ? (
        <div className="text-center py-8 px-4 rounded-2xl bg-[#FAF8F5] md:bg-neutral-50/70 border border-[#EAE4DE] md:border-neutral-200/80">
          <p className="text-sm font-medium text-[#38312B] md:text-neutral-800">No notes yet</p>
          <p className="text-xs text-[#81766D] md:text-neutral-500 mt-1">
            Capture thoughts or bring in notes from outside LitHub.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {notes.map((note) => {
            const activeEditPreview = editPreviewUrl || (!editImageRemoved ? editImageUrl : '')
            return (
              <div
                key={note.id}
                className="group bg-[#FFFFFF] border border-[#EAE4DE] rounded-xl p-4 lithub-surface-sm lithub-surface-sm-interactive space-y-2.5"
              >
                {editId === note.id ? (
                  <div className="space-y-2.5">
                    {editError && (
                      <p className="text-xs text-red-600 font-medium">{editError}</p>
                    )}
                    <textarea
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      rows={3}
                      placeholder="Write your note..."
                      className="w-full text-sm text-[#38312B] md:text-neutral-800 border border-[#EAE4DE] md:border-neutral-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#A49A91] resize-none"
                      autoFocus
                    />
                    <textarea
                      value={editReflection}
                      onChange={(e) => setEditReflection(e.target.value)}
                      rows={2}
                      placeholder="Personal reflection (optional)"
                      className="w-full text-xs text-[#38312B] md:text-neutral-700 border border-[#EAE4DE] md:border-neutral-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#A49A91] resize-none"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="date"
                        value={editDate}
                        onChange={(e) => setEditDate(e.target.value)}
                        aria-label="Note date"
                        className="text-xs text-[#38312B] border border-[#EAE4DE] rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#A49A91]"
                      />
                      <input
                        type="number"
                        min={0}
                        value={editPage}
                        onChange={(e) => setEditPage(e.target.value)}
                        placeholder="Page (optional)"
                        className="text-xs text-[#38312B] border border-[#EAE4DE] rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#A49A91]"
                      />
                      <input
                        type="text"
                        value={editChapter}
                        onChange={(e) => setEditChapter(e.target.value)}
                        placeholder="Chapter (optional)"
                        className="text-xs text-[#38312B] border border-[#EAE4DE] rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#A49A91]"
                      />
                    </div>
                    <div>
                      <input
                        ref={editFileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/gif"
                        onChange={handleEditPhotoSelect}
                        className="hidden"
                      />
                      {activeEditPreview ? (
                        <div className="relative rounded-lg overflow-hidden border border-[#EAE4DE]">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={activeEditPreview} alt="Note attachment" className="w-full max-h-40 object-cover" />
                          <button
                            type="button"
                            onClick={() => {
                              setEditPendingFile(null)
                              setEditPreviewUrl(null)
                              setEditImageRemoved(true)
                            }}
                            aria-label="Remove photo"
                            className="absolute top-1.5 right-1.5 p-1.5 rounded-full bg-neutral-900/75 text-white cursor-pointer"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => editFileInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 text-xs text-[#81766D] hover:text-[#38312B] px-2.5 py-1.5 rounded-lg border border-dashed border-[#D8CFC6] cursor-pointer"
                        >
                          <ImagePlus size={13} />
                          <span>Add photo</span>
                        </button>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={editSaving || !editText.trim()}
                        onClick={() => saveEdit(note.id)}
                        className="flex items-center gap-1 text-xs bg-[#38312B] md:bg-neutral-900 text-white px-3 py-1.5 rounded-lg disabled:opacity-50 cursor-pointer"
                      >
                        {editSaving ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                        Save
                      </button>
                      <button
                        type="button"
                        disabled={editSaving}
                        onClick={cancelEdit}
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
                      <div className="rounded-lg overflow-hidden border border-[#EAE4DE]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={note.imageUrl}
                          alt="Note photo"
                          loading="lazy"
                          decoding="async"
                          className="w-full max-h-60 object-cover"
                        />
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#81766D] md:text-neutral-500">
                        {note.page !== undefined && note.page !== null && (
                          <span className="tabular-nums">p. {note.page}</span>
                        )}
                        {note.chapter && (
                          <span className="truncate max-w-[160px]">{note.chapter}</span>
                        )}
                        <span className="text-[#A49A91] md:text-neutral-400">
                          {formatNoteDate(note.createdAt)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition">
                        <button
                          type="button"
                          onClick={() => startEdit(note)}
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
              </div>
            )
          })}
        </div>
      )}

      {/* Mobile contextual floating Add Note button */}
      <div className="md:hidden sticky bottom-2 pt-2 flex justify-end pointer-events-none">
        <button
          type="button"
          onClick={() => setAddModalOpen(true)}
          aria-label="Add note"
          className="pointer-events-auto inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2.5 rounded-full bg-[#38312B] active:bg-[#2B2520] text-[#FBF9F7] text-xs font-medium shadow-[0_6px_18px_rgba(56,49,43,0.22)] transition cursor-pointer"
        >
          <Plus size={15} />
          <span>Add note</span>
        </button>
      </div>

      <AddNoteModal
        open={addModalOpen}
        mode="note"
        fixedBookId={bookId}
        onClose={() => setAddModalOpen(false)}
      />
    </div>
  )
}
