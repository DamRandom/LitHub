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
} from 'lucide-react'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth-context'
import { resolveAsyncViewState } from '@/lib/ui-state'
import { uploadQuoteImage, validateQuoteImageFile } from '@/lib/quote-image-upload'
import type { Quote } from '@/lib/store'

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
  } = useApp()
  const { isGuest } = useAuth()

  // Edit state (supports both text and optional image)
  const [editId, setEditId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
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
    setEditId(quote.id)
    setEditText(quote.text)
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
    itemCount: quotes.length,
  })

  return (
    <section className="py-1 md:py-4 px-0 md:px-2 max-w-2xl mx-auto space-y-6">
      {!embeddedInTabs ? (
        <header>
          <h1 className="font-serif md:font-sans text-[28px] md:text-2xl font-semibold md:font-bold text-[#38312B] md:text-neutral-900 leading-[1.15] tracking-tight">
            Your Quotes
          </h1>
          <p className="text-[#81766D] md:text-neutral-500 text-[14px] md:text-[13px] mt-1 md:mt-0.5 leading-snug">
            Your favorite excerpts &amp; reflections
          </p>
        </header>
      ) : (
        <header className="hidden md:block">
          <h2 className="text-2xl font-bold text-neutral-900 tracking-tight">Your Quotes</h2>
          <p className="text-neutral-500 text-[13px] mt-0.5">
            Your favorite excerpts &amp; reflections
          </p>
        </header>
      )}

      {viewState === 'loading' ? (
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
                        <div className="w-9 h-[54px] flex-shrink-0 bg-[#F6F2EE] rounded-md overflow-hidden relative shadow-[0_2px_6px_rgba(56,49,43,0.1)]">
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
    </section>
  )
}
