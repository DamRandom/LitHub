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
      className="md:hidden fixed bottom-0 inset-x-0 z-50 bg-white/95 backdrop-blur-xl border-t border-neutral-200/80 shadow-[0_-4px_20px_rgba(0,0,0,0.04)]"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <div className="grid grid-cols-4 max-w-lg mx-auto px-1">
        {MOBILE_NAV_ITEMS.map((item) => {
          const isActive = pathname === item.href || (item.href === '/dashboard' && pathname === '/dashboard')
          const Icon = item.icon
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center min-h-[58px] min-w-[44px] py-2 px-1 transition-colors select-none ${
                isActive
                  ? 'text-neutral-950'
                  : 'text-neutral-500 active:text-neutral-800'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[2.5px] rounded-full bg-neutral-900"
                />
              )}
              <Icon
                size={21}
                className={isActive ? 'stroke-[2.25] text-neutral-950' : 'stroke-[1.75] text-neutral-500'}
              />
              <span
                className={`mt-1 text-[12px] leading-none tracking-tight ${
                  isActive ? 'font-bold text-neutral-950' : 'font-medium text-neutral-500'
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
