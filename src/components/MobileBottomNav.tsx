'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { BookOpen, Layers, Quote, BarChart3 } from 'lucide-react'
import { useAuth } from '@/lib/auth-context'
import { useApp } from '@/lib/context'

const MOBILE_NAV_ITEMS = [
  { name: 'Library', href: '/dashboard', icon: BookOpen },
  { name: 'Series', href: '/collections', icon: Layers },
  { name: 'Quotes', href: '/quotes', icon: Quote },
  { name: 'Stats', href: '/stats', icon: BarChart3 },
]

const HIDDEN_PATHS = ['/', '/login', '/register']

export default function MobileBottomNav() {
  const pathname = usePathname()
  const { isAuthenticated, isGuest } = useAuth()
  const { activeReaderBook } = useApp()

  if (activeReaderBook) return null
  if (!isAuthenticated && !isGuest) return null
  if (HIDDEN_PATHS.includes(pathname)) return null

  return (
    <nav
      aria-label="Mobile navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-50 bg-[#FFFFFF]/95 backdrop-blur-md border-t border-[#E5E5E5]"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <div className="grid grid-cols-4 max-w-lg mx-auto px-2">
        {MOBILE_NAV_ITEMS.map((item) => {
          const isActive = pathname === item.href
          const Icon = item.icon
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center min-h-[58px] min-w-[44px] py-2 px-1 transition-colors select-none ${
                isActive ? 'text-[#111111]' : 'text-[#737373] active:text-[#525252]'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-7 h-[2px] rounded-full bg-[#111111]"
                />
              )}
              <Icon
                size={20}
                className={isActive ? 'stroke-[2] text-[#111111]' : 'stroke-[1.6] text-[#737373]'}
              />
              <span
                className={`mt-1 text-[11.5px] leading-none tracking-wide ${
                  isActive ? 'font-semibold text-[#111111]' : 'font-normal text-[#525252]'
                }`}
              >
                {item.name}
              </span>
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
