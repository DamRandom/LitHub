'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useState, useEffect, useRef } from 'react'
import { Menu, Settings, LogOut, LogIn } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import { useAuth } from '@/lib/auth-context'

interface AccountMenuButtonProps {
  /** Optional extra classes for the trigger button */
  buttonClassName?: string
}

export default function AccountMenuButton({ buttonClassName = '' }: AccountMenuButtonProps) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const firstItemRef = useRef<HTMLElement | null>(null)
  const pathname = usePathname()
  const router = useRouter()

  const { currentUser, isAuthenticated, isGuest, logout } = useAuth()
  const isOnSettings = pathname === '/settings'

  const userInitials = currentUser
    ? `${currentUser.nombre?.trim().charAt(0) || ''}${currentUser.apellido?.trim().charAt(0) || ''}`.toUpperCase() ||
      currentUser.usuario.charAt(0).toUpperCase()
    : 'G'

  const fullName = currentUser
    ? `${currentUser.nombre || ''} ${currentUser.apellido || ''}`.trim() || currentUser.usuario
    : ''

  useEffect(() => {
    if (!open) return

    const handleClickOutside = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  // Close menu when route changes
  useEffect(() => {
    setOpen(false)
  }, [pathname])

  const handleLogout = async () => {
    setOpen(false)
    await logout()
    router.push('/')
  }

  if (!isAuthenticated && !isGuest) {
    return (
      <Link
        href="/"
        aria-label="Sign in"
        className="inline-flex items-center gap-1.5 bg-[#38312B] hover:bg-[#2B2520] text-[#FBF9F7] px-3.5 py-2 rounded-xl text-xs font-medium transition-colors"
      >
        <LogIn size={14} className="stroke-[1.8]" />
        <span>Sign In</span>
      </Link>
    )
  }

  return (
    <div className="relative" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault()
            setOpen(true)
            setTimeout(() => firstItemRef.current?.focus(), 20)
          }
        }}
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        className={`w-11 h-11 md:w-9 md:h-9 rounded-xl flex items-center justify-center text-[#38312B] md:text-neutral-700 hover:bg-[#F3EFE8]/80 md:hover:bg-neutral-100 active:scale-[0.96] transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#38312B]/40 ${buttonClassName}`}
      >
        <Menu size={21} className="md:w-[19px] md:h-[19px] stroke-[1.75]" aria-hidden="true" />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            aria-label="Account options"
            initial={{ opacity: 0, scale: 0.96, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className="absolute right-0 top-full mt-2 w-60 max-w-[calc(100vw-2rem)] bg-[#FFFFFF] rounded-2xl border border-[#EAE4DE] shadow-[0_12px_32px_-8px_rgba(56,49,43,0.14)] overflow-hidden z-50"
          >
            {isAuthenticated && currentUser ? (
              <>
                {/* Account card header: circular avatar + full name */}
                <div className="px-4 py-3.5 border-b border-[#F0EAE4] flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full overflow-hidden bg-[#38312B] text-[#FBF9F7] border border-[#EAE4DE] flex items-center justify-center text-xs font-semibold shrink-0">
                    {currentUser.avatar ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={currentUser.avatar}
                        alt={fullName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span>{userInitials}</span>
                    )}
                  </div>
                  <p className="text-[13.5px] font-semibold text-[#38312B] leading-snug truncate">
                    {fullName}
                  </p>
                </div>

                {/* Actions */}
                <div className="py-1.5">
                  {!isOnSettings && (
                    <Link
                      ref={(el) => {
                        firstItemRef.current = el
                      }}
                      role="menuitem"
                      href="/settings"
                      onClick={() => setOpen(false)}
                      className="flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-medium text-[#38312B] hover:bg-[#FAF8F5] focus:bg-[#FAF8F5] focus:outline-none transition-colors"
                    >
                      <Settings size={16} className="text-[#81766D] stroke-[1.75]" aria-hidden="true" />
                      <span>Settings</span>
                    </Link>
                  )}

                  <button
                    ref={(el) => {
                      if (isOnSettings) firstItemRef.current = el
                    }}
                    role="menuitem"
                    type="button"
                    onClick={handleLogout}
                    className="w-full flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-medium text-[#8A2C2C] hover:bg-red-50/70 focus:bg-red-50/70 focus:outline-none transition-colors text-left cursor-pointer"
                  >
                    <LogOut size={16} className="text-[#A94444] stroke-[1.75]" aria-hidden="true" />
                    <span>Log out</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                {/* Guest header */}
                <div className="px-4 py-3.5 border-b border-[#F0EAE4] flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-[#F3EFE8] text-[#38312B] border border-[#EAE4DE] flex items-center justify-center text-xs font-semibold shrink-0">
                    G
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-[#38312B] leading-snug">Guest</p>
                    <p className="text-[11px] text-[#81766D] leading-snug">Preview session</p>
                  </div>
                </div>

                <div className="py-1.5">
                  <button
                    ref={(el) => {
                      firstItemRef.current = el
                    }}
                    role="menuitem"
                    type="button"
                    onClick={handleLogout}
                    className="w-full flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-medium text-[#38312B] hover:bg-[#FAF8F5] focus:bg-[#FAF8F5] focus:outline-none transition-colors text-left cursor-pointer"
                  >
                    <LogIn size={16} className="text-[#81766D] stroke-[1.75]" aria-hidden="true" />
                    <span>Sign in</span>
                  </button>
                  <button
                    role="menuitem"
                    type="button"
                    onClick={handleLogout}
                    className="w-full flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-medium text-[#8A2C2C] hover:bg-red-50/70 focus:bg-red-50/70 focus:outline-none transition-colors text-left cursor-pointer"
                  >
                    <LogOut size={16} className="text-[#A94444] stroke-[1.75]" aria-hidden="true" />
                    <span>Log out</span>
                  </button>
                </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
