'use client'

import Image from 'next/image'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useState, useEffect, useRef } from 'react'
import { Plus, Settings, LogOut, LogIn } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import AddBookModal from './AddBookModal'
import { useAuth } from '@/lib/auth-context'

const navLinks = [
  { name: 'Library', href: '/dashboard' },
  { name: 'Collections', href: '/collections' },
  { name: 'Quotes', href: '/quotes' },
  { name: 'Stats', href: '/stats' },
]

export default function Navbar() {
  const [userDropdownOpen, setUserDropdownOpen] = useState(false)
  const [visible, setVisible] = useState(true)
  const [isMini, setIsMini] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const lastScroll = useRef(0)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const mobileDropdownRef = useRef<HTMLDivElement>(null)
  const pathname = usePathname()
  const router = useRouter()

  const { currentUser, isAuthenticated, isGuest, logout } = useAuth()
  const isOnSettings = pathname === '/settings'

  useEffect(() => {
    const handleScroll = () => {
      // Only collapse into mini bar on desktop (>= 768px) where hover expansion works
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
        setUserDropdownOpen(false)
      } else {
        setVisible(true)
        setIsMini(false)
      }
      lastScroll.current = currentScroll
    }
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node
      const inDesktop = dropdownRef.current?.contains(target)
      const inMobile = mobileDropdownRef.current?.contains(target)
      if (!inDesktop && !inMobile) {
        setUserDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleLogout = async () => {
    await logout()
    setUserDropdownOpen(false)
    router.push('/')
  }

  return (
    <>
      {/* MOBILE COMPACT EDITORIAL HEADER (< md) */}
      <header
        className="md:hidden fixed top-0 inset-x-0 z-50 bg-[#FBF9F7]/95 backdrop-blur-md border-b border-[#EAE4DE]"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        <div className="flex items-center justify-between h-14 px-4">
          <Link
            href={isAuthenticated || isGuest ? '/dashboard' : '/'}
            className="flex items-center gap-2 min-h-[44px] flex-shrink-0"
            aria-label="LitHub Home"
          >
            <span className="font-serif text-[23px] font-semibold tracking-tight text-[#38312B] leading-none">
              LitHub
            </span>
          </Link>

          <div className="flex items-center">
            <div className="relative" ref={mobileDropdownRef}>
              {isAuthenticated && currentUser ? (
                <button
                  type="button"
                  onClick={() => setUserDropdownOpen((o) => !o)}
                  className="w-10 h-10 rounded-full overflow-hidden bg-[#F3EDE7] border border-[#E2D9D0] text-[#38312B] font-medium text-[13px] flex items-center justify-center active:bg-[#EAE2D9] transition-colors cursor-pointer"
                  aria-label="Account menu"
                >
                  {currentUser.avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={currentUser.avatar}
                      alt={`${currentUser.nombre} ${currentUser.apellido}`}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <>
                      {currentUser.nombre.charAt(0)}
                      {currentUser.apellido.charAt(0)}
                    </>
                  )}
                </button>
              ) : isGuest ? (
                <button
                  type="button"
                  onClick={() => setUserDropdownOpen((o) => !o)}
                  className="min-w-[42px] h-10 px-3 rounded-full bg-[#F3EDE7] border border-[#E2D9D0] text-[#38312B] font-medium text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  aria-label="Guest account"
                >
                  <span aria-hidden="true" className="text-[#81766D]">✦</span>
                  <span>Guest</span>
                </button>
              ) : (
                <Link
                  href="/"
                  className="inline-flex items-center justify-center min-h-[42px] px-3.5 rounded-xl bg-[#38312B] text-[#FBF9F7] text-xs font-medium"
                >
                  Sign In
                </Link>
              )}

              <AnimatePresence>
                {userDropdownOpen && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.96, y: 6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: 6 }}
                    transition={{ duration: 0.14 }}
                    className="absolute right-0 top-full mt-2 w-60 bg-[#FFFFFF] rounded-2xl shadow-[0_12px_30px_rgba(56,49,43,0.08)] border border-[#EAE4DE] py-2 text-[#38312B] z-50 overflow-hidden"
                  >
                    {currentUser ? (
                      <>
                        <div className="px-4 py-3 border-b border-[#F0EAE4] bg-[#FBF9F7]">
                          <p className="text-sm font-semibold text-[#38312B] truncate">
                            {currentUser.nombre} {currentUser.apellido}
                          </p>
                          <p className="text-xs font-mono text-[#81766D] truncate mt-0.5">
                            @{currentUser.usuario}
                          </p>
                        </div>
                        {!isOnSettings && (
                          <div className="py-1">
                            <Link
                              href="/settings"
                              onClick={() => setUserDropdownOpen(false)}
                              className="flex items-center gap-2.5 px-4 min-h-[44px] text-sm font-medium text-[#38312B] active:bg-[#FBF9F7]"
                            >
                              <Settings size={16} className="text-[#81766D]" />
                              <span>Settings</span>
                            </Link>
                          </div>
                        )}
                        <div className={`${!isOnSettings ? 'border-t border-[#F0EAE4] pt-1' : 'pt-1'}`}>
                          <button
                            type="button"
                            onClick={handleLogout}
                            className="w-full flex items-center gap-2.5 px-4 min-h-[44px] text-sm font-medium text-red-700 active:bg-red-50/70 text-left"
                          >
                            <LogOut size={16} className="text-red-500" />
                            <span>Sign Out</span>
                          </button>
                        </div>
                      </>
                    ) : isGuest ? (
                      <>
                        <div className="px-4 py-3 border-b border-[#F0EAE4] bg-[#FBF9F7]">
                          <p className="text-sm font-semibold text-[#38312B]">Guest mode</p>
                          <p className="text-xs text-[#81766D] mt-0.5 leading-relaxed">
                            Sign in to sync your library across devices.
                          </p>
                        </div>
                        <div className="py-1">
                          <button
                            type="button"
                            onClick={handleLogout}
                            className="w-full flex items-center gap-2.5 px-4 min-h-[44px] text-sm font-semibold text-[#38312B] active:bg-[#FBF9F7] text-left"
                          >
                            <LogIn size={16} className="text-[#81766D]" />
                            <span>Sign In / Register</span>
                          </button>
                        </div>
                      </>
                    ) : null}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </header>

      {/* DESKTOP FLOATING NAVBAR (>= md) — Preserved */}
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
            className="w-24 h-8 relative mr-6 flex-shrink-0 transition-transform hover:scale-[1.02] active:scale-[0.98]"
          >
            <Image
              src="/logo/lithub.png"
              alt="LitHub Logo"
              fill
              style={{ objectFit: 'contain' }}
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

            <div className="relative ml-2" ref={dropdownRef}>
              {isAuthenticated && currentUser ? (
                <button
                  type="button"
                  onClick={() => setUserDropdownOpen(!userDropdownOpen)}
                  className="flex items-center gap-2 p-1 pl-1.5 pr-2.5 rounded-full bg-white/80 hover:bg-white border border-neutral-200/80 hover:border-neutral-300 shadow-2xs transition-all text-neutral-800 cursor-pointer"
                  aria-label="User profile"
                >
                  <div className="w-7 h-7 rounded-full overflow-hidden bg-neutral-900 text-white font-bold text-xs flex items-center justify-center shadow-xs">
                    {currentUser.avatar ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={currentUser.avatar}
                        alt={`${currentUser.nombre} ${currentUser.apellido}`}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <>
                        {currentUser.nombre.charAt(0)}
                        {currentUser.apellido.charAt(0)}
                      </>
                    )}
                  </div>
                  <span className="text-xs font-semibold max-w-[100px] truncate text-neutral-900">
                    {currentUser.nombre}
                  </span>
                </button>
              ) : isGuest ? (
                <button
                  type="button"
                  onClick={() => setUserDropdownOpen(!userDropdownOpen)}
                  className="flex items-center gap-2 p-1 pl-1.5 pr-2.5 rounded-full bg-amber-50 hover:bg-amber-100/70 border border-amber-200/70 shadow-2xs transition-all text-amber-900 cursor-pointer"
                  aria-label="Guest user"
                >
                  <div className="w-7 h-7 rounded-full bg-gradient-to-br from-amber-300 to-amber-400 text-amber-950 font-bold text-[11px] flex items-center justify-center shadow-xs">
                    ✦
                  </div>
                  <span className="text-xs font-semibold text-amber-900">Guest</span>
                </button>
              ) : (
                <Link
                  href="/"
                  className="flex items-center gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all shadow-xs hover:scale-[1.02] active:scale-[0.98]"
                >
                  <LogIn size={14} />
                  <span>Sign In</span>
                </Link>
              )}

              <AnimatePresence>
                {userDropdownOpen && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: 10 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: 10 }}
                    transition={{ duration: 0.15 }}
                    className="absolute right-0 top-full mt-2 w-56 bg-white rounded-2xl shadow-xl border border-neutral-200/80 py-2 text-neutral-700 z-50 overflow-hidden"
                  >
                    {currentUser ? (
                      <>
                        <div className="px-4 py-2.5 border-b border-neutral-100 bg-neutral-50/70">
                          <p className="text-xs font-bold text-neutral-900 truncate">
                            {currentUser.nombre} {currentUser.apellido}
                          </p>
                          <p className="text-[11px] font-mono text-neutral-500 truncate">
                            @{currentUser.usuario}
                          </p>
                          <span className="inline-block mt-1 text-[9px] uppercase font-bold tracking-wider px-2 py-0.5 bg-neutral-200 text-neutral-800 rounded">
                            {currentUser.rol || 'user'}
                          </span>
                        </div>
                        {!isOnSettings && (
                          <div className="py-1">
                            <Link
                              href="/settings"
                              onClick={() => setUserDropdownOpen(false)}
                              className="flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 hover:text-gray-900 transition"
                            >
                              <Settings className="w-4 h-4 text-gray-400" />
                              <span>Settings</span>
                            </Link>
                          </div>
                        )}
                        <div className={`${!isOnSettings ? 'border-t border-gray-100 pt-1' : 'pt-1'}`}>
                          <button
                            type="button"
                            onClick={handleLogout}
                            className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-red-600 hover:bg-red-50 transition text-left"
                          >
                            <LogOut className="w-4 h-4 text-red-400" />
                            <span>Sign Out</span>
                          </button>
                        </div>
                      </>
                    ) : isGuest ? (
                      <>
                        <div className="px-4 py-2.5 border-b border-neutral-100 bg-amber-50/60">
                          <p className="text-xs font-bold text-amber-900">Browsing as Guest</p>
                          <p className="text-[10.5px] text-amber-700 mt-0.5 leading-relaxed">
                            Your data won&apos;t be saved. Create an account to keep your library.
                          </p>
                        </div>
                        <div className="py-1">
                          <button
                            type="button"
                            onClick={handleLogout}
                            className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-gray-50 hover:text-gray-900 transition text-left"
                          >
                            <LogIn className="w-4 h-4 text-gray-400" />
                            <span>Sign In</span>
                          </button>
                        </div>
                        <div className="border-t border-gray-100 pt-1">
                          <button
                            type="button"
                            onClick={handleLogout}
                            className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-red-600 hover:bg-red-50 transition text-left"
                          >
                            <LogOut className="w-4 h-4 text-red-400" />
                            <span>Exit guest mode</span>
                          </button>
                        </div>
                      </>
                    ) : null}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </motion.nav>

      <AddBookModal open={addOpen} onClose={() => setAddOpen(false)} />
    </>
  )
}
