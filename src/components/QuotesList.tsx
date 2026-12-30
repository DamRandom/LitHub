'use client'

import { useState, useRef, useEffect } from 'react'
import { Plus, Pencil, Trash2, Check, X, Heart, ImagePlus, Loader2 } from 'lucide-react'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth-context'
import { uploadQuoteImage, validateQuoteImageFile } from '@/lib/quote-image-upload'
import type { Quote } from '@/lib/store'

interface Props {
  bookId: string
}

export default function QuotesList({ bookId }: Props) {
  const { data, addQuote, updateQuote, deleteQuote } = useApp()
  const { isGuest } = useAuth()
  const quotes = data.quotes.filter((q) => q.bookId === bookId)

  // New quote form state
  const [newText, setNewText] = useState('')
  const [newPage, setNewPage] = useState('')
  const [newPendingFile, setNewPendingFile] = useState<File | null>(null)
  const [newPreviewUrl, setNewPreviewUrl] = useState<string | null>(null)
  const [isAdding, setIsAdding] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const newFileInputRef = useRef<HTMLInputElement>(null)

  // Edit quote state
  const [editId, setEditId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [editImageUrl, setEditImageUrl] = useState('')
  const [editPendingFile, setEditPendingFile] = useState<File | null>(null)
  const [editPreviewUrl, setEditPreviewUrl] = useState<string | null>(null)
  const [editImageRemoved, setEditImageRemoved] = useState(false)
  const [isSavingEdit, setIsSavingEdit] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)
  const editFileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    return () => {
      if (newPreviewUrl && newPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(newPreviewUrl)
    }
  }, [newPreviewUrl])

  useEffect(() => {
    return () => {
      if (editPreviewUrl && editPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(editPreviewUrl)
    }
  }, [editPreviewUrl])

  function handleSelectNewImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const err = validateQuoteImageFile(file)
    if (err) {
      setFormError(err)
      return
    }
    setFormError(null)
    if (newPreviewUrl && newPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(newPreviewUrl)
    setNewPendingFile(file)
    setNewPreviewUrl(URL.createObjectURL(file))
  }

  function handleRemoveNewImage() {
    if (newPreviewUrl && newPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(newPreviewUrl)
    setNewPendingFile(null)
    setNewPreviewUrl(null)
    setFormError(null)
  }

  async function handleAdd() {
    if (!newText.trim() || isAdding) return
    setIsAdding(true)
    setFormError(null)

    let imageUrl = ''
    if (newPendingFile) {
      const uploaded = await uploadQuoteImage(newPendingFile, isGuest)
      if (!uploaded.ok || !uploaded.imageUrl) {
        setFormError(uploaded.error || 'Could not upload image.')
        setIsAdding(false)
        return
      }
      imageUrl = uploaded.imageUrl
    }

    await addQuote({
      bookId,
      text: newText.trim(),
      page: newPage ? parseInt(newPage, 10) : undefined,
      favorite: false,
      imageUrl: imageUrl || undefined,
    })

    setNewText('')
    setNewPage('')
    handleRemoveNewImage()
    setIsAdding(false)
  }

  function startEdit(quote: Quote) {
    setEditId(quote.id)
    setEditText(quote.text)
    setEditImageUrl(quote.imageUrl || '')
    setEditPendingFile(null)
    setEditPreviewUrl(null)
    setEditImageRemoved(false)
    setEditError(null)
  }

  function cancelEdit() {
    if (editPreviewUrl && editPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(editPreviewUrl)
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
    if (editPreviewUrl && editPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(editPreviewUrl)
    setEditPendingFile(file)
    setEditPreviewUrl(URL.createObjectURL(file))
    setEditImageRemoved(false)
  }

  function handleRemoveEditImage() {
    if (editPreviewUrl && editPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(editPreviewUrl)
    setEditPendingFile(null)
    setEditPreviewUrl(null)
    setEditImageUrl('')
    setEditImageRemoved(true)
    setEditError(null)
  }

  async function saveEdit(quote: Quote) {
    const trimmed = editText.trim()
    if (!trimmed || isSavingEdit) return
    setIsSavingEdit(true)
    setEditError(null)

    let nextImageUrl: string | undefined = undefined
    if (editPendingFile) {
      const uploaded = await uploadQuoteImage(editPendingFile, isGuest)
      if (!uploaded.ok || !uploaded.imageUrl) {
        setEditError(uploaded.error || 'Could not upload image.')
        setIsSavingEdit(false)
        return
      }
      nextImageUrl = uploaded.imageUrl
    } else if (editImageRemoved) {
      nextImageUrl = ''
    }

    const updates: Partial<Quote> = { text: trimmed }
    if (nextImageUrl !== undefined) {
      updates.imageUrl = nextImageUrl
    }

    await updateQuote(quote.id, updates)
    setIsSavingEdit(false)
    cancelEdit()
  }

  return (
    <div className="space-y-4">
      {/* New quote form (text + optional image) */}
      <div className="bg-[#FAF8F5] md:bg-gray-50 border border-[#EAE4DE] md:border-gray-200/80 rounded-xl p-4 space-y-3">
        {formError && (
          <p className="text-xs text-[#8A2C2C] bg-[#FDF2F2] border border-[#F5D0D0] rounded-lg px-3 py-1.5">
            {formError}
          </p>
        )}

        <textarea
          value={newText}
          onChange={(e) => setNewText(e.target.value)}
          placeholder="Write the quote..."
          rows={3}
          className="w-full text-sm text-[#38312B] md:text-gray-800 bg-transparent resize-none focus:outline-none placeholder:text-[#A49A91] md:placeholder:text-gray-400 font-serif"
        />

        <input
          ref={newFileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          onChange={handleSelectNewImage}
          className="hidden"
        />

        {newPreviewUrl && (
          <div className="space-y-2">
            <div className="rounded-xl overflow-hidden bg-[#F6F2EE] border border-[#EAE4DE]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={newPreviewUrl}
                alt="Selected quote image preview"
                className="w-full h-auto max-h-56 object-contain mx-auto"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => newFileInputRef.current?.click()}
                className="text-xs font-medium text-[#38312B] bg-[#F3EFE8] px-2.5 py-1 rounded-lg cursor-pointer"
              >
                Replace image
              </button>
              <button
                type="button"
                onClick={handleRemoveNewImage}
                className="text-xs font-medium text-[#8A2C2C] px-2 py-1 rounded-lg cursor-pointer"
              >
                Remove
              </button>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#EAE4DE] md:border-gray-200">
          <div className="flex items-center gap-2">
            <input
              type="number"
              value={newPage}
              onChange={(e) => setNewPage(e.target.value)}
              placeholder="Page (optional)"
              className="text-xs text-[#81766D] md:text-gray-600 bg-transparent focus:outline-none w-28 placeholder:text-[#A49A91] md:placeholder:text-gray-400"
            />
            {!newPreviewUrl && (
              <button
                type="button"
                onClick={() => newFileInputRef.current?.click()}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#81766D] hover:text-[#38312B] px-2 py-1 rounded-lg hover:bg-[#F3EFE8] transition cursor-pointer"
              >
                <ImagePlus size={14} />
                <span>Image</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={handleAdd}
            disabled={!newText.trim() || isAdding}
            className="flex items-center gap-1.5 bg-[#38312B] md:bg-gray-900 hover:bg-[#2B2520] md:hover:bg-gray-700 disabled:opacity-40 text-[#FBF9F7] md:text-white text-xs font-medium px-3.5 py-2 rounded-xl transition cursor-pointer"
          >
            {isAdding ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
            <span>{isAdding ? 'Saving…' : 'Add quote'}</span>
          </button>
        </div>
      </div>

      {/* Quotes list */}
      {quotes.length === 0 ? (
        <div className="text-center py-6">
          <p className="text-sm text-[#81766D] md:text-gray-500">No quotes saved yet</p>
        </div>
      ) : (
        <div className="space-y-3">
          {quotes.map((quote) => {
            const activeEditPreview = editPreviewUrl || (!editImageRemoved ? editImageUrl : '')

            return (
              <div
                key={quote.id}
                className="group bg-white border border-[#EAE4DE] md:border-gray-100 rounded-xl p-4 shadow-2xs transition space-y-3"
              >
                {editId === quote.id ? (
                  <div className="space-y-2.5">
                    {editError && (
                      <p className="text-xs text-[#8A2C2C] bg-[#FDF2F2] border border-[#F5D0D0] rounded-lg px-2.5 py-1.5">
                        {editError}
                      </p>
                    )}
                    <input
                      ref={editFileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      onChange={handleSelectEditImage}
                      className="hidden"
                    />
                    {activeEditPreview ? (
                      <div className="space-y-1.5">
                        <div className="rounded-lg overflow-hidden bg-[#F6F2EE] border border-[#EAE4DE]">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={activeEditPreview}
                            alt="Quote attachment preview"
                            className="w-full h-auto max-h-56 object-contain mx-auto"
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => editFileInputRef.current?.click()}
                            className="text-xs font-medium text-[#38312B] bg-[#F3EFE8] px-2.5 py-1 rounded-lg cursor-pointer"
                          >
                            Replace image
                          </button>
                          <button
                            type="button"
                            onClick={handleRemoveEditImage}
                            className="text-xs font-medium text-[#8A2C2C] px-2 py-1 rounded-lg cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => editFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#81766D] hover:text-[#38312B] px-2.5 py-1.5 rounded-lg border border-[#EAE4DE] cursor-pointer"
                      >
                        <ImagePlus size={13} />
                        <span>Add image</span>
                      </button>
                    )}

                    <textarea
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      rows={3}
                      className="w-full text-sm text-[#38312B] md:text-gray-800 border border-[#EAE4DE] md:border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#A49A91] resize-none font-serif"
                      autoFocus
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={isSavingEdit}
                        onClick={() => saveEdit(quote)}
                        className="flex items-center gap-1 text-xs bg-[#38312B] md:bg-gray-900 text-white px-3 py-1.5 rounded-lg disabled:opacity-50 cursor-pointer"
                      >
                        {isSavingEdit ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                        <span>Save</span>
                      </button>
                      <button
                        type="button"
                        disabled={isSavingEdit}
                        onClick={cancelEdit}
                        className="flex items-center gap-1 text-xs text-[#81766D] hover:text-[#38312B] px-2 py-1.5 cursor-pointer"
                      >
                        <X size={12} /> Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {quote.imageUrl && quote.imageUrl.trim() !== '' && (
                      <div className="rounded-lg overflow-hidden bg-[#F6F2EE]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={quote.imageUrl}
                          alt="Quote attachment"
                          loading="lazy"
                          className="w-full h-auto max-h-64 object-contain mx-auto"
                        />
                      </div>
                    )}
                    <p className="font-serif text-[15.5px] text-[#38312B] md:text-gray-800 leading-relaxed whitespace-pre-wrap">
                      {quote.text}
                    </p>
                    <div className="flex items-center justify-between pt-2 border-t border-[#F0EAE4] md:border-gray-50">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => updateQuote(quote.id, { favorite: !quote.favorite })}
                          aria-label={quote.favorite ? 'Remove from favorites' : 'Add to favorites'}
                          className={`transition p-1 rounded hover:bg-gray-50 cursor-pointer ${
                            quote.favorite ? 'text-red-500' : 'text-gray-300 hover:text-gray-500'
                          }`}
                        >
                          <Heart size={14} fill={quote.favorite ? 'currentColor' : 'none'} />
                        </button>
                        {quote.page && (
                          <span className="text-xs text-[#81766D] md:text-gray-400 font-medium">
                            p. {quote.page}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition">
                        <button
                          type="button"
                          onClick={() => startEdit(quote)}
                          aria-label="Edit quote"
                          className="min-w-[38px] min-h-[38px] flex items-center justify-center text-[#81766D] hover:text-[#38312B] rounded-lg hover:bg-[#F4EFEA] transition cursor-pointer"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteQuote(quote.id)}
                          aria-label="Delete quote"
                          className="min-w-[38px] min-h-[38px] flex items-center justify-center text-[#81766D] hover:text-red-500 rounded-lg hover:bg-red-50 transition cursor-pointer"
                        >
                          <Trash2 size={15} />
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
    </div>
  )
}
