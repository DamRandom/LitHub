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

  // Books currently in active reading (must have been opened or progress > 0, and not finished)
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
        <div className="lithub-card rounded-2xl sm:rounded-3xl p-10 w-full flex flex-col items-center justify-center gap-3 min-h-[260px]">
          <div className="w-8 h-8 border-[3px] border-neutral-900 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-neutral-500 font-medium">Cargando libros...</p>
        </div>
      </section>
    )
  }

  return (
    <>
      <section className="flex flex-col items-center justify-center px-4 sm:px-6 pt-3 md:pt-8 max-w-5xl mx-auto w-full">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
          className="lithub-card rounded-2xl sm:rounded-3xl p-5 sm:p-8 md:p-10 w-full flex flex-col md:flex-row gap-6 md:gap-10 relative overflow-hidden ring-1 ring-black/[0.03]"
        >
          {/* Subtle ambient editorial glow */}
          <div className="absolute -top-24 -left-24 w-72 h-72 bg-amber-400/[0.04] rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 -right-24 w-72 h-72 bg-indigo-500/[0.03] rounded-full blur-3xl pointer-events-none" />

          {featuredBook ? (
            <>
              {/* Mobile-first editorial cover composition */}
              <div className="flex-shrink-0 w-full md:w-1/3 flex justify-center items-center">
                <div
                  onClick={() => openReader(featuredBook)}
                  className="book-spine-effect relative w-44 sm:w-52 md:w-full aspect-[2/3] max-w-[240px] overflow-hidden bg-neutral-200 cursor-pointer"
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
                        sizes="(max-width: 768px) 220px, 320px"
                        className="object-cover"
                        priority
                      />
                    )
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-neutral-100 via-neutral-200 to-neutral-300 flex flex-col items-center justify-center p-4 text-center">
                      <BookOpen size={44} className="text-neutral-400 mb-2 stroke-[1.5]" />
                      <span className="text-sm font-semibold text-neutral-700">{featuredBook.title}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Book Info */}
              <div className="flex flex-col justify-between w-full relative z-10 text-center md:text-left">
                <div>
                  <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 mb-3">
                    <span className="text-xs font-semibold bg-emerald-500/15 text-emerald-800 border border-emerald-500/25 px-3 py-1 rounded-full tracking-wide flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                      Leyendo ahora
                    </span>
                    {featuredBook.format && (
                      <span className="text-xs font-semibold bg-white text-neutral-700 border border-neutral-200/90 px-2.5 py-1 rounded-full uppercase tracking-wide">
                        {featuredBook.format === 'physical' ? 'Físico' : featuredBook.format.toUpperCase()}
                      </span>
                    )}
                    {featuredBook.lastOpenedAt && (
                      <span className="hidden md:flex text-xs text-neutral-400 items-center gap-1 ml-auto">
                        <Clock size={12} />
                        Última lectura: {new Date(featuredBook.lastOpenedAt).toLocaleDateString()}
                      </span>
                    )}
                  </div>

                  <h1 className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-neutral-900 mb-1 leading-tight tracking-tight">
                    {featuredBook.title}
                  </h1>
                  <h2 className="text-sm sm:text-base text-neutral-500 mb-3.5 font-medium">
                    por <span className="text-neutral-800 font-semibold">{featuredBook.author}</span>
                  </h2>

                  <p className="text-neutral-600 text-sm sm:text-base leading-relaxed line-clamp-3 md:line-clamp-4 mb-4 text-left">
                    {featuredBook.description || 'Sin descripción disponible para este libro.'}
                  </p>

                  {featuredBook.tags && featuredBook.tags.length > 0 && (
                    <div className="hidden sm:flex flex-wrap gap-1.5 mb-5">
                      {featuredBook.tags.slice(0, 4).map((tag) => (
                        <span
                          key={tag}
                          className="text-xs font-medium bg-neutral-100 text-neutral-600 px-3 py-1 rounded-full border border-neutral-200/60"
                        >
                          #{tag.replace(/^#/, '')}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-2 pt-4 border-t border-neutral-200/80 text-left">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[13px] text-neutral-600 font-medium">Progreso de lectura</span>
                    <span className="text-sm font-bold text-neutral-900">{featuredBook.progress}%</span>
                  </div>
                  <div className="w-full bg-neutral-200/80 rounded-full h-2.5 overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${featuredBook.progress}%` }}
                      transition={{ duration: 0.7, ease: 'easeOut' }}
                      className="h-full bg-neutral-900 rounded-full"
                    />
                  </div>
                  {featuredBook.pages > 0 && (
                    <p className="text-xs text-neutral-500 mt-1.5 font-medium">
                      ~{Math.round((featuredBook.pages * featuredBook.progress) / 100)} de {featuredBook.pages} páginas
                    </p>
                  )}

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-3 mt-5">
                    <button
                      type="button"
                      onClick={() => openReader(featuredBook)}
                      className="min-h-[48px] bg-neutral-900 hover:bg-neutral-800 active:scale-[0.99] text-white text-sm font-semibold px-6 py-3 rounded-2xl shadow-[0_8px_20px_-4px_rgba(0,0,0,0.22)] transition-all flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <BookOpen size={17} />
                      <span>{featuredBook.progress > 0 ? 'Continuar leyendo' : 'Comenzar lectura'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedBook(featuredBook)}
                      className="min-h-[44px] bg-white hover:bg-neutral-50 active:bg-neutral-100 text-neutral-800 border border-neutral-200 hover:border-neutral-300 text-sm font-semibold px-5 py-2.5 rounded-2xl transition-all cursor-pointer flex items-center justify-center"
                    >
                      Ver detalles
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : data.books.length > 0 ? (
            <div className="w-full flex flex-col items-center justify-center text-center py-8 px-2">
              <div className="w-14 h-14 rounded-2xl bg-neutral-100 text-neutral-700 flex items-center justify-center mb-3.5">
                <BookOpen size={26} className="stroke-[1.75]" />
              </div>
              <span className="text-xs font-semibold bg-neutral-100 text-neutral-600 px-3 py-1 rounded-full uppercase tracking-wider mb-2">
                Sin lectura activa
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold text-neutral-900 mb-2">
                Elige tu próxima lectura
              </h2>
              <p className="text-neutral-500 text-sm max-w-md mb-5 leading-relaxed">
                Tienes {wantToReadCount} {wantToReadCount === 1 ? 'libro' : 'libros'} en <strong>Want to Read</strong>. Abre uno para empezar y continuar tu progreso aquí.
              </p>
              <div className="flex flex-col sm:flex-row w-full sm:w-auto items-stretch sm:items-center justify-center gap-2.5">
                <a
                  href="#want-to-read-section"
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 bg-neutral-900 hover:bg-neutral-800 text-white px-5 py-2.5 rounded-xl text-sm font-semibold transition"
                >
                  <BookOpen size={16} />
                  <span>Ver lista Por Leer</span>
                </a>
                <button
                  type="button"
                  onClick={() => setAddOpen(true)}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 border border-neutral-300 hover:bg-neutral-50 text-neutral-800 px-4 py-2.5 rounded-xl text-sm font-semibold transition cursor-pointer"
                >
                  <Plus size={16} />
                  <span>Añadir libro</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="w-full flex flex-col items-center justify-center text-center py-10 px-2">
              <div className="w-14 h-14 rounded-2xl bg-neutral-100 text-neutral-500 flex items-center justify-center mb-3.5">
                <BookOpen size={26} className="stroke-[1.75]" />
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold text-neutral-900 mb-2">
                Tu biblioteca está vacía
              </h2>
              <p className="text-neutral-500 text-sm max-w-md mb-5 leading-relaxed">
                Añade tu primer libro físico, PDF o EPUB para registrar tu lectura, citas y notas.
              </p>
              <button
                type="button"
                onClick={() => setAddOpen(true)}
                className="min-h-[48px] w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-neutral-900 hover:bg-neutral-800 text-white px-6 py-3 rounded-2xl text-sm font-semibold shadow-sm transition cursor-pointer"
              >
                <Plus size={18} />
                <span>Añadir mi primer libro</span>
              </button>
            </div>
          )}
        </motion.div>

        {/* Quick-switcher for other active reading books */}
        {otherReadingBooks.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.1 }}
            className="w-full mt-5 lithub-card rounded-2xl p-4 sm:p-6"
          >
            <div className="flex items-center justify-between mb-3.5">
              <div>
                <h3 className="text-base font-bold text-neutral-900 tracking-tight">Otros libros en lectura</h3>
                <p className="text-xs text-neutral-500 mt-0.5">Toca cualquiera para retomarlo</p>
              </div>
              <span className="text-xs font-semibold bg-neutral-100 text-neutral-700 px-2.5 py-0.5 rounded-full border border-neutral-200/60">
                {otherReadingBooks.length}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {otherReadingBooks.map((other) => (
                <button
                  type="button"
                  key={other.id}
                  onClick={() => openReader(other)}
                  className="flex items-center gap-3.5 p-3 min-h-[68px] rounded-xl bg-white hover:bg-neutral-50 active:bg-neutral-100 border border-neutral-200/70 transition-all cursor-pointer group text-left w-full"
                >
                  <div className="book-spine-effect book-spine-sm w-12 h-[72px] rounded-md bg-neutral-100 overflow-hidden flex-shrink-0 relative shadow-2xs">
                    {other.coverImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={other.coverImage} alt={other.title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-neutral-400">
                        <BookOpen size={16} />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-neutral-900 truncate">{other.title}</p>
                    <p className="text-xs text-neutral-500 truncate mb-2 font-medium">{other.author}</p>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 bg-neutral-200/80 rounded-full h-1.5 overflow-hidden">
                        <div className="bg-neutral-900 h-full rounded-full" style={{ width: `${other.progress}%` }} />
                      </div>
                      <span className="text-xs font-bold text-neutral-700">{other.progress}%</span>
                    </div>
                  </div>
                  <ChevronRight size={18} className="text-neutral-400 flex-shrink-0" />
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
