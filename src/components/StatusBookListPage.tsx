'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, BookOpen, AlertCircle } from 'lucide-react'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import BookDetailModal from '@/components/BookDetailModal'
import { useAuth } from '@/lib/auth-context'
import { useApp } from '@/lib/context'
import { Book } from '@/lib/store'
import { getBookStatusLabel } from '@/lib/reading-list'
import { combineLoadingFlags, resolveAsyncViewState } from '@/lib/ui-state'

interface StatusBookListPageProps {
  status: Book['status']
  title: string
  emptyTitle: string
  emptyDescription: string
  loadingLabel: string
}

export default function StatusBookListPage({
  status,
  title,
  emptyTitle,
  emptyDescription,
  loadingLabel,
}: StatusBookListPageProps) {
  const { isAuthenticated, isGuest, isLoading } = useAuth()
  const { data, isLoadingData, hasLoadedData, loadError, refresh } = useApp()
  const router = useRouter()
  const [selectedBook, setSelectedBook] = useState<Book | null>(null)

  useEffect(() => {
    if (!isLoading && !isAuthenticated && !isGuest) {
      router.replace('/')
    }
  }, [isAuthenticated, isGuest, isLoading, router])

  if (
    combineLoadingFlags(isLoading, isLoadingData && !hasLoadedData) ||
    (!isAuthenticated && !isGuest)
  ) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 border-[3px] border-[#38312B] md:border-neutral-900 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-[#81766D] md:text-neutral-500 font-medium tracking-wide">
          {loadingLabel}
        </p>
      </div>
    )
  }

  const matchingBooks = data.books.filter((b) => b.status === status)
  const viewState = resolveAsyncViewState({
    isLoading: isLoadingData,
    hasLoaded: hasLoadedData,
    error: loadError,
    itemCount: matchingBooks.length,
  })

  return (
    <div className="min-h-screen w-full flex flex-col">
      <Navbar />
      <main className="flex-1 w-full pt-5 md:pt-24 pb-24 md:pb-12 px-4 sm:px-6">
        <div className="max-w-4xl mx-auto space-y-5 md:lithub-card md:rounded-3xl md:p-8">
          <header className="space-y-3">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 min-h-[40px] -ml-1.5 px-1.5 text-[13.5px] font-medium text-[#81766D] hover:text-[#38312B] md:text-neutral-500 md:hover:text-neutral-900 transition-colors"
            >
              <ArrowLeft size={16} className="stroke-[1.9]" />
              <span>Library</span>
            </Link>

            <div>
              <h1 className="font-serif md:font-sans text-[28px] md:text-2xl font-semibold md:font-bold text-[#38312B] md:text-neutral-900 leading-[1.15] tracking-tight">
                {title}
              </h1>
              {viewState !== 'loading' && (
                <p className="text-[#81766D] md:text-neutral-500 text-[14px] md:text-[13px] mt-1 tabular-nums">
                  {matchingBooks.length} {matchingBooks.length === 1 ? 'book' : 'books'}
                </p>
              )}
            </div>
          </header>

          {viewState === 'loading' ? (
            <div className="py-14 flex flex-col items-center justify-center gap-2.5">
              <div className="w-6 h-6 border-2 border-[#38312B] md:border-neutral-800 border-t-transparent rounded-full animate-spin" />
              <p className="text-xs text-[#81766D] md:text-neutral-500">{loadingLabel}</p>
            </div>
          ) : viewState === 'error' ? (
            <div className="text-center py-12 px-4 border-t border-[#EAE4DE] md:border-neutral-200">
              <AlertCircle size={22} className="text-[#8A2C2C] mx-auto mb-2 stroke-[1.7]" />
              <p className="text-sm font-medium text-[#38312B] md:text-neutral-900">
                {loadError || 'Could not load books.'}
              </p>
              <button
                type="button"
                onClick={() => refresh()}
                className="mt-4 min-h-[40px] px-4 py-2 rounded-xl bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white text-xs font-medium cursor-pointer"
              >
                Try again
              </button>
            </div>
          ) : viewState === 'empty' ? (
            <div className="text-center py-12 px-4 border-t border-[#EAE4DE] md:border-neutral-200">
              <BookOpen size={24} className="text-[#A49A91] mx-auto mb-2.5 stroke-[1.6]" />
              <h2 className="font-serif md:font-sans text-[17px] font-semibold text-[#38312B] md:text-neutral-900">
                {emptyTitle}
              </h2>
              <p className="text-[13.5px] text-[#81766D] md:text-neutral-500 max-w-xs mx-auto mt-1 leading-relaxed">
                {emptyDescription}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#EAE4DE] md:divide-neutral-200/80">
              {matchingBooks.map((book) => {
                const statusLabel =
                  book.status !== 'finished' && book.progress > 0
                    ? `${getBookStatusLabel(book.status)} · ${book.progress}%`
                    : getBookStatusLabel(book.status)

                return (
                  <button
                    key={book.id}
                    type="button"
                    onClick={() => setSelectedBook(book)}
                    className="w-full py-4 flex items-center gap-4 text-left cursor-pointer active:opacity-80 transition-opacity group"
                  >
                    <div className="w-12 h-[72px] rounded-none bg-[#F6F2EE] md:bg-neutral-100 overflow-hidden flex-shrink-0 relative shadow-[0_2px_8px_rgba(56,49,43,0.1)]">
                      {book.coverImage ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={book.coverImage}
                          alt={book.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[#A49A91]">
                          <BookOpen size={16} />
                        </div>
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <h2 className="font-serif md:font-sans text-[17px] md:text-[15.5px] font-semibold text-[#38312B] md:text-neutral-900 leading-snug truncate group-hover:underline decoration-[#C4BBB2]">
                        {book.title}
                      </h2>
                      <p className="text-[13.5px] text-[#81766D] md:text-neutral-500 truncate mt-0.5">
                        {book.author}
                      </p>
                      <p className="text-[12px] text-[#A49A91] md:text-neutral-400 mt-1 tabular-nums">
                        {statusLabel}
                      </p>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </main>
      <Footer />

      {selectedBook && (
        <BookDetailModal
          book={data.books.find((b) => b.id === selectedBook.id) || selectedBook}
          onClose={() => setSelectedBook(null)}
        />
      )}
    </div>
  )
}
