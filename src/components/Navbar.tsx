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
  const desktopDropdownRef = useRef<HTMLDivElement>(null)
  const mobileDropdownRef = useRef<HTMLDivElement>(null)
  const pathname = usePathname()
  const router = useRouter()

  const { currentUser, isAuthenticated, isGuest, logout } = useAuth()
  const isOnSettings = pathname === '/settings'

  const userInitials = currentUser
    ? `${currentUser.nombre?.trim().charAt(0) || ''}${currentUser.apellido?.trim().charAt(0) || ''}`.toUpperCase() ||
      currentUser.usuario.charAt(0).toUpperCase()
    : 'G'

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

  // Close dropdown on outside click or Escape key
  useEffect(() => {
    if (!userDropdownOpen) return
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node
      const inDesktop = desktopDropdownRef.current?.contains(target)
      const inMobile = mobileDropdownRef.current?.contains(target)
      if (!inDesktop && !inMobile) {
        setUserDropdownOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setUserDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [userDropdownOpen])

  const handleLogout = async () => {
    await logout()
    setUserDropdownOpen(false)
    router.push('/')
  }

  const renderUserMenu = () => (
    <AnimatePresence>
      {userDropdownOpen && (
        <motion.div
          role="menu"
          initial={{ opacity: 0, scale: 0.96, y: 6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 6 }}
          transition={{ duration: 0.14 }}
          className="absolute right-0 top-full mt-2 w-56 bg-[#FFFFFF] rounded-2xl shadow-xl border border-[#EAE4DE] md:border-neutral-200/80 py-2 text-[#38312B] md:text-neutral-700 z-50 overflow-hidden"
        >
          {currentUser ? (
            <>
              <div className="px-4 py-2.5 border-b border-[#F0EAE4] md:border-neutral-100 bg-[#FAF8F5] md:bg-neutral-50/70">
                <p className="text-xs font-semibold text-[#38312B] md:text-neutral-900 truncate">
                  {currentUser.nombre} {currentUser.apellido}
                </p>
                <p className="text-[11px] font-mono text-[#81766D] md:text-neutral-500 truncate">
                  @{currentUser.usuario}
                </p>
              </div>
              {!isOnSettings && (
                <div className="py-1">
                  <Link
                    role="menuitem"
                    href="/settings"
                    onClick={() => setUserDropdownOpen(false)}
                    className="flex items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-[#38312B] md:text-gray-700 hover:bg-[#FAF8F5] md:hover:bg-gray-50 transition"
                  >
                    <Settings className="w-4 h-4 text-[#81766D] md:text-gray-400" />
                    <span>Settings</span>
                  </Link>
                </div>
              )}
              <div className={`${!isOnSettings ? 'border-t border-[#F0EAE4] md:border-gray-100 pt-1' : 'pt-1'}`}>
                <button
                  role="menuitem"
                  type="button"
                  onClick={handleLogout}
                  className="w-full flex items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-[#8A2C2C] md:text-red-600 hover:bg-red-50/70 transition text-left cursor-pointer"
                >
                  <LogOut className="w-4 h-4 text-[#A94444] md:text-red-400" />
                  <span>Sign Out</span>
                </button>
              </div>
            </>
          ) : isGuest ? (
            <>
              <div className="px-4 py-2.5 border-b border-[#F0EAE4] bg-[#FAF8F5]">
                <p className="text-xs font-semibold text-[#38312B]">Browsing as Guest</p>
                <p className="text-[10.5px] text-[#81766D] mt-0.5 leading-relaxed">
                  Sign in to access your profile and sync your library.
                </p>
              </div>
              <div className="py-1">
                <button
                  role="menuitem"
                  type="button"
                  onClick={handleLogout}
                  className="w-full flex items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-[#38312B] hover:bg-[#FAF8F5] transition text-left cursor-pointer"
                >
                  <LogIn className="w-4 h-4 text-[#81766D]" />
                  <span>Sign In</span>
                </button>
              </div>
              <div className="border-t border-[#F0EAE4] pt-1">
                <button
                  role="menuitem"
                  type="button"
                  onClick={handleLogout}
                  className="w-full flex items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-[#8A2C2C] hover:bg-red-50/70 transition text-left cursor-pointer"
                >
                  <LogOut className="w-4 h-4 text-[#A94444]" />
                  <span>Exit guest mode</span>
                </button>
              </div>
            </>
          ) : null}
        </motion.div>
      )}
    </AnimatePresence>
  )

  return (
    <>
      {/* MOBILE TOP-RIGHT PROFILE ACCESS (< md) — compact, editorial, zero overlap with section headers */}
      <div className="md:hidden w-full max-w-5xl mx-auto px-4 sm:px-6 pt-3 pb-0 flex items-center justify-end relative z-40">
        <div className="relative" ref={mobileDropdownRef}>
          {isAuthenticated && currentUser ? (
            <button
              type="button"
              onClick={() => setUserDropdownOpen((open) => !open)}
              aria-label="User profile and settings"
              aria-haspopup="menu"
              aria-expanded={userDropdownOpen}
              className="w-11 h-11 rounded-full flex items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38312B]/40 cursor-pointer active:scale-[0.96] transition-transform"
            >
              <span className="w-9 h-9 rounded-full overflow-hidden bg-[#38312B] text-[#FBF9F7] border border-[#EAE4DE] font-semibold text-xs flex items-center justify-center">
                {currentUser.avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={currentUser.avatar}
                    alt={`${currentUser.nombre} ${currentUser.apellido}`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  userInitials
                )}
              </span>
            </button>
          ) : isGuest ? (
            <button
              type="button"
              onClick={() => setUserDropdownOpen((open) => !open)}
              aria-label="Guest profile menu"
              aria-haspopup="menu"
              aria-expanded={userDropdownOpen}
              className="w-11 h-11 rounded-full flex items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38312B]/40 cursor-pointer active:scale-[0.96] transition-transform"
            >
              <span className="w-9 h-9 rounded-full bg-[#F3EFE8] text-[#38312B] border border-[#EAE4DE] font-semibold text-xs flex items-center justify-center">
                G
              </span>
            </button>
          ) : (
            <Link
              href="/"
              aria-label="Sign in"
              className="min-h-[40px] inline-flex items-center gap-1.5 bg-[#38312B] text-[#FBF9F7] px-3.5 py-1.5 rounded-full text-xs font-medium"
            >
              <LogIn size={14} />
              <span>Sign In</span>
            </Link>
          )}
          {renderUserMenu()}
        </div>
      </div>
      {/* DESKTOP FLOATING NAVBAR (>= md) — Mobile uses per-section editorial headers + MobileBottomNav */}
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

            <div className="relative ml-2" ref={desktopDropdownRef}>
              {isAuthenticated && currentUser ? (
                <button
                  type="button"
                  onClick={() => setUserDropdownOpen((open) => !open)}
                  className="flex items-center gap-2 p-1 pl-1.5 pr-2.5 rounded-full bg-white/80 hover:bg-white border border-neutral-200/80 hover:border-neutral-300 shadow-2xs transition-all text-neutral-800 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38312B]/40"
                  aria-label="User profile and settings"
                  aria-haspopup="menu"
                  aria-expanded={userDropdownOpen}
                >
                  <div className="w-7 h-7 rounded-full overflow-hidden bg-[#38312B] text-[#FBF9F7] font-semibold text-xs flex items-center justify-center shadow-xs">
                    {currentUser.avatar ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={currentUser.avatar}
                        alt={`${currentUser.nombre} ${currentUser.apellido}`}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      userInitials
                    )}
                  </div>
                  <span className="text-xs font-semibold max-w-[100px] truncate text-neutral-900">
                    {currentUser.nombre}
                  </span>
                </button>
              ) : isGuest ? (
                <button
                  type="button"
                  onClick={() => setUserDropdownOpen((open) => !open)}
                  className="flex items-center gap-2 p-1 pl-1.5 pr-2.5 rounded-full bg-[#F3EFE8] hover:bg-[#EAE4DE] border border-[#EAE4DE] shadow-2xs transition-all text-[#38312B] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38312B]/40"
                  aria-label="Guest profile menu"
                  aria-haspopup="menu"
                  aria-expanded={userDropdownOpen}
                >
                  <div className="w-7 h-7 rounded-full bg-[#38312B] text-[#FBF9F7] font-semibold text-[11px] flex items-center justify-center shadow-xs">
                    G
                  </div>
                  <span className="text-xs font-semibold text-[#38312B]">Guest</span>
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

              {renderUserMenu()}
            </div>
          </div>
        </div>
      </motion.nav>

      <AddBookModal open={addOpen} onClose={() => setAddOpen(false)} />
    </>
  )
}
