'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Sparkles } from 'lucide-react'
import { useAuth } from '@/lib/auth-context'
import { useApp } from '@/lib/context'
import { combineLoadingFlags } from '@/lib/ui-state'
import Navbar from '@/components/Navbar'
import AccountMenuButton from '@/components/AccountMenuButton'
import ContinueReading from '@/components/ContinueReading'
import ReadingStreakSection from '@/components/ReadingStreakSection'
import LoanRecordsSection from '@/components/LoanRecordsSection'
import BooksToReadLater from '@/components/BooksToReadLater'
import TabsSection from '@/components/TabsSection'
import PausedAndAbandonedCards from '@/components/PausedAndAbandonedCards'
import Footer from '@/components/Footer'

export default function DashboardPage() {
  const { isAuthenticated, isGuest, isLoading, logout } = useAuth()
  const { isLoadingData, hasLoadedData } = useApp()
  const router = useRouter()

  const handleGuestSignUp = async () => {
    await logout()
    router.push('/')
  }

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
        <div className="w-9 h-9 border-[3px] border-neutral-800 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-neutral-500 font-medium tracking-wide">Loading library...</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen w-full flex flex-col">
      <Navbar />
      {/* Guest Mode Banner */}
      {isGuest && (
        <div className="fixed bottom-[74px] md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-full max-w-xl px-4 animate-fadeIn">
          <div className="flex items-center justify-between gap-2.5 sm:gap-4 bg-neutral-900/90 backdrop-blur-xl text-white rounded-2xl p-3 sm:px-5 sm:py-3.5 shadow-[0_16px_36px_-6px_rgba(0,0,0,0.3)] border border-white/15 ring-1 ring-white/10">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-300 flex-shrink-0">
                <Sparkles size={14} className="stroke-[1.9]" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold leading-none flex items-center gap-1.5 sm:gap-2">
                  <span>Guest mode</span>
                  <span className="text-[8px] sm:text-[9px] uppercase tracking-wider font-bold bg-amber-400/20 text-amber-300 px-1.5 py-0.5 rounded">Preview</span>
                </p>
                <p className="text-[10px] sm:text-[11px] text-white/60 mt-1 truncate">
                  Your library won&apos;t be saved — sign up to keep everything.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleGuestSignUp}
              className="flex-shrink-0 bg-white text-neutral-900 hover:bg-neutral-100 hover:scale-[1.02] active:scale-[0.98] px-3 py-1.5 sm:px-4 sm:py-2 rounded-xl text-[11px] sm:text-xs font-semibold transition-all shadow-sm cursor-pointer"
            >
              Sign up
            </button>
          </div>
        </div>
      )}
      <main className="flex-1 w-full pt-5 md:pt-20 pb-24 md:pb-8">
        <header className="md:hidden px-4 sm:px-6 pt-1 pb-2 max-w-5xl mx-auto w-full flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-serif text-[28px] font-semibold text-[#38312B] leading-[1.15] tracking-tight">
              Welcome back.
            </h1>
            <p className="text-[14.5px] text-[#81766D] font-normal mt-1 leading-snug">
              What will you read next?
            </p>
          </div>
          <div className="-mr-2 -mt-1 shrink-0">
            <AccountMenuButton />
          </div>
        </header>
        <ContinueReading />
        <BooksToReadLater />
        <div className="px-4 sm:px-6 pt-5 md:pt-7 md:mb-10 max-w-5xl mx-auto w-full grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
          <ReadingStreakSection />
          <LoanRecordsSection />
        </div>
        <TabsSection />
        <PausedAndAbandonedCards />
      </main>
      <Footer />
    </div>
  )
}
