'use client'

import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState, useEffect, useRef } from 'react'
import { Plus } from 'lucide-react'
import { motion } from 'framer-motion'
import AddBookModal from './AddBookModal'
import AccountMenuButton from './AccountMenuButton'
import { useAuth } from '@/lib/auth-context'

const navLinks = [
  { name: 'Library', href: '/dashboard' },
  { name: 'Collections', href: '/collections' },
  { name: 'Quotes', href: '/quotes' },
  { name: 'Stats', href: '/stats' },
]

export default function Navbar() {
  const [visible, setVisible] = useState(true)
  const [isMini, setIsMini] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const lastScroll = useRef(0)
  const pathname = usePathname()

  const { isAuthenticated, isGuest } = useAuth()

  useEffect(() => {
    const handleScroll = () => {
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setVisible(true)
        setIsMini(false)
        return
      }
      const currentScroll = window.scrollY
      if (currentScroll <= 0) {
        setVisible(true)
        setIsMini(false)
        lastScroll.current = 0
        return
      }
      const scrollDown = currentScroll > lastScroll.current
      if (scrollDown) {
        setVisible(false)
        setIsMini(true)
      } else {
        setVisible(true)
        setIsMini(false)
      }
      lastScroll.current = currentScroll
    }
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  return (
    <>
      {/* DESKTOP FLOATING NAVBAR (>= md) — Mobile preserves exact per-section editorial headers + MobileBottomNav */}
      <motion.nav
        animate={{
          y: visible ? 0 : -60,
          height: isMini ? 8 : 64,
          opacity: 1,
          borderBottomLeftRadius: isMini ? '8px' : '1.25rem',
          borderBottomRightRadius: isMini ? '8px' : '1.25rem',
        }}
        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        onMouseEnter={() => isMini && setVisible(true)}
        onMouseLeave={() => isMini && setVisible(false)}
        className="hidden md:flex fixed top-0 left-1/2 -translate-x-1/2 z-50 backdrop-blur-2xl bg-white/95 shadow-[0_10px_36px_rgba(0,0,0,0.08)] rounded-b-3xl px-6 max-w-5xl w-[min(92vw,1080px)] flex-col text-neutral-800 select-none overflow-visible border-b border-neutral-200/70 ring-1 ring-black/[0.04]"
      >
        <div className="w-full flex justify-between items-center py-2.5 h-16 shrink-0">
          <Link
            href={isAuthenticated || isGuest ? '/dashboard' : '/'}
            className="h-9 w-[108px] relative mr-6 flex-shrink-0 transition-transform hover:scale-[1.02] active:scale-[0.98]"
          >
            <Image
              src="/images/logo-horizontal.png"
              alt="LitHub"
              fill
              sizes="108px"
              className="object-contain"
              priority
            />
          </Link>

          <div className="flex space-x-1 items-center">
            {navLinks.map((link) => {
              const isActive = pathname === link.href
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold tracking-wide transition-all ${
                    isActive
                      ? 'bg-neutral-900 text-white shadow-sm'
                      : 'text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100/80'
                  }`}
                >
                  {link.name}
                </Link>
              )
            })}

            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="ml-2 flex items-center gap-1.5 bg-gradient-to-r from-neutral-900 via-neutral-900 to-neutral-800 hover:from-neutral-800 hover:to-neutral-700 text-white px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all shadow-sm hover:shadow-md hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
            >
              <Plus size={15} />
              <span>Add</span>
            </button>

            <div className="ml-2">
              <AccountMenuButton />
            </div>
          </div>
        </div>
      </motion.nav>

      <AddBookModal open={addOpen} onClose={() => setAddOpen(false)} />
    </>
  )
}
