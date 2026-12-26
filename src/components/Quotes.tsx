'use client'

import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Heart, Search, Book, Pencil, Trash2, Check, X } from 'lucide-react'
import { useApp } from '@/lib/context'
import Image from 'next/image'

export default function Quotes() {
  const { data, updateQuote, deleteQuote } = useApp()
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
    <section className="py-2 sm:py-4 px-0 sm:px-2 max-w-4xl mx-auto space-y-5">
      <header className="space-y-3.5">
        <div>
          <h2 className="font-serif md:font-sans text-xl sm:text-2xl font-semibold md:font-bold text-[#38312B] md:text-neutral-900 tracking-tight">Your Quotes</h2>
          <p className="text-[#81766D] md:text-neutral-500 text-[13px] mt-0.5">
            Collection of your favorite excerpts &amp; reflections
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input
              type="text"
              placeholder="Search quote or book..."
              aria-label="Search quote or book"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full min-h-[44px] bg-white border border-neutral-200/90 text-sm rounded-xl pl-10 pr-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-neutral-400 transition-all text-neutral-800 placeholder-neutral-400 shadow-2xs"
            />
          </div>
          <div className="flex bg-neutral-100/90 border border-neutral-200/60 rounded-xl p-1 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`flex-1 sm:flex-none min-h-[38px] text-[13px] font-semibold px-4 py-1.5 rounded-lg transition-all cursor-pointer ${
                filter === 'all' ? 'bg-white shadow-2xs text-neutral-900' : 'text-neutral-500 hover:text-neutral-800'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setFilter('favorites')}
              className={`flex-1 sm:flex-none min-h-[38px] flex justify-center items-center gap-1.5 text-[13px] font-semibold px-4 py-1.5 rounded-lg transition-all cursor-pointer ${
                filter === 'favorites'
                  ? 'bg-white shadow-2xs text-neutral-900'
                  : 'text-neutral-500 hover:text-neutral-800'
              }`}
            >
              <Heart
                size={13}
                fill={filter === 'favorites' ? '#ef4444' : 'none'}
                className={filter === 'favorites' ? 'text-red-500' : 'text-neutral-400'}
              />
              <span>Favorites</span>
            </button>
          </div>
        </div>
      </header>

      {quotes.length === 0 ? (
        <div className="text-center py-12 px-4 bg-neutral-50/60 rounded-2xl sm:rounded-3xl border border-dashed border-neutral-200">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-700 border border-amber-500/20 flex items-center justify-center mx-auto mb-3 text-xl">
            ✍️
          </div>
          <h3 className="text-base font-bold text-neutral-900">No quotes to display</h3>
          <p className="text-[13px] text-neutral-500 max-w-sm mx-auto mt-1 leading-relaxed">
            Save your favorite passages directly while reading to revisit them anytime.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <AnimatePresence>
            {quotes.map((quote, i) => {
              const book = data.books.find((b) => b.id === quote.bookId)
              const isEditing = editId === quote.id
              return (
                <motion.article
                  layout
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.25, delay: Math.min(i * 0.03, 0.15) }}
                  key={quote.id}
                  className="bg-white border border-[#EAE4DE] md:border-neutral-200/80 rounded-2xl p-5 shadow-[0_2px_10px_rgba(56,49,43,0.03)] md:shadow-2xs transition-all duration-200 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <span className="text-amber-500/40 text-3xl font-serif select-none leading-none">
                        &ldquo;
                      </span>
                      <div className="flex items-center gap-0.5 -mr-1.5 -mt-1.5">
                        <button
                          type="button"
                          onClick={() => updateQuote(quote.id, { favorite: !quote.favorite })}
                          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-neutral-100 active:scale-110 transition cursor-pointer"
                          aria-label={quote.favorite ? 'Remove from favorites' : 'Add to favorites'}
                        >
                          <Heart
                            size={17}
                            fill={quote.favorite ? '#ef4444' : 'none'}
                            className={quote.favorite ? 'text-red-500' : 'text-neutral-400'}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => startEdit(quote.id, quote.text)}
                          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-neutral-400 hover:text-neutral-800 hover:bg-neutral-100 transition cursor-pointer"
                          aria-label="Edit quote"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteQuote(quote.id)}
                          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-neutral-400 hover:text-red-600 hover:bg-red-50 transition cursor-pointer"
                          aria-label="Delete quote"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="space-y-2.5">
                        <textarea
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          rows={3}
                          className="w-full text-sm text-neutral-800 border border-neutral-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-neutral-400 resize-none font-serif italic"
                          autoFocus
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => saveEdit(quote.id)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 text-xs font-semibold bg-neutral-900 text-white px-3.5 py-2 rounded-xl cursor-pointer"
                          >
                            <Check size={14} /> Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditId(null)}
                            className="min-h-[40px] inline-flex items-center gap-1 text-xs font-medium text-neutral-600 hover:bg-neutral-100 px-3 py-2 rounded-xl cursor-pointer"
                          >
                            <X size={14} /> Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[#38312B] md:text-neutral-800 text-[15px] leading-relaxed italic font-serif">
                        {quote.text}
                      </p>
                    )}
                  </div>

                  {book && (
                    <div className="pt-3.5 border-t border-neutral-100 flex items-center gap-3">
                      <div className="w-9 h-13 flex-shrink-0 bg-neutral-100 rounded-md shadow-2xs overflow-hidden relative border border-neutral-200/60">
                        {book.coverImage ? (
                          <Image src={book.coverImage} alt={book.title} fill sizes="48px" className="object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-neutral-400">
                            <Book size={14} />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="font-serif md:font-sans text-[14.5px] md:text-sm font-semibold md:font-bold text-[#38312B] md:text-neutral-900 truncate tracking-tight">
                          {book.title}
                        </p>
                        <p className="text-xs text-[#81766D] md:text-neutral-500 truncate">{book.author}</p>
                        {quote.page && (
                          <p className="text-xs text-[#A49A91] md:text-neutral-400 mt-0.5">Página {quote.page}</p>
                        )}
                      </div>
                    </div>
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
