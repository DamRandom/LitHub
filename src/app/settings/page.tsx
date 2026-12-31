'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { motion, AnimatePresence } from 'framer-motion'
import {
  User as UserIcon,
  Camera,
  CheckCircle2,
  AlertCircle,
  LogOut,
  Loader2,
  Eye,
  EyeOff,
  RotateCcw,
  X,
} from 'lucide-react'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import { useAuth } from '@/lib/auth-context'
import { useApp } from '@/lib/context'
import { clearLocalPersonalData } from '@/lib/local-reset'
import {
  clearUserDownloadableCache,
  getLocalStorageSummary,
  type LocalStorageSummary,
} from '@/lib/offline/epub-cache'
import { useModalScrollLock } from '@/lib/use-modal-scroll-lock'
import { Sexo } from '@/types/user'

type SettingsCategoryId = 'account' | 'security'

interface SettingsCategory {
  id: SettingsCategoryId
  label: string
}

const SETTINGS_CATEGORIES: SettingsCategory[] = [
  { id: 'account', label: 'Account' },
  { id: 'security', label: 'Security' },
]

const MAX_AVATAR_INPUT_BYTES = 5 * 1024 * 1024 // 5 MB raw upload limit
const ALLOWED_AVATAR_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp']

function formatMembershipDate(raw?: string): string | null {
  if (!raw) return null
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return null
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const yyyy = d.getFullYear()
  return `${mm}/${dd}/${yyyy}`
}

async function processAvatarImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read the selected image.'))
    reader.onload = () => {
      const img = new window.Image()
      img.onerror = () => reject(new Error('The selected file is not a valid image.'))
      img.onload = () => {
        const size = 256
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          reject(new Error('Image processing is not supported in this browser.'))
          return
        }
        // Center-crop square
        const minSide = Math.min(img.width, img.height)
        const sx = (img.width - minSide) / 2
        const sy = (img.height - minSide) / 2
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size)
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85)
        resolve(dataUrl)
      }
      img.src = reader.result as string
    }
    reader.readAsDataURL(file)
  })
}

export default function SettingsPage() {
  const { currentUser, isAuthenticated, isLoading, editUser, logout } = useAuth()
  const { refresh } = useApp()
  const router = useRouter()
  const avatarInputRef = useRef<HTMLInputElement>(null)

  const [activeCategory, setActiveCategory] = useState<SettingsCategoryId>('account')

  // Account fields
  const [nombre, setNombre] = useState('')
  const [apellido, setApellido] = useState('')
  const [edad, setEdad] = useState('')
  const [sexo, setSexo] = useState<Sexo>('Male')
  const [bio, setBio] = useState('')

  // Avatar state
  const [avatarPreview, setAvatarPreview] = useState<string>('')
  const [avatarSaving, setAvatarSaving] = useState(false)

  // Security / Password fields
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showCurrentPw, setShowCurrentPw] = useState(false)
  const [showNewPw, setShowNewPw] = useState(false)
  const [showConfirmPw, setShowConfirmPw] = useState(false)

  // Feedback
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)
  const [savingAccount, setSavingAccount] = useState(false)
  const [savingPassword, setSavingPassword] = useState(false)

  // Factory Reset modal state
  const [resetModalOpen, setResetModalOpen] = useState(false)
  const [resetPassword, setResetPassword] = useState('')
  const [showResetPw, setShowResetPw] = useState(false)
  const [resetConfirmed, setResetConfirmed] = useState(false)
  const [resetError, setResetError] = useState<string | null>(null)
  const [isResetting, setIsResetting] = useState(false)
  const [isOffline, setIsOffline] = useState(false)
  const [storageSummary, setStorageSummary] = useState<LocalStorageSummary | null>(null)
  const [clearingCache, setClearingCache] = useState(false)

  useEffect(() => {
    if (!currentUser?.usuario) return
    let active = true
    getLocalStorageSummary(currentUser.usuario).then((summary) => {
      if (active) setStorageSummary(summary)
    })
    return () => {
      active = false
    }
  }, [currentUser?.usuario])

  const handleClearDownloadCache = async () => {
    if (!currentUser?.usuario || clearingCache) return
    setClearingCache(true)
    await clearUserDownloadableCache(currentUser.usuario)
    const updated = await getLocalStorageSummary(currentUser.usuario)
    setStorageSummary(updated)
    setClearingCache(false)
    showToast('Downloaded book cache cleared. Your reading data is untouched.', 'success')
  }

  useEffect(() => {
    if (typeof window === 'undefined') return
    const syncOnline = () => setIsOffline(!navigator.onLine)
    syncOnline()
    window.addEventListener('online', syncOnline)
    window.addEventListener('offline', syncOnline)
    return () => {
      window.removeEventListener('online', syncOnline)
      window.removeEventListener('offline', syncOnline)
    }
  }, [])

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace('/')
    }
  }, [isAuthenticated, isLoading, router])

  useEffect(() => {
    if (currentUser) {
      setNombre(currentUser.nombre)
      setApellido(currentUser.apellido)
      setEdad(currentUser.edad.toString())
      setSexo(currentUser.sexo)
      if (currentUser.mustChangePassword) {
        setActiveCategory('security')
      }
      setBio(currentUser.bio || '')
      setAvatarPreview(currentUser.avatar || '')
    }
  }, [currentUser])

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type })
    setTimeout(() => setToast(null), 3500)
  }

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    if (!ALLOWED_AVATAR_TYPES.includes(file.type.toLowerCase())) {
      showToast('Please select a JPEG, PNG, or WebP image.', 'error')
      return
    }
    if (file.size <= 0 || file.size > MAX_AVATAR_INPUT_BYTES) {
      showToast('Image must be smaller than 5 MB.', 'error')
      return
    }

    const previousAvatar = avatarPreview
    setAvatarSaving(true)
    try {
      const processedDataUrl = await processAvatarImage(file)
      setAvatarPreview(processedDataUrl)
      const res = await editUser({ avatar: processedDataUrl })
      if (res.success) {
        showToast('Profile picture updated.', 'success')
      } else {
        setAvatarPreview(previousAvatar)
        showToast(res.message || 'Failed to save profile picture.', 'error')
      }
    } catch (err) {
      setAvatarPreview(previousAvatar)
      showToast(err instanceof Error ? err.message : 'Could not process image.', 'error')
    } finally {
      setAvatarSaving(false)
    }
  }

  const handleRemoveAvatar = async () => {
    if (avatarSaving || !avatarPreview) return
    const previousAvatar = avatarPreview
    setAvatarPreview('')
    setAvatarSaving(true)
    const res = await editUser({ avatar: '' })
    setAvatarSaving(false)
    if (res.success) {
      showToast('Profile picture removed.', 'success')
    } else {
      setAvatarPreview(previousAvatar)
      showToast(res.message || 'Could not remove profile picture.', 'error')
    }
  }

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!currentUser || savingAccount) return

    if (!nombre.trim() || !apellido.trim()) {
      showToast('First name and last name are required.', 'error')
      return
    }

    const edadNum = parseInt(edad, 10)
    if (isNaN(edadNum) || edadNum <= 0 || edadNum > 120) {
      showToast('Please enter a valid age between 1 and 120.', 'error')
      return
    }

    setSavingAccount(true)
    const res = await editUser({
      nombre: nombre.trim(),
      apellido: apellido.trim(),
      edad: edadNum,
      sexo,
      bio: bio.trim(),
    })
    setSavingAccount(false)

    if (res.success) {
      showToast('Account settings saved.', 'success')
    } else {
      showToast(res.message || 'Failed to update account.', 'error')
    }
  }

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!currentUser || savingPassword) return

    // Leave all three empty to preserve existing password
    if (!currentPassword && !newPassword && !confirmPassword) {
      showToast('No password changes to save.', 'success')
      return
    }

    if (!currentPassword) {
      showToast('Please enter your current password.', 'error')
      return
    }
    if (newPassword.length < 12) {
      showToast('New password must be at least 12 characters.', 'error')
      return
    }
    if (newPassword !== confirmPassword) {
      showToast('New password and confirmation do not match.', 'error')
      return
    }

    setSavingPassword(true)
    const res = await editUser({
      currentPassword,
      password: newPassword,
    })
    setSavingPassword(false)

    if (res.success) {
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      showToast('Password updated successfully.', 'success')
    } else {
      showToast(res.message || 'Failed to update password.', 'error')
    }
  }

  const handleLogout = async () => {
    await logout()
    router.push('/')
  }

  const closeResetModal = () => {
    if (isResetting) return
    setResetModalOpen(false)
    setResetPassword('')
    setShowResetPw(false)
    setResetConfirmed(false)
    setResetError(null)
  }

  useModalScrollLock(resetModalOpen, closeResetModal)

  const handleFactoryReset = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isResetting || !resetConfirmed || !resetPassword) return

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setResetError('An internet connection is required to reset application data.')
      return
    }

    setIsResetting(true)
    setResetError(null)

    try {
      const res = await fetch('/api/account/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: resetPassword,
          confirmReset: true,
        }),
      })
      const data = await res.json().catch(() => ({}))

      if (!res.ok || !data.success) {
        setResetError(data.message || 'Could not reset application data.')
        setIsResetting(false)
        return
      }

      // Clear local personal storage/IndexedDB while preserving Service Worker & global PWA caches
      await clearLocalPersonalData()
      setResetPassword('')
      setResetConfirmed(false)
      setResetModalOpen(false)
      showToast('Application data has been reset to factory settings.', 'success')

      // Refresh state and perform a clean navigation so zero stale in-memory data remains
      await refresh().catch(() => {})
      setTimeout(() => {
        window.location.replace('/dashboard')
      }, 450)
    } catch {
      setResetError('Network error. Please check your connection and try again.')
      setIsResetting(false)
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 border-2 border-[#38312B] md:border-neutral-800 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-[#81766D] font-medium">Loading settings...</p>
      </div>
    )
  }

  if (!isAuthenticated || !currentUser) {
    return (
      <div className="min-h-screen w-full flex flex-col justify-between">
        <Navbar />
        <main className="flex-1 flex items-center justify-center pt-24 pb-24 px-4 sm:px-6">
          <div className="bg-[#FFFFFF] border border-[#EAE4DE] lithub-surface rounded-2xl p-7 max-w-md w-full text-center">
            <div className="w-12 h-12 rounded-full bg-[#F3EDE7] text-[#81766D] flex items-center justify-center mx-auto mb-3">
              <UserIcon size={22} className="stroke-[1.6]" />
            </div>
            <h2 className="font-serif text-xl font-semibold text-[#38312B] mb-1">
              You are not signed in
            </h2>
            <p className="text-xs text-[#81766D] mb-5">
              Sign in to manage your account settings.
            </p>
            <div className="flex flex-col gap-2.5">
              <Link
                href="/"
                className="w-full min-h-[44px] flex items-center justify-center bg-[#38312B] text-[#FBF9F7] rounded-xl font-medium text-sm"
              >
                Sign In
              </Link>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    )
  }

  const membershipDate = formatMembershipDate(currentUser.createdAt || currentUser.fechaRegistro)

  return (
    <div className="min-h-screen w-full flex flex-col justify-between">
      <Navbar />

      {/* Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            role="status"
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className={`fixed top-4 md:top-20 left-4 right-4 md:left-auto md:right-6 z-[80] md:max-w-sm px-4 py-3 rounded-xl shadow-lg border flex items-center gap-2.5 text-xs font-medium ${
              toast.type === 'success'
                ? 'bg-[#38312B] text-[#FBF9F7] border-[#4A4139]'
                : 'bg-[#8A2C2C] text-white border-[#A33A3A]'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 size={15} className="text-[#DDE9DF] shrink-0" />
            ) : (
              <AlertCircle size={15} className="text-red-200 shrink-0" />
            )}
            <span>{toast.message}</span>
          </motion.div>
        )}
      </AnimatePresence>

      <main className="flex-1 w-full pt-5 md:pt-24 pb-24 md:pb-12 px-4 sm:px-6">
        <div className="max-w-2xl mx-auto space-y-6 md:lithub-card md:rounded-3xl md:p-8">
          {/* Page Title */}
          <header className="space-y-3">
            <h1 className="font-serif text-[26px] sm:text-3xl font-semibold text-[#38312B] md:text-neutral-900 tracking-tight leading-tight">
              Settings
            </h1>
            {currentUser.mustChangePassword && (
              <div
                role="alert"
                className="rounded-xl border border-[#D8CFC6] bg-[#FAF8F5] px-4 py-3 text-xs text-[#38312B] leading-relaxed"
              >
                <p className="font-semibold">Password update required</p>
                <p className="text-[#81766D] mt-0.5">
                  Please set a new password (at least 12 characters) in Security before accessing your library.
                </p>
              </div>
            )}
          </header>

          {/* Account Summary */}
          <section className="space-y-4 pb-6 border-b border-[#EAE4DE] md:border-neutral-200/80">
            <div className="flex items-center gap-4">
              {/* Circular Profile Avatar */}
              <div className="relative flex-shrink-0">
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  disabled={avatarSaving}
                  aria-label={avatarPreview ? 'Replace profile picture' : 'Add profile picture'}
                  className="relative w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-full overflow-hidden bg-[#F3EDE7] border border-[#E2D9D0] flex items-center justify-center text-[#81766D] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38312B] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FBF9F7] transition group"
                >
                  {avatarPreview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={avatarPreview}
                      alt={`${currentUser.nombre} ${currentUser.apellido}`}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <UserIcon size={28} strokeWidth={1.5} className="text-[#81766D]" />
                  )}

                  {avatarSaving && (
                    <div className="absolute inset-0 bg-[#38312B]/45 flex items-center justify-center">
                      <Loader2 size={20} className="animate-spin text-[#FBF9F7]" />
                    </div>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  disabled={avatarSaving}
                  aria-label="Change profile picture"
                  className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-[#38312B] text-[#FBF9F7] border-2 border-[#FBF9F7] md:border-white flex items-center justify-center cursor-pointer"
                >
                  <Camera size={11} />
                </button>

                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handleAvatarChange}
                />
              </div>

              {/* Full Name + Membership Date */}
              <div className="min-w-0 flex-1">
                <h2 className="font-serif text-[21px] sm:text-2xl font-semibold text-[#38312B] md:text-neutral-900 leading-snug truncate">
                  {currentUser.nombre} {currentUser.apellido}
                </h2>
                {membershipDate && (
                  <p className="text-[13px] text-[#81766D] md:text-neutral-500 mt-0.5 whitespace-nowrap">
                    Member since {membershipDate}
                  </p>
                )}
                <div className="flex items-center gap-3 mt-1.5">
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    disabled={avatarSaving}
                    className="text-xs font-medium text-[#38312B] underline underline-offset-2 decoration-[#C9BFB4] hover:decoration-[#38312B] cursor-pointer"
                  >
                    {avatarPreview ? 'Replace photo' : 'Add photo'}
                  </button>
                  {avatarPreview && (
                    <button
                      type="button"
                      onClick={handleRemoveAvatar}
                      disabled={avatarSaving}
                      className="text-xs text-[#81766D] hover:text-red-700 cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Centered Full-Width Secondary Sign Out Button */}
            <button
              type="button"
              onClick={handleLogout}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-transparent hover:bg-[#F3EFE8] active:bg-[#EAE4DE]/70 border border-[#EAE4DE] md:border-neutral-200 text-[#38312B] md:text-neutral-800 text-[13.5px] font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <LogOut size={15} className="text-[#81766D]" />
              <span>Sign Out</span>
            </button>
          </section>

          {/* Extensible Settings Category Navigation */}
          <nav
            aria-label="Settings categories"
            className="border-b border-[#EAE4DE] md:border-neutral-200/80 flex items-center gap-6 overflow-x-auto no-scrollbar"
          >
            {SETTINGS_CATEGORIES.map((category) => {
              const isActive = activeCategory === category.id
              return (
                <button
                  key={category.id}
                  type="button"
                  onClick={() => setActiveCategory(category.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative min-h-[44px] py-2.5 text-[14.5px] whitespace-nowrap transition-colors cursor-pointer ${
                    isActive
                      ? 'font-semibold text-[#38312B] md:text-neutral-900'
                      : 'font-normal text-[#81766D] hover:text-[#38312B]'
                  }`}
                >
                  <span>{category.label}</span>
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 inset-x-0 h-[2px] rounded-full bg-[#38312B] md:bg-neutral-900"
                    />
                  )}
                </button>
              )
            })}
          </nav>

          {/* Active Category Content */}
          {activeCategory === 'account' && (
            <section aria-labelledby="personal-info-heading" className="space-y-5">
              <div>
                <h2
                  id="personal-info-heading"
                  className="font-serif text-[20px] font-semibold text-[#38312B] md:text-neutral-900 leading-snug"
                >
                  Personal Information
                </h2>
                <p className="text-[13px] text-[#81766D] mt-0.5">
                  Manage your profile details and reading interests.
                </p>
              </div>

              <form onSubmit={handleSaveAccount} className="space-y-4">
                <div>
                  <label
                    htmlFor="settings-username"
                    className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1.5"
                  >
                    Username
                  </label>
                  <input
                    id="settings-username"
                    type="text"
                    disabled
                    value={currentUser.usuario}
                    className="w-full min-h-[44px] px-3.5 py-2.5 bg-[#F3EFE8]/70 md:bg-neutral-50 border border-[#EAE4DE] md:border-neutral-200 rounded-xl text-sm font-mono text-[#81766D] cursor-not-allowed"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="settings-first-name"
                      className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1.5"
                    >
                      First Name
                    </label>
                    <input
                      id="settings-first-name"
                      type="text"
                      required
                      value={nombre}
                      onChange={(e) => setNombre(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 rounded-xl text-sm text-[#38312B] md:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#38312B]/20 focus:border-[#81766D] transition"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="settings-last-name"
                      className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1.5"
                    >
                      Last Name
                    </label>
                    <input
                      id="settings-last-name"
                      type="text"
                      required
                      value={apellido}
                      onChange={(e) => setApellido(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 rounded-xl text-sm text-[#38312B] md:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#38312B]/20 focus:border-[#81766D] transition"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="settings-age"
                      className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1.5"
                    >
                      Age
                    </label>
                    <input
                      id="settings-age"
                      type="number"
                      required
                      min={1}
                      max={120}
                      value={edad}
                      onChange={(e) => setEdad(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 rounded-xl text-sm text-[#38312B] md:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#38312B]/20 focus:border-[#81766D] transition"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="settings-gender"
                      className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1.5"
                    >
                      Gender
                    </label>
                    <select
                      id="settings-gender"
                      value={sexo}
                      onChange={(e) => setSexo(e.target.value as Sexo)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 rounded-xl text-sm text-[#38312B] md:text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#38312B]/20 focus:border-[#81766D] transition"
                    >
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                      <option value="Prefer not to say">Prefer not to say</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="settings-bio"
                    className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1.5"
                  >
                    Reading Interests
                  </label>
                  <textarea
                    id="settings-bio"
                    rows={3}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Favorite genres, authors, or reading goals..."
                    className="w-full px-3.5 py-2.5 bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 rounded-xl text-sm text-[#38312B] md:text-neutral-900 placeholder-[#A49A91] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#38312B]/20 focus:border-[#81766D] transition resize-y"
                  />
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={savingAccount}
                    className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 bg-[#38312B] hover:bg-[#2B2520] active:bg-[#231E1A] disabled:opacity-50 text-[#FBF9F7] text-sm font-medium rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    {savingAccount && <Loader2 size={15} className="animate-spin" />}
                    <span>{savingAccount ? 'Saving...' : 'Save Changes'}</span>
                  </button>
                </div>
              </form>
            </section>
          )}

          {activeCategory === 'security' && (
            <section aria-labelledby="change-password-heading" className="space-y-5">
              <div>
                <h2
                  id="change-password-heading"
                  className="font-serif text-[20px] font-semibold text-[#38312B] md:text-neutral-900 leading-snug"
                >
                  Change Password
                </h2>
              </div>

              <form onSubmit={handleSavePassword} className="space-y-4">
                <div>
                  <label
                    htmlFor="settings-current-password"
                    className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1.5"
                  >
                    Current Password
                  </label>
                  <div className="relative">
                    <input
                      id="settings-current-password"
                      type={showCurrentPw ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Enter current password"
                      className="w-full min-h-[44px] pl-3.5 pr-11 py-2.5 bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 rounded-xl text-sm text-[#38312B] md:text-neutral-900 placeholder-[#A49A91] focus:outline-none focus:ring-2 focus:ring-[#38312B]/20 focus:border-[#81766D] transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPw((v) => !v)}
                      aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[38px] min-h-[38px] flex items-center justify-center text-[#81766D] hover:text-[#38312B] cursor-pointer"
                    >
                      {showCurrentPw ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="settings-new-password"
                    className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1.5"
                  >
                    New Password
                  </label>
                  <div className="relative">
                    <input
                      id="settings-new-password"
                      type={showNewPw ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Enter new password"
                      className="w-full min-h-[44px] pl-3.5 pr-11 py-2.5 bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 rounded-xl text-sm text-[#38312B] md:text-neutral-900 placeholder-[#A49A91] focus:outline-none focus:ring-2 focus:ring-[#38312B]/20 focus:border-[#81766D] transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPw((v) => !v)}
                      aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[38px] min-h-[38px] flex items-center justify-center text-[#81766D] hover:text-[#38312B] cursor-pointer"
                    >
                      {showNewPw ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="settings-confirm-password"
                    className="block text-xs font-medium text-[#38312B] md:text-neutral-700 mb-1.5"
                  >
                    Confirm New Password
                  </label>
                  <div className="relative">
                    <input
                      id="settings-confirm-password"
                      type={showConfirmPw ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Confirm new password"
                      className="w-full min-h-[44px] pl-3.5 pr-11 py-2.5 bg-[#FFFFFF] border border-[#EAE4DE] md:border-neutral-200 rounded-xl text-sm text-[#38312B] md:text-neutral-900 placeholder-[#A49A91] focus:outline-none focus:ring-2 focus:ring-[#38312B]/20 focus:border-[#81766D] transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPw((v) => !v)}
                      aria-label={showConfirmPw ? 'Hide confirm password' : 'Show confirm password'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[38px] min-h-[38px] flex items-center justify-center text-[#81766D] hover:text-[#38312B] cursor-pointer"
                    >
                      {showConfirmPw ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={savingPassword}
                    className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 bg-[#38312B] hover:bg-[#2B2520] active:bg-[#231E1A] disabled:opacity-50 text-[#FBF9F7] text-sm font-medium rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    {savingPassword && <Loader2 size={15} className="animate-spin" />}
                    <span>{savingPassword ? 'Updating...' : 'Update Password'}</span>
                  </button>
                </div>
              </form>
            </section>
          )}

          {/* Data management — Factory Reset */}
          {!currentUser.mustChangePassword && (
            <section
              aria-labelledby="data-management-heading"
              className="pt-6 border-t border-[#EAE4DE] md:border-neutral-200/80 space-y-3"
            >
              <h2
                id="data-management-heading"
                className="text-xs font-semibold uppercase tracking-wider text-[#81766D] md:text-neutral-500"
              >
                Data management
              </h2>

              {storageSummary && (
                <div className="rounded-2xl border border-[#EAE4DE] bg-[#FFFFFF] lithub-surface-sm p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <h3 className="font-serif text-[17px] font-semibold text-[#38312B] leading-snug">
                      Offline storage
                    </h3>
                    <p className="text-xs text-[#81766D] leading-relaxed tabular-nums">
                      {storageSummary.usageBytes !== null
                        ? `${(storageSummary.usageBytes / (1024 * 1024)).toFixed(1)} MB used`
                        : 'Local cache active'}
                      {' · '}
                      {storageSummary.defaultEpubsCached}/2 starter books cached
                      {' · '}
                      {storageSummary.personalEpubsCached}/{storageSummary.personalSlotsMax} personal EPUB slots
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleClearDownloadCache}
                    disabled={clearingCache || storageSummary.personalEpubsCached === 0}
                    className="shrink-0 min-h-[40px] px-4 py-2 rounded-xl border border-[#EAE4DE] bg-[#FAF8F5] hover:bg-[#F3EFE8] disabled:opacity-45 disabled:cursor-not-allowed text-[#38312B] text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    {clearingCache && <Loader2 size={13} className="animate-spin" />}
                    <span>Clear book cache</span>
                  </button>
                </div>
              )}

              <div className="rounded-2xl border border-[#E6D5D5] bg-[#FDF9F9] lithub-surface-sm p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <h3 className="font-serif text-[17px] font-semibold text-[#38312B] leading-snug">
                    Reset application data
                  </h3>
                  <p className="text-xs text-[#81766D] leading-relaxed">
                    Restore your account to its initial state. All personal reading data and activity will be permanently deleted.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setResetError(null)
                    setResetPassword('')
                    setResetConfirmed(false)
                    setResetModalOpen(true)
                  }}
                  className="shrink-0 min-h-[40px] px-4 py-2 rounded-xl border border-[#D8B4B4] bg-[#FFFFFF] hover:bg-[#FAF0F0] text-[#8A2C2C] text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <RotateCcw size={14} className="stroke-[1.8]" aria-hidden="true" />
                  <span>Reset to factory settings</span>
                </button>
              </div>
            </section>
          )}
        </div>
      </main>

      {/* Factory Reset Confirmation Modal */}
      <AnimatePresence>
        {resetModalOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="factory-reset-title"
            className="fixed inset-0 z-[120] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={closeResetModal}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              onClick={(e) => e.stopPropagation()}
              className="bg-[#FAF8F5] border border-[#EAE4DE] rounded-2xl lithub-surface-lg max-w-md w-full p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-start justify-between gap-3">
                <h2
                  id="factory-reset-title"
                  className="font-serif text-[21px] font-semibold text-[#38312B] leading-snug"
                >
                  Reset application data?
                </h2>
                <button
                  type="button"
                  onClick={closeResetModal}
                  disabled={isResetting}
                  aria-label="Close modal"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-[#81766D] hover:text-[#38312B] hover:bg-[#F3EFE8] transition cursor-pointer disabled:opacity-40"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="space-y-2.5 text-xs text-[#6B6159] leading-relaxed">
                <p>
                  This action cannot be undone. The following personal data will be permanently deleted:
                </p>
                <ul className="list-disc pl-4 space-y-1 text-[#38312B]">
                  <li>Personally added books, reading progress, and saved positions (CFI)</li>
                  <li>Notes, quotes, highlights, and personal series</li>
                  <li>Reading history, reading sessions, streaks, and goals</li>
                  <li>Daily, monthly, and annual statistics</li>
                  <li>Personal reader preferences and local cached reading data</li>
                </ul>
                <p className="text-[#81766D]">
                  Your account, login credentials, and the two default starter books will be preserved.
                </p>
              </div>

              {isOffline && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#D8B4B4] bg-[#FDF5F5] px-3.5 py-2.5 text-xs text-[#8A2C2C]"
                >
                  You are currently offline. Connect to the internet to reset your application data.
                </div>
              )}

              {resetError && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#D8B4B4] bg-[#FDF5F5] px-3.5 py-2.5 text-xs text-[#8A2C2C]"
                >
                  {resetError}
                </div>
              )}

              <form onSubmit={handleFactoryReset} className="space-y-4 pt-1">
                <div>
                  <label
                    htmlFor="reset-current-password"
                    className="block text-xs font-medium text-[#38312B] mb-1.5"
                  >
                    Current password
                  </label>
                  <div className="relative">
                    <input
                      id="reset-current-password"
                      type={showResetPw ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      disabled={isResetting || isOffline}
                      value={resetPassword}
                      onChange={(e) => setResetPassword(e.target.value)}
                      placeholder="Enter your current password"
                      className="w-full min-h-[42px] pl-3.5 pr-11 py-2 bg-[#FFFFFF] border border-[#EAE4DE] rounded-xl text-sm text-[#38312B] placeholder-[#A49A91] focus:outline-none focus:ring-2 focus:ring-[#38312B]/20 focus:border-[#81766D] disabled:opacity-50"
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetPw((v) => !v)}
                      aria-label={showResetPw ? 'Hide password' : 'Show password'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-[#81766D] hover:text-[#38312B] cursor-pointer"
                    >
                      {showResetPw ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={resetConfirmed}
                    disabled={isResetting || isOffline}
                    onChange={(e) => setResetConfirmed(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-[#CFC6BD] accent-[#8A2C2C] cursor-pointer"
                  />
                  <span className="text-xs text-[#38312B] leading-snug">
                    I understand that all my personal reading data will be permanently deleted and cannot be recovered.
                  </span>
                </label>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={closeResetModal}
                    disabled={isResetting}
                    className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-medium text-[#81766D] hover:text-[#38312B] hover:bg-[#F3EFE8] transition cursor-pointer disabled:opacity-40"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isResetting || isOffline || !resetConfirmed || !resetPassword}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-[#8A2C2C] hover:bg-[#732323] disabled:opacity-40 text-white text-xs font-medium inline-flex items-center justify-center gap-2 transition cursor-pointer"
                  >
                    {isResetting && <Loader2 size={14} className="animate-spin" />}
                    <span>{isResetting ? 'Resetting...' : 'Reset to factory settings'}</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <Footer />
    </div>
  )
}
