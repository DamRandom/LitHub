'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, BookOpen, ChevronRight, AlertCircle } from 'lucide-react'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import { useAuth } from '@/lib/auth-context'
import { useApp } from '@/lib/context'
import { getReadingBooksSorted } from '@/lib/reading-list'
import { combineLoadingFlags, resolveAsyncViewState } from '@/lib/ui-state'

export default function CurrentlyReadingPage() {
  const { isAuthenticated, isGuest, isLoading } = useAuth()
  const { data, isLoadingData, hasLoadedData, loadError, refresh, openReader } = useApp()
  const router = useRouter()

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
          Loading books in progress...
        </p>
      </div>
    )
  }

  const readingBooks = getReadingBooksSorted(data.books)
  const viewState = resolveAsyncViewState({
    isLoading: isLoadingData,
    hasLoaded: hasLoadedData,
    error: loadError,
    itemCount: readingBooks.length,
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
                Currently Reading
              </h1>
              <p className="text-[#81766D] md:text-neutral-500 text-[14px] md:text-[13px] mt-1 tabular-nums">
                {readingBooks.length} {readingBooks.length === 1 ? 'book' : 'books'} in progress
              </p>
            </div>
          </header>

          {viewState === 'loading' ? (
            <div className="py-14 flex flex-col items-center justify-center gap-2.5">
              <div className="w-6 h-6 border-2 border-[#38312B] md:border-neutral-800 border-t-transparent rounded-full animate-spin" />
              <p className="text-xs text-[#81766D] md:text-neutral-500">Loading books…</p>
            </div>
          ) : viewState === 'error' ? (
            <div className="text-center py-12 px-4 border-t border-[#EAE4DE] md:border-neutral-200">
              <AlertCircle size={22} className="text-[#8A2C2C] mx-auto mb-2 stroke-[1.7]" />
              <p className="text-sm font-medium text-[#38312B] md:text-neutral-900">
                {loadError || 'Could not load books in progress.'}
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
                No books currently in progress
              </h2>
              <p className="text-[13.5px] text-[#81766D] md:text-neutral-500 max-w-xs mx-auto mt-1 leading-relaxed">
                Start reading a book from your library to see it listed here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#EAE4DE] md:divide-neutral-200/80">
              {readingBooks.map((book) => (
                <button
                  key={book.id}
                  type="button"
                  onClick={() => openReader(book)}
                  className="w-full py-4 flex items-center gap-4 text-left cursor-pointer active:opacity-80 transition-opacity group"
                >
                  <div className="w-12 h-[72px] rounded-none bg-[#F6F2EE] md:bg-neutral-100 overflow-hidden flex-shrink-0 relative shadow-[0_2px_8px_rgba(56,49,43,0.1)]">
                    {book.coverImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={book.coverImage} alt={book.title} className="w-full h-full object-cover" />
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
                    <p className="text-[13.5px] text-[#81766D] md:text-neutral-500 truncate mt-0.5 mb-2">
                      {book.author}
                    </p>
                    <div className="flex items-center gap-2.5">
                      <div className="flex-1 bg-[#EAE4DE] md:bg-neutral-200/80 rounded-full h-1.5 overflow-hidden">
                        <div
                          className="bg-[#38312B] md:bg-neutral-800 h-full rounded-full transition-all"
                          style={{ width: `${book.progress}%` }}
                        />
                      </div>
                      <span className="text-[12px] font-medium text-[#81766D] md:text-neutral-600 tabular-nums shrink-0">
                        {book.progress}%
                      </span>
                    </div>
                  </div>

                  <ChevronRight
                    size={16}
                    className="text-[#C4BBB2] md:text-neutral-400 flex-shrink-0 group-hover:translate-x-0.5 transition-transform"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  )
}
