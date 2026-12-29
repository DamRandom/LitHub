'use client'

import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Heart, Search, Book, Pencil, Trash2, Check, X, AlertCircle } from 'lucide-react'
import { useApp } from '@/lib/context'
import { resolveAsyncViewState } from '@/lib/ui-state'
import Image from 'next/image'

interface QuotesProps {
  embeddedInTabs?: boolean
}

export default function Quotes({ embeddedInTabs = false }: QuotesProps) {
  const { data, isLoadingData, hasLoadedData, loadError, refresh, updateQuote, deleteQuote } = useApp()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<'all' | 'favorites'>('all')
  const [editId, setEditId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')

  const quotes = data.quotes
    .filter((q) => {
      if (filter === 'favorites' && !q.favorite) return false
      if (search) {
        const s = search.toLowerCase()
        return (
          q.text.toLowerCase().includes(s) ||
          data.books.find((b) => b.id === q.bookId)?.title.toLowerCase().includes(s)
        )
      }
      return true
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

  function startEdit(id: string, text: string) {
    setEditId(id)
    setEditText(text)
  }

  function saveEdit(id: string) {
    if (editText.trim()) {
      updateQuote(id, { text: editText.trim() })
    }
    setEditId(null)
  }

  return (
    <section className="py-1 md:py-4 px-0 md:px-2 max-w-4xl mx-auto space-y-4 md:space-y-5">
      <header className="space-y-3">
        {!embeddedInTabs ? (
          <div>
            <h1 className="font-serif md:font-sans text-[28px] md:text-2xl font-semibold md:font-bold text-[#38312B] md:text-neutral-900 leading-[1.15] tracking-tight">
              Your Quotes
            </h1>
            <p className="text-[#81766D] md:text-neutral-500 text-[14px] md:text-[13px] mt-1 md:mt-0.5 leading-snug">
              Collection of your favorite excerpts &amp; reflections
            </p>
          </div>
        ) : (
          <div className="hidden md:block">
            <h2 className="text-2xl font-bold text-neutral-900 tracking-tight">Your Quotes</h2>
            <p className="text-neutral-500 text-[13px] mt-0.5">
              Collection of your favorite excerpts &amp; reflections
            </p>
          </div>
        )}

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#A49A91] md:text-neutral-400" />
            <input
              type="text"
              placeholder="Search quotes or books..."
              aria-label="Search quote or book"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full min-h-[42px] bg-[#F4EFEA]/70 md:bg-white border border-[#EAE4DE]/80 md:border-neutral-200/90 text-sm rounded-xl pl-10 pr-4 py-2 focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400 text-[#38312B] md:text-neutral-800 placeholder-[#A49A91] md:placeholder-neutral-400 transition-all"
            />
          </div>
          <div className="flex items-center gap-4 md:gap-0 md:bg-neutral-100/90 md:border md:border-neutral-200/60 md:rounded-xl md:p-1 w-full sm:w-auto border-b border-[#EAE4DE] md:border-b-0 pb-1 md:pb-1">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`min-h-[38px] text-[13px] px-1 md:px-4 py-1 md:rounded-lg transition-all cursor-pointer ${
                filter === 'all'
                  ? 'font-semibold text-[#38312B] md:bg-white md:shadow-2xs md:text-neutral-900'
                  : 'font-normal text-[#81766D] md:text-neutral-500'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setFilter('favorites')}
              className={`min-h-[38px] flex items-center gap-1.5 text-[13px] px-1 md:px-4 py-1 md:rounded-lg transition-all cursor-pointer ${
                filter === 'favorites'
                  ? 'font-semibold text-[#38312B] md:bg-white md:shadow-2xs md:text-neutral-900'
                  : 'font-normal text-[#81766D] md:text-neutral-500'
              }`}
            >
              <Heart
                size={13}
                fill={filter === 'favorites' ? '#ef4444' : 'none'}
                className={filter === 'favorites' ? 'text-red-500' : 'text-[#A49A91] md:text-neutral-400'}
              />
              <span>Favorites</span>
            </button>
          </div>
        </div>
      </header>

      {(() => {
        const viewState = resolveAsyncViewState({
          isLoading: isLoadingData,
          hasLoaded: hasLoadedData,
          error: loadError,
          itemCount: quotes.length,
        })
        if (viewState === 'loading') {
          return (
            <div className="py-12 flex flex-col items-center justify-center gap-2.5">
              <div className="w-6 h-6 border-2 border-[#38312B] md:border-neutral-800 border-t-transparent rounded-full animate-spin" />
              <p className="text-xs text-[#81766D] md:text-neutral-500">Loading quotes…</p>
            </div>
          )
        }
        if (viewState === 'error') {
          return (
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
          )
        }
        if (viewState === 'empty') {
          return (
            <div className="text-center py-10 px-4 md:bg-neutral-50/60 md:rounded-3xl md:border md:border-dashed md:border-neutral-200">
              <h3 className="font-serif md:font-sans text-base font-semibold md:font-bold text-[#38312B] md:text-neutral-900">
                No quotes to display
              </h3>
              <p className="text-[13px] text-[#81766D] md:text-neutral-500 max-w-sm mx-auto mt-1 leading-relaxed">
                Save your favorite passages directly while reading to revisit them anytime.
              </p>
            </div>
          )
        }
        return (
        /* Mobile: editorial divider-separated quotes; Desktop (md+): preserved 2-column cards */
        <div className="divide-y divide-[#EAE4DE] md:divide-y-0 md:grid md:grid-cols-2 md:gap-4">
          <AnimatePresence>
            {quotes.map((quote, i) => {
              const book = data.books.find((b) => b.id === quote.bookId)
              const isEditing = editId === quote.id
              return (
                <motion.article
                  layout
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.2, delay: Math.min(i * 0.03, 0.12) }}
                  key={quote.id}
                  className="py-5 md:p-5 bg-transparent md:bg-white md:border md:border-neutral-200/80 md:rounded-2xl md:shadow-2xs transition-all duration-200 flex flex-col justify-between gap-3.5"
                >
                  <div>
                    {isEditing ? (
                      <div className="space-y-2.5">
                        <textarea
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          rows={3}
                          className="w-full text-sm text-[#38312B] border border-[#EAE4DE] rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-[#A49A91] resize-none font-serif italic"
                          autoFocus
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => saveEdit(quote.id)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 text-xs font-medium bg-[#38312B] text-[#FBF9F7] px-3.5 py-2 rounded-xl cursor-pointer"
                          >
                            <Check size={14} /> Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditId(null)}
                            className="min-h-[40px] inline-flex items-center gap-1 text-xs font-medium text-[#81766D] px-3 py-2 rounded-xl cursor-pointer"
                          >
                            <X size={14} /> Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <blockquote className="text-[#38312B] md:text-neutral-800 text-[16px] md:text-[15px] leading-relaxed italic font-serif">
                        &ldquo;{quote.text}&rdquo;
                      </blockquote>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 md:pt-3 md:border-t md:border-neutral-100">
                    {book ? (
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-7 h-10 flex-shrink-0 bg-[#F6F2EE] rounded overflow-hidden relative border border-[#EAE4DE]/80">
                          {book.coverImage ? (
                            <Image src={book.coverImage} alt={book.title} fill sizes="40px" className="object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[#A49A91]">
                              <Book size={12} />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="font-serif md:font-sans text-[13.5px] font-semibold text-[#38312B] md:text-neutral-900 truncate">
                            {book.title}
                          </p>
                          <p className="text-xs text-[#81766D] md:text-neutral-500 truncate">
                            {book.author}
                            {quote.page ? ` · p. ${quote.page}` : ''}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <span />
                    )}

                    <div className="flex items-center gap-0.5 flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => updateQuote(quote.id, { favorite: !quote.favorite })}
                        className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl active:scale-110 transition cursor-pointer"
                        aria-label={quote.favorite ? 'Remove from favorites' : 'Add to favorites'}
                      >
                        <Heart
                          size={16}
                          fill={quote.favorite ? '#ef4444' : 'none'}
                          className={quote.favorite ? 'text-red-500' : 'text-[#A49A91]'}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => startEdit(quote.id, quote.text)}
                        className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#A49A91] hover:text-[#38312B] transition cursor-pointer"
                        aria-label="Edit quote"
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteQuote(quote.id)}
                        className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#A49A91] hover:text-red-600 transition cursor-pointer"
                        aria-label="Delete quote"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                </motion.article>
              )
            })}
          </AnimatePresence>
        </div>
        )
      })()}
    </section>
  )
}
