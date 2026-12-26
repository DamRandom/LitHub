'use client'

import { useState } from 'react'
import { motion } from 'framer-motion'
import { BookCheck, Layers, Quote, BarChart3 } from 'lucide-react'
import Collections from './Collections'
import FinishedBooks from './FinishedBooks'
import Quotes from './Quotes'
import Stats from './Stats'
import { useApp } from '@/lib/context'

export default function TabsSection() {
  const { data } = useApp()
  const [activeTab, setActiveTab] = useState('Collections')

  const finishedCount = data.books.filter((b) => b.status === 'finished').length

  const tabs = [
    { name: 'Collections', icon: Layers, label: 'Colecciones' },
    { name: 'Finished', icon: BookCheck, label: 'Terminados', count: finishedCount },
    { name: 'Quotes', icon: Quote, label: 'Citas', count: data.quotes.length },
    { name: 'Stats', icon: BarChart3, label: 'Estadísticas' },
  ]

  const renderTabContent = () => {
    switch (activeTab) {
      case 'Collections':
        return <Collections />
      case 'Finished':
        return <FinishedBooks />
      case 'Quotes':
        return <Quotes />
      case 'Stats':
        return <Stats />
      default:
        return null
    }
  }

  return (
    <section className="flex items-center justify-center px-4 sm:px-6 pb-8 md:pb-20 max-w-5xl mx-auto w-full">
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: 'easeOut' }}
        className="lithub-card rounded-2xl sm:rounded-3xl p-4 sm:p-6 md:p-8 w-full flex flex-col gap-5 ring-1 ring-black/[0.03]"
      >
        {/* Scrollable on tiny phones, segmented pill bar on >= sm — always >= 44px touch height and >= 12px legible text */}
        <div className="w-full overflow-x-auto no-scrollbar -mx-1 px-1">
          <div
            role="tablist"
            aria-label="Secciones de biblioteca"
            className="bg-neutral-100/90 p-1.5 rounded-2xl flex items-center gap-1 min-w-max sm:min-w-0 sm:max-w-2xl sm:mx-auto border border-neutral-200/70"
          >
            {tabs.map((tab) => {
              const isActive = activeTab === tab.name
              const Icon = tab.icon
              return (
                <button
                  key={tab.name}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.name)}
                  className={`flex-1 min-h-[44px] flex items-center justify-center py-2 px-3.5 sm:px-3 rounded-xl text-[13px] sm:text-sm font-semibold transition-all relative select-none cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'text-neutral-950'
                      : 'text-neutral-500 hover:text-neutral-800'
                  }`}
                >
                  {isActive && (
                    <motion.div
                      layoutId="activeTabPill"
                      className="absolute inset-0 bg-white rounded-xl shadow-xs border border-black/5"
                      transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                    />
                  )}
                  <div className="relative z-10 flex items-center justify-center gap-1.5 sm:gap-2">
                    <Icon
                      size={16}
                      className={`shrink-0 ${isActive ? 'text-neutral-950 stroke-[2.2]' : 'text-neutral-400 stroke-[1.75]'}`}
                    />
                    <span>{tab.label}</span>
                    {tab.count !== undefined && tab.count > 0 && (
                      <span
                        className={`text-xs font-bold px-1.5 py-0.5 rounded-full shrink-0 leading-none ${
                          isActive ? 'bg-neutral-900 text-white' : 'bg-neutral-200 text-neutral-600'
                        }`}
                      >
                        {tab.count}
                      </span>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        <div>{renderTabContent()}</div>
      </motion.div>
    </section>
  )
}
