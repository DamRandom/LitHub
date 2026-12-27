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
        return <Collections embeddedInTabs />
      case 'Finished':
        return <FinishedBooks embeddedInTabs />
      case 'Quotes':
        return <Quotes embeddedInTabs />
      case 'Stats':
        return <Stats embeddedInTabs />
      default:
        return null
    }
  }

  return (
    <section className="flex items-center justify-center px-4 sm:px-6 pb-8 md:pb-20 max-w-5xl mx-auto w-full">
      {/* Mobile: flat, no outer card box; Desktop (md+): preserved .lithub-card */}
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
        className="w-full flex flex-col gap-4 md:gap-6 max-md:bg-transparent max-md:border-0 max-md:shadow-none max-md:p-0 md:lithub-card md:rounded-3xl md:p-6 lg:p-8 md:ring-1 md:ring-black/[0.03]"
      >
        {/* MOBILE EDITORIAL SECTION-HEADER TABS (< md): Flat underline tabs, no outer capsule */}
        <div className="md:hidden w-full overflow-x-auto no-scrollbar border-b border-[#EAE4DE]">
          <div
            role="tablist"
            aria-label="Secciones de biblioteca"
            className="flex items-center gap-5 min-w-max"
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
                  className={`relative min-h-[44px] py-2.5 flex items-center gap-1.5 whitespace-nowrap select-none cursor-pointer transition-colors ${
                    isActive
                      ? 'font-serif text-[16px] font-semibold text-[#38312B]'
                      : 'font-serif text-[15px] font-normal text-[#81766D] active:text-[#38312B]'
                  }`}
                >
                  <Icon
                    size={15}
                    className={`shrink-0 ${
                      isActive ? 'text-[#38312B] stroke-[2]' : 'text-[#A49A91] stroke-[1.6]'
                    }`}
                  />
                  <span>{tab.label}</span>
                  {tab.count !== undefined && tab.count > 0 && (
                    <span
                      className={`font-sans text-[11px] font-medium ml-0.5 ${
                        isActive ? 'text-[#38312B]/80' : 'text-[#A49A91]'
                      }`}
                    >
                      ({tab.count})
                    </span>
                  )}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 inset-x-0 h-[2px] rounded-full bg-[#38312B]"
                    />
                  )}
                </button>
              )
            })}
          </div>
        </div>

        {/* DESKTOP SEGMENTED PILL TABS (>= md) — Preserved */}
        <div className="hidden md:flex items-center justify-center w-full pb-2">
          <div
            role="tablist"
            aria-label="Secciones de biblioteca"
            className="bg-neutral-100/90 p-1.5 rounded-2xl flex items-center justify-between gap-1 max-w-2xl w-full border border-neutral-200/70 shadow-inner"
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
                  className={`flex-1 min-w-0 flex items-center justify-center py-2.5 px-3 rounded-xl text-sm font-semibold transition-all relative select-none cursor-pointer ${
                    isActive
                      ? 'text-neutral-900'
                      : 'text-neutral-500 hover:text-neutral-800 hover:bg-neutral-200/50'
                  }`}
                >
                  {isActive && (
                    <motion.div
                      layoutId="activeTabPill"
                      className="absolute inset-0 bg-white rounded-xl shadow-xs border border-black/5"
                      transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                    />
                  )}
                  <div className="relative z-10 flex items-center justify-center gap-2 min-w-0">
                    <Icon
                      size={16}
                      className={`shrink-0 ${
                        isActive ? 'text-neutral-900 stroke-[2.2]' : 'text-neutral-400 stroke-[1.75]'
                      }`}
                    />
                    <span className="truncate">{tab.label}</span>
                    {tab.count !== undefined && tab.count > 0 && (
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full shrink-0 leading-none ${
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
