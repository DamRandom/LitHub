'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Navbar from '@/components/Navbar'
import Collections from '@/components/Collections'
import Footer from '@/components/Footer'
import { useAuth } from '@/lib/auth-context'
import { useApp } from '@/lib/context'
import { combineLoadingFlags } from '@/lib/ui-state'

export default function CollectionsPage() {
  const { isAuthenticated, isGuest, isLoading } = useAuth()
  const { isLoadingData, hasLoadedData } = useApp()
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
          Loading collections...
        </p>
      </div>
    )
  }

  return (
    <div className="min-h-screen w-full flex flex-col">
      <Navbar />
      <main className="flex-1 w-full pt-5 md:pt-24 pb-24 md:pb-12 px-4 sm:px-6">
        <div className="max-w-5xl mx-auto min-h-[70vh] md:lithub-card md:rounded-3xl md:p-8 md:ring-1 md:ring-black/[0.03]">
          <Collections />
        </div>
      </main>
      <Footer />
    </div>
  )
}
