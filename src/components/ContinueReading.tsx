'use client'

import Image from 'next/image'
import { motion } from 'framer-motion'
import { useApp } from '@/lib/context'
import { useState } from 'react'
import { Plus, BookOpen, Clock, ChevronRight } from 'lucide-react'
import BookDetailModal from './BookDetailModal'
import AddBookModal from './AddBookModal'
import { Book } from '@/lib/store'

export default function ContinueReading() {
  const { data, openReader, isLoadingData } = useApp()
  const [selectedBook, setSelectedBook] = useState<Book | null>(null)
  const [addOpen, setAddOpen] = useState(false)

  const readingBooks = data.books.filter(
    (b) => b.status === 'reading' && (b.lastOpenedAt || b.progress > 0)
  )

  const sortedReadingBooks = [...readingBooks].sort((a, b) => {
    const tA = new Date(a.lastOpenedAt || a.updatedAt || 0).getTime()
    const tB = new Date(b.lastOpenedAt || b.updatedAt || 0).getTime()
    return tB - tA
  })

  const featuredBook = sortedReadingBooks[0] || null
  const otherReadingBooks = sortedReadingBooks.slice(1)
  const wantToReadCount = data.books.filter(
    (b) => b.status === 'unread' || (b.status === 'reading' && !b.lastOpenedAt && b.progress === 0)
  ).length

  if (isLoadingData) {
    return (
      <section className="flex flex-col items-center justify-center px-4 sm:px-6 pt-4 md:pt-8 max-w-5xl mx-auto w-full">
        <div className="lithub-card rounded-2xl md:rounded-3xl p-10 w-full flex flex-col items-center justify-center gap-3 min-h-[220px]">
          <div className="w-7 h-7 border-[2.5px] border-[#38312B] md:border-neutral-900 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-[#81766D] md:text-neutral-500 font-medium">Cargando libros...</p>
        </div>
      </section>
    )
  }

  return (
    <>
      <section className="flex flex-col items-center justify-center px-4 sm:px-6 pt-3 md:pt-8 max-w-5xl mx-auto w-full">
        {featuredBook ? (
          <>
            {/* MOBILE EDITORIAL READING CARD (< md) */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
              className="md:hidden w-full bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] shadow-[0_2px_12px_rgba(56,49,43,0.04)] p-4 space-y-4"
            >
              {/* Top horizontal composition: Cover left (114px 2:3) + Editorial metadata right */}
              <div className="flex items-start gap-4">
                <button
                  type="button"
                  onClick={() => openReader(featuredBook)}
                  aria-label={`Continuar leyendo ${featuredBook.title}`}
                  className="relative flex-shrink-0 w-[114px] aspect-[2/3] rounded-lg overflow-hidden bg-[#F6F2EE] shadow-[0_4px_14px_rgba(56,49,43,0.12)] border border-[#EAE4DE]/80 cursor-pointer"
                >
                  {featuredBook.coverImage ? (
                    featuredBook.coverImage.startsWith('data:') ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={featuredBook.coverImage}
                        alt={featuredBook.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Image
                        src={featuredBook.coverImage}
                        alt={featuredBook.title}
                        fill
                        sizes="130px"
                        className="object-cover"
                        priority
                      />
                    )
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-2.5 text-center bg-[#F6F2EE]">
                      <BookOpen size={26} className="text-[#A49A91] mb-1.5 stroke-[1.5]" />
                      <span className="font-serif text-xs text-[#38312B] line-clamp-2">
                        {featuredBook.title}
                      </span>
                    </div>
                  )}
                </button>

                <div className="flex-1 min-w-0 pt-0.5 flex flex-col justify-between">
                  {/* Discreet sage status + secondary format metadata */}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-2">
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#4F6B56]">
                      <span className="w-2 h-2 rounded-full bg-[#87A88E]" />
                      Leyendo ahora
                    </span>
                    {featuredBook.format && (
                      <>
                        <span className="text-[#D4CBC2]" aria-hidden="true">·</span>
                        <span className="text-[11px] uppercase tracking-wider font-medium text-[#A49A91]">
                          {featuredBook.format === 'physical' ? 'Físico' : featuredBook.format.toUpperCase()}
                        </span>
                      </>
                    )}
                  </div>

                  {/* Editorial Serif Book Title */}
                  <h1 className="font-serif text-[20px] font-semibold text-[#38312B] leading-[1.25] tracking-tight line-clamp-2">
                    {featuredBook.title}
                  </h1>

                  {/* Author */}
                  <p className="text-[13.5px] text-[#81766D] mt-1 leading-snug">
                    por <span className="text-[#38312B]/90 font-medium">{featuredBook.author}</span>
                  </p>

                  {/* Short description (complementary, 2-3 lines) */}
                  {featuredBook.description && (
                    <p className="text-[13px] leading-[1.5] text-[#81766D] line-clamp-3 mt-2.5">
                      {featuredBook.description}
                    </p>
                  )}
                </div>
              </div>

              {/* Separated Reading Progress Block */}
              <div className="pt-3.5 border-t border-[#F0EAE4] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[12.5px] text-[#81766D] font-medium">Progreso de lectura</span>
                  <span className="text-[13px] font-semibold text-[#38312B] tabular-nums">
                    {featuredBook.progress}%
                  </span>
                </div>
                <div className="w-full bg-[#EAE4DE] rounded-full h-1.5 overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${featuredBook.progress}%` }}
                    transition={{ duration: 0.6, ease: 'easeOut' }}
                    className="h-full bg-[#38312B] rounded-full"
                  />
                </div>
                {featuredBook.pages > 0 && (
                  <p className="text-[12px] text-[#A49A91]">
                    ~{Math.round((featuredBook.pages * featuredBook.progress) / 100)} de {featuredBook.pages} páginas
                  </p>
                )}
              </div>

              {/* Refined Actions: Espresso Primary + Discreet Secondary */}
              <div className="space-y-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => openReader(featuredBook)}
                  className="w-full min-h-[46px] bg-[#38312B] active:bg-[#2B2520] text-[#FBF9F7] text-[14px] font-medium px-5 py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <BookOpen size={15} className="stroke-[1.9]" />
                  <span>{featuredBook.progress > 0 ? 'Continuar leyendo' : 'Comenzar lectura'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedBook(featuredBook)}
                  className="w-full min-h-[40px] text-[13px] font-medium text-[#81766D] active:text-[#38312B] rounded-xl transition-colors flex items-center justify-center cursor-pointer"
                >
                  Ver detalles
                </button>
              </div>
            </motion.div>

            {/* DESKTOP HERO (>= md) — Preserved */}
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: 'easeOut' }}
              className="hidden md:flex lithub-card rounded-3xl p-8 md:p-10 w-full flex-row gap-10 relative overflow-hidden ring-1 ring-black/[0.03]"
            >
              <div className="absolute -top-24 -left-24 w-80 h-80 bg-amber-400/[0.04] rounded-full blur-3xl pointer-events-none" />
              <div className="absolute -bottom-24 -right-24 w-80 h-80 bg-indigo-500/[0.03] rounded-full blur-3xl pointer-events-none" />

              <div className="flex-shrink-0 w-1/3 flex justify-center items-center">
                <div className="book-spine-effect relative w-full aspect-[2/3] max-w-[240px] overflow-hidden bg-neutral-200">
                  {featuredBook.coverImage ? (
                    featuredBook.coverImage.startsWith('data:') ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={featuredBook.coverImage}
                        alt={featuredBook.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Image
                        src={featuredBook.coverImage}
                        alt={featuredBook.title}
                        fill
                        sizes="350px"
                        className="object-cover"
                        priority
                      />
                    )
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-neutral-100 via-neutral-200 to-neutral-300 flex flex-col items-center justify-center p-4 text-center">
                      <BookOpen size={44} className="text-neutral-400 mb-2 stroke-[1.5]" />
                      <span className="text-xs font-semibold text-neutral-700">{featuredBook.title}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-col justify-between w-full relative z-10">
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    <span className="text-[11px] font-bold bg-emerald-500/15 text-emerald-800 border border-emerald-500/25 px-3 py-1 rounded-full uppercase tracking-wider flex items-center gap-1.5 shadow-2xs">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                      Leyendo ahora
                    </span>
                    {featuredBook.format && (
                      <span className="text-[11px] font-semibold bg-white text-neutral-700 border border-neutral-200/90 px-2.5 py-0.5 rounded-full uppercase tracking-wide shadow-2xs">
                        {featuredBook.format === 'physical' ? 'Libro Físico' : featuredBook.format.toUpperCase()}
                      </span>
                    )}
                    {featuredBook.lastOpenedAt && (
                      <span className="text-[11px] text-neutral-400 flex items-center gap-1 ml-auto">
                        <Clock size={12} />
                        Última lectura: {new Date(featuredBook.lastOpenedAt).toLocaleDateString()}
                      </span>
                    )}
                  </div>

                  <h1 className="text-3xl md:text-4xl font-extrabold text-neutral-900 mb-1.5 leading-tight tracking-tight">
                    {featuredBook.title}
                  </h1>
                  <h2 className="text-base text-neutral-500 mb-4 font-medium tracking-wide">
                    por <span className="text-neutral-800 font-semibold">{featuredBook.author}</span>
                  </h2>

                  <p className="text-neutral-600 text-base leading-relaxed line-clamp-4 mb-4 font-normal">
                    {featuredBook.description || 'Sin descripción disponible para este libro.'}
                  </p>

                  {featuredBook.tags && featuredBook.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-5">
                      {featuredBook.tags.slice(0, 4).map((tag) => (
                        <span
                          key={tag}
                          className="text-xs font-medium bg-neutral-100 hover:bg-neutral-200/70 text-neutral-600 px-3 py-1 rounded-full border border-neutral-200/60 transition-colors"
                        >
                          #{tag.replace(/^#/, '')}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-4 pt-5 border-t border-neutral-200/80">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-neutral-500 font-medium">Progreso de lectura</span>
                    <span className="text-sm font-bold text-neutral-900">{featuredBook.progress}%</span>
                  </div>
                  <div className="w-full bg-neutral-200/70 rounded-full h-2.5 overflow-hidden p-0.5 shadow-inner">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${featuredBook.progress}%` }}
                      transition={{ duration: 0.8, ease: 'easeOut' }}
                      className="h-full bg-gradient-to-r from-neutral-900 via-neutral-800 to-neutral-700 rounded-full"
                    />
                  </div>
                  {featuredBook.pages > 0 && (
                    <p className="text-[11px] text-neutral-400 mt-2 font-medium">
                      ~{Math.round((featuredBook.pages * featuredBook.progress) / 100)} de {featuredBook.pages} páginas
                    </p>
                  )}

                  <div className="flex items-center gap-3 mt-6">
                    <button
                      type="button"
                      onClick={() => openReader(featuredBook)}
                      className="bg-neutral-900 hover:bg-neutral-800 text-white text-sm font-semibold px-6 py-3 rounded-2xl shadow-[0_8px_20px_-4px_rgba(0,0,0,0.25)] hover:shadow-[0_12px_24px_-4px_rgba(0,0,0,0.3)] transition-all flex items-center justify-center gap-2 hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
                    >
                      <BookOpen size={16} />
                      <span>{featuredBook.progress > 0 ? 'Continuar leyendo' : 'Comenzar lectura'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedBook(featuredBook)}
                      className="bg-white hover:bg-neutral-50 text-neutral-800 border border-neutral-200 hover:border-neutral-300 text-sm font-semibold px-5 py-3 rounded-2xl shadow-2xs transition-all hover:scale-[1.01] active:scale-[0.99] cursor-pointer flex items-center justify-center"
                    >
                      Ver detalles
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </>
        ) : data.books.length > 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            className="lithub-card rounded-2xl md:rounded-3xl p-6 md:p-10 w-full flex flex-col items-center justify-center text-center"
          >
            <div className="w-12 h-12 rounded-2xl bg-[#F6F2EE] md:bg-neutral-100 text-[#81766D] md:text-neutral-700 flex items-center justify-center mb-3">
              <BookOpen size={22} className="stroke-[1.7]" />
            </div>
            <span className="text-xs font-medium text-[#81766D] md:text-neutral-600 uppercase tracking-wider mb-1.5">
              Sin lectura activa
            </span>
            <h2 className="font-serif md:font-sans text-xl md:text-3xl font-semibold md:font-bold text-[#38312B] md:text-neutral-900 mb-2">
              Elige tu próxima lectura
            </h2>
            <p className="text-[#81766D] md:text-neutral-500 text-sm max-w-md mb-5 leading-relaxed">
              Tienes {wantToReadCount} {wantToReadCount === 1 ? 'libro' : 'libros'} en <strong>Want to Read</strong>. Abre uno para empezar y continuar tu progreso aquí.
            </p>
            <div className="flex flex-col sm:flex-row w-full sm:w-auto items-stretch sm:items-center justify-center gap-2.5">
              <a
                href="#want-to-read-section"
                className="min-h-[46px] inline-flex items-center justify-center gap-2 bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white px-5 py-2.5 rounded-xl text-sm font-medium transition"
              >
                <BookOpen size={15} />
                <span>Ver lista Por Leer</span>
              </a>
              <button
                type="button"
                onClick={() => setAddOpen(true)}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 border border-[#EAE4DE] md:border-neutral-300 text-[#38312B] md:text-neutral-800 px-4 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer"
              >
                <Plus size={15} />
                <span>Añadir libro</span>
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            className="lithub-card rounded-2xl md:rounded-3xl p-8 md:p-12 w-full flex flex-col items-center justify-center text-center"
          >
            <div className="w-12 h-12 rounded-2xl bg-[#F6F2EE] md:bg-neutral-100 text-[#81766D] md:text-neutral-500 flex items-center justify-center mb-3">
              <BookOpen size={24} className="stroke-[1.6]" />
            </div>
            <h2 className="font-serif md:font-sans text-xl md:text-3xl font-semibold md:font-bold text-[#38312B] md:text-neutral-900 mb-2">
              Tu biblioteca está vacía
            </h2>
            <p className="text-[#81766D] md:text-neutral-500 text-sm max-w-md mb-5 leading-relaxed">
              Añade tu primer libro físico, PDF o EPUB para registrar tu lectura, citas y notas.
            </p>
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="min-h-[46px] w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white px-6 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer"
            >
              <Plus size={16} />
              <span>Añadir mi primer libro</span>
            </button>
          </motion.div>
        )}

        {/* Quick-switcher for other active reading books */}
        {otherReadingBooks.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.08 }}
            className="w-full mt-5 lithub-card rounded-2xl p-4 sm:p-6"
          >
            <div className="flex items-center justify-between mb-3.5">
              <div>
                <h3 className="font-serif md:font-sans text-base font-semibold md:font-bold text-[#38312B] md:text-neutral-900 tracking-tight">
                  Otros libros en lectura
                </h3>
                <p className="text-xs text-[#81766D] md:text-neutral-500 mt-0.5">
                  Toca cualquiera para retomarlo
                </p>
              </div>
              <span className="text-xs font-medium bg-[#F6F2EE] md:bg-neutral-100 text-[#81766D] md:text-neutral-700 px-2.5 py-0.5 rounded-full border border-[#EAE4DE] md:border-neutral-200/60">
                {otherReadingBooks.length}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {otherReadingBooks.map((other) => (
                <button
                  type="button"
                  key={other.id}
                  onClick={() => openReader(other)}
                  className="flex items-center gap-3.5 p-3 min-h-[68px] rounded-xl bg-white hover:bg-[#FBF9F7] md:hover:bg-neutral-50 border border-[#EAE4DE] md:border-neutral-200/70 transition-all cursor-pointer group text-left w-full"
                >
                  <div className="w-11 h-[66px] rounded-md bg-[#F6F2EE] md:bg-neutral-100 overflow-hidden flex-shrink-0 relative border border-[#EAE4DE]/80">
                    {other.coverImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={other.coverImage} alt={other.title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[#A49A91]">
                        <BookOpen size={15} />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-serif md:font-sans text-sm font-semibold text-[#38312B] md:text-neutral-900 truncate">
                      {other.title}
                    </p>
                    <p className="text-xs text-[#81766D] md:text-neutral-500 truncate mb-2">
                      {other.author}
                    </p>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 bg-[#EAE4DE] md:bg-neutral-200/80 rounded-full h-1.5 overflow-hidden">
                        <div className="bg-[#38312B] md:bg-neutral-800 h-full rounded-full" style={{ width: `${other.progress}%` }} />
                      </div>
                      <span className="text-xs font-medium text-[#81766D] md:text-neutral-600">{other.progress}%</span>
                    </div>
                  </div>
                  <ChevronRight size={17} className="text-[#A49A91] md:text-neutral-400 flex-shrink-0" />
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </section>

      <AddBookModal open={addOpen} onClose={() => setAddOpen(false)} />
      {selectedBook && (
        <BookDetailModal book={selectedBook} onClose={() => setSelectedBook(null)} />
      )}
    </>
  )
}
