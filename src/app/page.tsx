'use client'

import { useEffect, useState, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Image from 'next/image'
import { motion, AnimatePresence, useMotionValue, useSpring } from 'framer-motion'
import {
  User,
  Lock,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  UserX,
} from 'lucide-react'
import { useAuth } from '@/lib/auth-context'

export default function AuthPage() {
  const { login, loginAsGuest, isAuthenticated, isGuest, isLoading } = useAuth()
  const router = useRouter()

  const [showPassword, setShowPassword] = useState(false)

  // Login form state
  const [lUser, setLUser] = useState('')
  const [lPass, setLPass] = useState('')

  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  // Interactive mouse lighting with slow, fluid physics
  const cardRef = useRef<HTMLDivElement>(null)
  const rawMouseX = useMotionValue(700)
  const rawMouseY = useMotionValue(400)

  // Luxurious fluid inertia: lower stiffness and high damping create a smooth, liquid drag
  const smoothX = useSpring(rawMouseX, { stiffness: 65, damping: 26, mass: 1.1 })
  const smoothY = useSpring(rawMouseY, { stiffness: 65, damping: 26, mass: 1.1 })

  // Relative mouse coordinates within the card for specular reflection
  const cardRelX = useMotionValue(200)
  const cardRelY = useMotionValue(200)
  const smoothCardRelX = useSpring(cardRelX, { stiffness: 75, damping: 28 })
  const smoothCardRelY = useSpring(cardRelY, { stiffness: 75, damping: 28 })

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const centerX = window.innerWidth / 2
      const centerY = window.innerHeight / 2
      rawMouseX.set(centerX)
      rawMouseY.set(centerY)
    }
  }, [rawMouseX, rawMouseY])

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    rawMouseX.set(e.clientX)
    rawMouseY.set(e.clientY)

    if (cardRef.current) {
      const rect = cardRef.current.getBoundingClientRect()
      cardRelX.set(e.clientX - rect.left)
      cardRelY.set(e.clientY - rect.top)
    }
  }

  useEffect(() => {
    if (!isLoading && (isAuthenticated || isGuest)) {
      router.replace('/dashboard')
    }
  }, [isAuthenticated, isGuest, isLoading, router])

  const handleGuestLogin = () => {
    loginAsGuest()
    window.location.replace('/dashboard')
  }

  const clearFeedback = () => {
    setError(null)
    setSuccess(null)
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    clearFeedback()
    setLoading(true)

    const res = await login(lUser, lPass)
    if (res.success) {
      setSuccess('Welcome back. Opening your library…')
      setTimeout(() => {
        window.location.replace('/dashboard')
      }, 500)
    } else {
      setError(res.message)
      setLoading(false)
    }
  }

  if (isLoading || isAuthenticated || isGuest) {
    return (
      <div className="h-screen w-full bg-white flex items-center justify-center">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.8 }}
          className="flex flex-col items-center gap-4"
        >
          <div className="w-9 h-9 border-[2.5px] border-neutral-800 border-t-transparent rounded-full animate-spin" />
          <span className="text-xs tracking-widest text-neutral-400 font-medium uppercase">
            LitHub
          </span>
        </motion.div>
      </div>
    )
  }

  return (
    <div
      onPointerMove={handlePointerMove}
      className="relative min-h-screen w-full overflow-x-hidden bg-white flex flex-col items-center justify-center p-3.5 sm:p-8 select-none"
    >
      {/* ── INTERACTIVE MOUSE GRADIENTS (Deluxe Ambient Lighting) ── */}
      {/* 1. Primary warm soft diffusion */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none fixed -inset-[400px] z-0 opacity-50"
        style={{
          background: `radial-gradient(700px circle at ${smoothX}px ${smoothY}px, rgba(245, 158, 11, 0.06), rgba(99, 102, 241, 0.03) 45%, transparent 70%)`,
        }}
      />

      {/* 2. Delicate slate-tinted accent */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none fixed -inset-[300px] z-0 opacity-20 mix-blend-multiply"
        style={{
          background: `radial-gradient(450px circle at ${smoothX}px ${smoothY}px, rgba(99, 102, 241, 0.08), transparent 70%)`,
        }}
      />

      {/* 3. Subtle editorial grid pattern */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.025]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(0,0,0,0.6) 1px, transparent 1px), linear-gradient(90deg, rgba(0,0,0,0.6) 1px, transparent 1px)',
          backgroundSize: '56px 56px',
        }}
      />

      {/* 4. Ambient corner lights — subtle on white */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -top-40 -left-40 w-[500px] h-[500px] rounded-full bg-gradient-to-br from-amber-100/20 via-amber-50/10 to-transparent blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -bottom-40 -right-40 w-[500px] h-[500px] rounded-full bg-gradient-to-tl from-indigo-100/15 via-violet-50/10 to-transparent blur-3xl"
      />

      {/* ── FLOATING LUXURY CARD ── */}
      <motion.div
        ref={cardRef}
        layout
        transition={{
          layout: { duration: 0.65, ease: [0.16, 1, 0.3, 1] },
        }}
        initial={{ opacity: 0, y: 24, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        className="relative z-10 w-full max-w-[440px] transition-all duration-700 ease-[cubic-bezier(0.16,1,0.3,1)]"
      >
        {/* Outer ambient card shadow and border */}
        <div className="relative rounded-[2.25rem] p-[1px] bg-gradient-to-b from-white/95 via-white/70 to-white/40 shadow-[0_30px_90px_-20px_rgba(28,25,23,0.08),0_12px_32px_-10px_rgba(0,0,0,0.04),0_1px_2px_rgba(0,0,0,0.03)]">
          {/* Card surface with frosted glass & internal sheen */}
          <div className="relative overflow-hidden rounded-[2.2rem] bg-white/80 backdrop-blur-2xl px-5 py-6 sm:px-9 sm:py-10 border border-white/80">
            {/* Interactive specular highlight gliding across the card surface */}
            <motion.div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-px opacity-60 transition-opacity duration-500"
              style={{
                background: `radial-gradient(420px circle at ${smoothCardRelX}px ${smoothCardRelY}px, rgba(255, 255, 255, 0.95), transparent 70%)`,
              }}
            />

            {/* ── CARD HEADER ── */}
            <div className="relative z-10 flex flex-col items-center text-center">
              {/* Official Vertical Logo */}
              <div className="mb-1">
                <Image
                  src="/images/logo-vertical.png"
                  alt="LitHub"
                  width={120}
                  height={120}
                  className="w-[104px] sm:w-[116px] h-auto object-contain"
                  priority
                />
              </div>

              <p className="text-[12.5px] text-neutral-500 font-normal tracking-tight mt-1 max-w-[320px]">
                A curated sanctuary for the quiet art of reading.
              </p>
            </div>

            <div className="relative z-10 mt-6 mb-4" />

            {/* ── FEEDBACK ALERTS ── */}
            <AnimatePresence mode="wait">
              {error && (
                <motion.div
                  initial={{ opacity: 0, y: -8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.98 }}
                  transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                  className="relative z-10 mb-5 p-3.5 bg-red-50/85 border border-red-200/70 rounded-2xl text-red-900 text-xs flex items-center gap-2.5 shadow-2xs"
                >
                  <AlertCircle size={15} className="text-red-600 flex-shrink-0" />
                  <span className="font-medium leading-relaxed">{error}</span>
                </motion.div>
              )}

              {success && (
                <motion.div
                  initial={{ opacity: 0, y: -8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.98 }}
                  transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                  className="relative z-10 mb-5 p-3.5 bg-neutral-900 text-white rounded-2xl text-xs flex items-center gap-2.5 shadow-[0_8px_20px_-4px_rgba(0,0,0,0.18)]"
                >
                  <CheckCircle2 size={15} className="text-emerald-400 flex-shrink-0" />
                  <span className="font-medium leading-relaxed">{success}</span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* ── FORM CONTAINER ── */}
            <div className="relative z-10">
              <motion.form
                key="login-view"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                onSubmit={handleLogin}
                className="space-y-4"
              >
                    {/* Username */}
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-semibold text-neutral-600 tracking-wide uppercase">
                        Username
                      </label>
                      <div className="relative flex items-center group">
                        <User
                          size={15}
                          className="absolute left-3.5 text-neutral-400 transition-colors duration-200 group-focus-within:text-neutral-800 pointer-events-none"
                        />
                        <input
                          type="text"
                          required
                          autoFocus
                          value={lUser}
                          onChange={(e) => setLUser(e.target.value)}
                          placeholder="Your username"
                          className="w-full bg-neutral-50/60 hover:bg-white focus:bg-white text-neutral-900 border border-neutral-200/80 rounded-2xl pl-10 pr-4 py-3 text-xs placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-900 transition-all duration-300 shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
                        />
                      </div>
                    </div>

                    {/* Password */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="block text-[11px] font-semibold text-neutral-600 tracking-wide uppercase">
                          Password
                        </label>
                      </div>
                      <div className="relative flex items-center group">
                        <Lock
                          size={15}
                          className="absolute left-3.5 text-neutral-400 transition-colors duration-200 group-focus-within:text-neutral-800 pointer-events-none"
                        />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          value={lPass}
                          onChange={(e) => setLPass(e.target.value)}
                          placeholder="••••••••"
                          className="w-full bg-neutral-50/60 hover:bg-white focus:bg-white text-neutral-900 border border-neutral-200/80 rounded-2xl pl-10 pr-11 py-3 text-xs placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-900 transition-all duration-300 shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-3 text-neutral-400 hover:text-neutral-800 p-1.5 rounded-lg transition-colors"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      </div>
                    </div>

                    {/* Submit Button */}
                    <div className="pt-2">
                      <button
                        type="submit"
                        disabled={loading}
                        className="group relative w-full overflow-hidden rounded-2xl bg-[#171717] hover:bg-neutral-900 text-white py-3.5 px-5 text-xs font-semibold tracking-wide transition-all duration-300 active:scale-[0.99] shadow-[0_8px_20px_-4px_rgba(0,0,0,0.25),inset_0_1px_1px_rgba(255,255,255,0.2)] disabled:opacity-50 cursor-pointer"
                      >
                        {/* Subtle ambient light on button hover */}
                        <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/[0.07] to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />

                        <div className="relative flex items-center justify-center gap-2">
                          {loading ? (
                            <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                          ) : (
                            <>
                              <span>Enter Library</span>
                              <ArrowRight
                                size={14}
                                className="transition-transform duration-300 group-hover:translate-x-1 text-white/80"
                              />
                            </>
                          )}
                        </div>
                      </button>
                    </div>

                    {/* Guest access separator */}
                    <div className="relative flex items-center gap-3 py-1">
                      <div className="flex-1 h-px bg-neutral-200/70" />
                      <span className="text-[10px] font-medium text-neutral-400 tracking-wide uppercase">or</span>
                      <div className="flex-1 h-px bg-neutral-200/70" />
                    </div>

                    {/* Guest button */}
                    <button
                      type="button"
                      onClick={handleGuestLogin}
                      className="group w-full flex items-center justify-center gap-2 rounded-2xl border border-neutral-200/80 bg-neutral-50/60 hover:bg-white text-neutral-600 hover:text-neutral-900 py-3 px-5 text-xs font-medium tracking-wide transition-all duration-300 shadow-[0_1px_2px_rgba(0,0,0,0.02)] hover:shadow-[0_4px_12px_rgba(0,0,0,0.06)]"
                    >
                      <UserX size={14} className="text-neutral-400 group-hover:text-neutral-600 transition-colors" />
                      <span>Continue as guest</span>
                    </button>

                    {/* Private access notice */}
                    <div className="text-center pt-1">
                      <p className="text-[11px] text-neutral-400">
                        Private library &middot; Accounts are managed by the administrator.
                      </p>
                    </div>
                  </motion.form>
            </div>
          </div>
        </div>

        {/* Subtle literary motto at bottom */}
        <div className="mt-5 flex items-center justify-center text-[11px] text-neutral-400">
          <span>LitHub Private Library &middot; Designed for mindful readers</span>
        </div>
      </motion.div>
    </div>
  )
}
