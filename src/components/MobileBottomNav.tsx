'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { BookOpen, Layers, Quote, BarChart3 } from 'lucide-react'
import { useAuth } from '@/lib/auth-context'
import { useApp } from '@/lib/context'

const MOBILE_NAV_ITEMS = [
  { name: 'Library', href: '/dashboard', icon: BookOpen },
  { name: 'Collections', href: '/collections', icon: Layers },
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
      className="md:hidden fixed bottom-0 inset-x-0 z-50 bg-[#FBF9F7]/95 backdrop-blur-md border-t border-[#EAE4DE]"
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
                isActive ? 'text-[#38312B]' : 'text-[#A49A91] active:text-[#81766D]'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-7 h-[2px] rounded-full bg-[#38312B]"
                />
              )}
              <Icon
                size={20}
                className={isActive ? 'stroke-[2] text-[#38312B]' : 'stroke-[1.6] text-[#A49A91]'}
              />
              <span
                className={`mt-1 text-[11.5px] leading-none tracking-wide ${
                  isActive ? 'font-semibold text-[#38312B]' : 'font-normal text-[#81766D]'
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
