'use client'

import { useState } from 'react'
import { Plus, Pencil, Trash2, Check, X } from 'lucide-react'
import { useApp } from '@/lib/context'
import AddNoteModal from './AddNoteModal'

interface Props {
  bookId: string
}

function formatNoteDate(raw?: string): string {
  if (!raw) return ''
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function NotesList({ bookId }: Props) {
  const { data, updateNote, deleteNote } = useApp()
  const notes = [...data.notes]
    .filter((n) => n.bookId === bookId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

  const [addModalOpen, setAddModalOpen] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [editPage, setEditPage] = useState('')
  const [editChapter, setEditChapter] = useState('')

  function startEdit(note: { id: string; text: string; page?: number; chapter?: string }) {
    setEditId(note.id)
    setEditText(note.text)
    setEditPage(note.page !== undefined && note.page !== null ? String(note.page) : '')
    setEditChapter(note.chapter || '')
  }

  function saveEdit(id: string) {
    if (!editText.trim()) return
    const parsedPage = editPage.trim() !== '' ? parseInt(editPage.trim(), 10) : undefined
    updateNote(id, {
      text: editText.trim(),
      page: parsedPage !== undefined && !Number.isNaN(parsedPage) && parsedPage >= 0 ? parsedPage : undefined,
      chapter: editChapter.trim() || undefined,
    })
    setEditId(null)
  }

  return (
    <div className="relative space-y-4">
      {/* Desktop header action (inline, no floating button on desktop) */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-[#81766D] md:text-neutral-500 tabular-nums">
          {notes.length} {notes.length === 1 ? 'note' : 'notes'}
        </p>
        <button
          type="button"
          onClick={() => setAddModalOpen(true)}
          className="hidden md:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium transition cursor-pointer"
        >
          <Plus size={13} />
          <span>Add note</span>
        </button>
      </div>

      {/* Notes list */}
      {notes.length === 0 ? (
        <div className="text-center py-8 px-4 rounded-2xl bg-[#FAF8F5] md:bg-neutral-50/70 border border-[#EAE4DE] md:border-neutral-200/80">
          <p className="text-sm font-medium text-[#38312B] md:text-neutral-800">No notes yet</p>
          <p className="text-xs text-[#81766D] md:text-neutral-500 mt-1">
            Capture thoughts or bring in notes from outside LitHub.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {notes.map((note) => (
            <div
              key={note.id}
              className="group bg-[#FFFFFF] border border-[#EAE4DE] rounded-xl p-4 lithub-surface-sm lithub-surface-sm-interactive"
            >
              {editId === note.id ? (
                <div className="space-y-2.5">
                  <textarea
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    rows={3}
                    className="w-full text-sm text-[#38312B] md:text-neutral-800 border border-[#EAE4DE] md:border-neutral-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#A49A91] resize-none"
                    autoFocus
                  />
                  <div className="grid grid-cols-2 gap-2">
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
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => saveEdit(note.id)}
                      className="flex items-center gap-1 text-xs bg-[#38312B] md:bg-neutral-900 text-white px-3 py-1.5 rounded-lg cursor-pointer"
                    >
                      <Check size={12} /> Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditId(null)}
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
                  <div className="flex items-center justify-between gap-2 mt-2.5">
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
          ))}
        </div>
      )}

      {/* Mobile contextual floating Add Note button (editorial espresso, not blue) */}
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
        fixedBookId={bookId}
        onClose={() => setAddModalOpen(false)}
      />
    </div>
  )
}
