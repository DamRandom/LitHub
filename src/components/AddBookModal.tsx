'use client'

import { useState, useRef, useEffect, DragEvent } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X, Upload, BookOpen, FileText, Play, Sparkles, CheckCircle2, Loader2 } from 'lucide-react'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth-context'
import { Book } from '@/lib/store'
import { formatLocalDateKey } from '@/lib/reading-streak'
import { EDITABLE_BOOK_STATUS_OPTIONS } from '@/lib/reading-list'
import { isFutureCalendarDate, isValidCalendarDateKey } from '@/lib/validation'
import { uploadBookCoverFile, validateSelectedCoverFile } from '@/lib/cover-upload'
import { useModalScrollLock } from '@/lib/use-modal-scroll-lock'

interface Props {
  open: boolean
  onClose: () => void
}

type Step = 'source' | 'details'

export default function AddBookModal({ open, onClose }: Props) {
  const { addBook, data, openReader } = useApp()
  const { isGuest } = useAuth()
  const fileRef = useRef<HTMLInputElement>(null)

  const todayLocal = formatLocalDateKey(new Date())

  const [step, setStep] = useState<Step>('source')
  const [form, setForm] = useState({
    title: '',
    author: '',
    pages: '',
    format: 'physical' as Book['format'],
    description: '',
    status: 'unread' as Book['status'],
    dateStarted: '',
    dateFinished: todayLocal,
    tags: '',
    sagaId: '',
    isbn: '',
    publisher: '',
    language: 'es',
    coverImage: null as string | null,
    filePath: null as string | null,
    fileName: '',
  })

  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [selectedCoverFile, setSelectedCoverFile] = useState<File | null>(null)
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null)
  const [isUploadingCover, setIsUploadingCover] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isExtracting, setIsExtracting] = useState(false)
  const [extractionMsg, setExtractionMsg] = useState('')
  const [extractedSuccess, setExtractedSuccess] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    return () => {
      if (coverPreviewUrl && coverPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(coverPreviewUrl)
      }
    }
  }, [coverPreviewUrl])

  function revokeCoverPreview() {
    if (coverPreviewUrl && coverPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(coverPreviewUrl)
    }
    setCoverPreviewUrl(null)
    setSelectedCoverFile(null)
  }

  function reset() {
    revokeCoverPreview()
    setStep('source')
    setSelectedFile(null)
    setIsUploadingCover(false)
    setIsSubmitting(false)
    setIsExtracting(false)
    setExtractionMsg('')
    setExtractedSuccess(false)
    setIsDragging(false)
    setErrorMsg(null)
    setForm({
      title: '',
      author: '',
      pages: '',
      format: 'physical',
      description: '',
      status: 'unread',
      dateStarted: '',
      dateFinished: formatLocalDateKey(new Date()),
      tags: '',
      sagaId: '',
      isbn: '',
      publisher: '',
      language: 'es',
      coverImage: null,
      filePath: null,
      fileName: '',
    })
  }

  function handleClose() {
    if (isSubmitting || isUploadingCover) return
    reset()
    onClose()
  }

  useModalScrollLock(open, handleClose)

  function fallbackFromFilename(filename: string) {
    let clean = filename.replace(/\.(pdf|epub)$/i, '')
    clean = clean.replace(/^\d+[-_]/, '')
    clean = clean.replace(/(_z_library|_1lib|_z_lib|zlibrary).*$/i, '')
    clean = clean.replace(/_/g, ' ').trim()

    let title = clean
    let author = ''
    if (clean.includes(' - ')) {
      const parts = clean.split(' - ')
      author = parts[0].trim()
      title = parts.slice(1).join(' - ').trim()
    } else if (/ by /i.test(clean)) {
      const parts = clean.split(/ by /i)
      title = parts[0].trim()
      author = parts[1].trim()
    }
    return { title, author }
  }

  async function processBookFile(file: File) {
    setErrorMsg(null)
    const ext = file.name.split('.').pop()?.toLowerCase()
    if (ext !== 'epub' && ext !== 'pdf') {
      setErrorMsg('Only .epub and .pdf files are supported')
      return
    }

    setSelectedFile(file)
    setIsExtracting(true)

    // Guest mode: keep files strictly local in the browser without calling authenticated upload APIs
    if (isGuest) {
      const fallback = fallbackFromFilename(file.name)
      const localObjectUrl = typeof URL !== 'undefined' ? URL.createObjectURL(file) : null
      setForm((f) => ({
        ...f,
        format: ext as 'pdf' | 'epub',
        fileName: file.name,
        filePath: localObjectUrl,
        title: fallback.title || f.title,
        author: fallback.author || f.author,
      }))
      setExtractedSuccess(false)
      setIsExtracting(false)
      setStep('details')
      return
    }

    setExtractionMsg(
      ext === 'epub'
        ? 'Analyzing EPUB: extracting title, author, synopsis, and cover...'
        : 'Analyzing PDF: extracting metadata and page count...'
    )

    try {
      let res: Response

      // Attempt presigned direct upload to R2 first so EPUB/PDF > 4.5 MB bypass Vercel's body limit
      const presignRes = await fetch('/api/upload/presign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'books',
          filename: file.name,
          sizeBytes: file.size,
        }),
      })
      const presignData = await presignRes.json().catch(() => ({}))

      if (presignRes.ok && presignData.success && presignData.mode === 'presigned' && presignData.uploadUrl) {
        const putRes = await fetch(presignData.uploadUrl, {
          method: 'PUT',
          headers: presignData.requiredHeaders || { 'Content-Type': presignData.contentType },
          body: file,
        })
        if (!putRes.ok) {
          throw new Error('Direct R2 upload failed')
        }
        const confirmRes = await fetch('/api/upload/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: presignData.key }),
        })
        if (!confirmRes.ok) {
          throw new Error('Upload confirmation failed')
        }
        res = await fetch('/api/upload/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: presignData.key, originalFilename: file.name }),
        })
      } else {
        const formData = new FormData()
        formData.append('file', file)

        res = await fetch('/api/upload/extract', {
          method: 'POST',
          body: formData,
        })
      }

      if (res.ok) {
        const data = await res.json()
        if (data.success && data.meta) {
          const meta = data.meta
          const fallback = fallbackFromFilename(file.name)

          setForm((f) => ({
            ...f,
            format: (data.format || ext) as 'pdf' | 'epub',
            fileName: file.name,
            filePath: data.fileUrl || null,
            title: meta.title || fallback.title || f.title,
            author: meta.author || fallback.author || f.author,
            description: meta.description || f.description,
            pages: meta.pages ? String(meta.pages) : f.pages,
            isbn: meta.isbn || f.isbn,
            language: meta.language || f.language,
            publisher: meta.publisher || f.publisher,
            coverImage: meta.coverImage || f.coverImage,
          }))

          setExtractedSuccess(true)
          setStep('details')
          return
        }
      }
      throw new Error('Fallback to local parse')
    } catch {
      // Graceful fallback to filename heuristic
      const fallback = fallbackFromFilename(file.name)
      setForm((f) => ({
        ...f,
        format: ext as 'pdf' | 'epub',
        fileName: file.name,
        title: fallback.title || f.title,
        author: fallback.author || f.author,
      }))
      setExtractedSuccess(false)
      setStep('details')
    } finally {
      setIsExtracting(false)
    }
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (file) {
      processBookFile(file)
    }
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(true)
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (file) {
      processBookFile(file)
    }
  }

  function handleCoverSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    const check = validateSelectedCoverFile(file)
    if (!check.valid) {
      setErrorMsg(check.error)
      return
    }

    setErrorMsg(null)
    if (coverPreviewUrl && coverPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(coverPreviewUrl)
    }
    setSelectedCoverFile(file)
    setCoverPreviewUrl(URL.createObjectURL(file))
  }

  async function handleSubmit(shouldOpenNow: boolean = false) {
    if (!form.title.trim() || !form.author.trim() || isSubmitting || isUploadingCover) return

    setErrorMsg(null)
    setIsSubmitting(true)
    let uploadedUrl = form.filePath || null
    let resolvedCoverImage: string | null =
      form.coverImage && !form.coverImage.startsWith('blob:') ? form.coverImage : null

    // Upload selected local cover image via multipart/form-data (never send raw blob: or oversized base64)
    if (selectedCoverFile) {
      setIsUploadingCover(true)
      const coverResult = await uploadBookCoverFile(selectedCoverFile, isGuest)
      setIsUploadingCover(false)
      if (!coverResult.ok || !coverResult.coverImage) {
        setErrorMsg(coverResult.error || 'Could not upload the cover image.')
        setIsSubmitting(false)
        return
      }
      resolvedCoverImage = coverResult.coverImage
    }

    // If file was not uploaded during extraction (e.g. offline/fallback), upload it now for authenticated users only.
    // Supports direct presigned PUT to Cloudflare R2 (bypassing Vercel ~4.5 MB body limit) with automatic fallback to /api/upload.
    if (!uploadedUrl && selectedFile && !isGuest) {
      try {
        const presignRes = await fetch('/api/upload/presign', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            category: 'books',
            filename: selectedFile.name,
            sizeBytes: selectedFile.size,
          }),
        })
        const presignData = await presignRes.json().catch(() => ({}))

        if (presignRes.ok && presignData.success && presignData.mode === 'presigned' && presignData.uploadUrl) {
          const putRes = await fetch(presignData.uploadUrl, {
            method: 'PUT',
            headers: presignData.requiredHeaders || { 'Content-Type': presignData.contentType },
            body: selectedFile,
          })
          if (!putRes.ok) {
            setErrorMsg('Could not upload the book file to cloud storage.')
            setIsSubmitting(false)
            return
          }
          const confirmRes = await fetch('/api/upload/confirm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ key: presignData.key }),
          })
          const confirmData = await confirmRes.json().catch(() => ({}))
          if (!confirmRes.ok || !confirmData.success || !confirmData.fileUrl) {
            setErrorMsg(confirmData.message || 'Could not confirm the uploaded book file.')
            setIsSubmitting(false)
            return
          }
          uploadedUrl = confirmData.fileUrl
        } else {
          const formData = new FormData()
          formData.append('file', selectedFile)
          const uploadRes = await fetch('/api/upload', {
            method: 'POST',
            body: formData,
          })
          const uploadData = await uploadRes.json().catch(() => ({}))
          if (uploadRes.ok && uploadData.success && uploadData.fileUrl) {
            uploadedUrl = uploadData.fileUrl
          } else if (!uploadRes.ok) {
            setErrorMsg(uploadData.message || 'Could not upload the book file.')
            setIsSubmitting(false)
            return
          }
        }
      } catch (err) {
        console.error('Error uploading book file:', err)
        setErrorMsg('Connection error while uploading the file.')
        setIsSubmitting(false)
        return
      }
    } else if (!uploadedUrl && selectedFile && isGuest) {
      uploadedUrl = typeof URL !== 'undefined' ? URL.createObjectURL(selectedFile) : null
    }

    const isFinished = form.status === 'finished'
    const finalStatus: Book['status'] = isFinished ? 'finished' : shouldOpenNow ? 'reading' : form.status
    const currentToday = formatLocalDateKey(new Date())

    let resolvedStartedDate: string | null = null
    if (form.dateStarted.trim()) {
      const candidateStart = form.dateStarted.trim()
      if (!isValidCalendarDateKey(candidateStart)) {
        setErrorMsg('Please select a valid started date.')
        setIsSubmitting(false)
        return
      }
      if (isFutureCalendarDate(candidateStart)) {
        setErrorMsg('Started date cannot be in the future.')
        setIsSubmitting(false)
        return
      }
      resolvedStartedDate = candidateStart
    } else if (finalStatus === 'reading') {
      resolvedStartedDate = currentToday
    }

    let resolvedFinishedDate: string | null = null
    if (isFinished) {
      const candidate = form.dateFinished.trim() || currentToday
      if (!isValidCalendarDateKey(candidate)) {
        setErrorMsg('Please select a valid finished date.')
        setIsSubmitting(false)
        return
      }
      if (isFutureCalendarDate(candidate)) {
        setErrorMsg('Finished date cannot be in the future.')
        setIsSubmitting(false)
        return
      }
      if (resolvedStartedDate && candidate < resolvedStartedDate) {
        setErrorMsg('Finished date cannot be earlier than started date.')
        setIsSubmitting(false)
        return
      }
      resolvedFinishedDate = candidate
    }

    const now = new Date().toISOString()

    const newBook = await addBook({
      title: form.title.trim(),
      author: form.author.trim(),
      pages: parseInt(form.pages) || 0,
      format: form.format,
      description: form.description.trim(),
      status: finalStatus,
      progress: isFinished ? 100 : 0,
      tags: form.tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      sagaId: form.sagaId || null,
      isbn: form.isbn.trim(),
      publisher: form.publisher.trim(),
      language: form.language,
      coverImage: resolvedCoverImage,
      filePath: uploadedUrl,
      fileUrl: uploadedUrl,
      dateStarted: resolvedStartedDate,
      dateFinished: resolvedFinishedDate,
      rating: isFinished ? 5 : null,
      favorite: false,
      lastOpenedAt: shouldOpenNow ? now : null,
    })

    setIsSubmitting(false)
    if (!newBook) {
      setErrorMsg('Could not save the book. Please check the details and try again.')
      return
    }
    handleClose()

    if (shouldOpenNow) {
      openReader(newBook)
    }
  }

  if (!open) return null

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 bg-[#231E1A]/45 backdrop-blur-xs flex items-center justify-center z-[100] px-4 py-5 sm:p-6 overflow-hidden overscroll-none"
          style={{
            paddingTop: 'max(1.25rem, env(safe-area-inset-top, 0px))',
            paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 0px))',
          }}
          onClick={handleClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-book-modal-title"
            className={`bg-[#FAF8F5] border rounded-2xl lithub-surface-lg max-w-[440px] sm:max-w-lg w-full p-5 sm:p-7 max-h-[88dvh] flex flex-col overflow-hidden relative transition-colors ${
              isDragging ? 'border-[#38312B] bg-[#F3EFE8]' : 'border-[#EAE4DE]'
            }`}
            onClick={(e) => e.stopPropagation()}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 mb-6 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2
                    id="add-book-modal-title"
                    className="font-serif text-[26px] font-semibold text-[#38312B] leading-tight tracking-tight"
                  >
                    {step === 'source' ? 'Add a book' : 'Book details'}
                  </h2>
                  {step === 'details' && extractedSuccess && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium bg-[#DDE9DF]/80 text-[#3F5945] px-2.5 py-0.5 rounded-full">
                      <Sparkles size={11} /> Auto-imported
                    </span>
                  )}
                </div>
                <p className="text-[13.5px] text-[#81766D] leading-relaxed mt-1.5">
                  {step === 'source'
                    ? "Choose how you'd like to add a book to your library."
                    : 'Review and adjust the details before saving.'}
                </p>
              </div>

              <button
                type="button"
                onClick={handleClose}
                className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-[#81766D] hover:text-[#38312B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38312B] transition-colors cursor-pointer shrink-0"
                aria-label="Close modal"
              >
                <X size={20} strokeWidth={1.75} />
              </button>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="mb-4 rounded-xl bg-[#FDF2F2] border border-[#E8C5C5] px-3.5 py-2.5 text-xs text-[#8A2C2C] font-medium shrink-0"
              >
                {errorMsg}
              </div>
            )}

            {/* Loading / Extraction state */}
            {isExtracting && (
              <div className="py-10 flex flex-col items-center justify-center text-center space-y-3.5">
                <div className="w-12 h-12 rounded-2xl bg-[#F3EFE8] border border-[#EAE4DE] flex items-center justify-center text-[#38312B]">
                  <Loader2 size={22} className="animate-spin" />
                </div>
                <div>
                  <h3 className="font-serif text-[18px] font-semibold text-[#38312B]">
                    Extracting book details...
                  </h3>
                  <p className="text-[13px] text-[#81766D] max-w-xs mt-1 leading-relaxed">
                    {extractionMsg}
                  </p>
                </div>
              </div>
            )}

            {/* Source Selection Step */}
            {!isExtracting && step === 'source' && (
              <div className="overflow-y-auto -mx-1 px-1">
                {/* Primary Option: Import Digital Book (EPUB / PDF) */}
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className={`w-full text-left rounded-2xl border px-5 py-6 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38312B] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FAF8F5] ${
                    isDragging
                      ? 'bg-[#EAE3D8] border-[#38312B]'
                      : 'bg-[#F3EFE8]/85 hover:bg-[#EFE9DF] active:bg-[#EAE3D8] border-[#EAE4DE]'
                  }`}
                >
                  <div className="flex flex-col items-center text-center">
                    <Upload size={19} strokeWidth={1.75} className="text-[#38312B] mb-3" />
                    <p className="font-serif text-[19px] font-semibold text-[#38312B] leading-snug">
                      Import a digital book
                    </p>
                    <p className="text-[11.5px] font-medium uppercase tracking-[0.09em] text-[#81766D] mt-1">
                      EPUB or PDF
                    </p>
                    <p className="text-[13.5px] text-[#38312B]/85 mt-3">
                      {isDragging ? 'Drop your file to import.' : 'Choose a file or drag it here.'}
                    </p>
                    <p className="text-[12px] text-[#81766D] mt-1.5 leading-relaxed max-w-[30ch]">
                      Book details and cover can be extracted automatically.
                    </p>
                  </div>
                </button>

                {/* Editorial Divider */}
                <div className="flex items-center gap-3.5 my-5" aria-hidden="true">
                  <div className="flex-1 h-px bg-[#EAE4DE]" />
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#81766D]">
                    OR
                  </span>
                  <div className="flex-1 h-px bg-[#EAE4DE]" />
                </div>

                {/* Secondary Option: Physical book */}
                <button
                  type="button"
                  onClick={() => {
                    setForm((f) => ({ ...f, format: 'physical' }))
                    setStep('details')
                  }}
                  className="w-full min-h-[60px] flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-transparent hover:bg-[#F3EFE8]/60 active:bg-[#F3EFE8] border border-[#EAE4DE] transition-colors text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38312B] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FAF8F5]"
                >
                  <BookOpen size={18} strokeWidth={1.75} className="text-[#38312B] flex-shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[14.5px] font-semibold text-[#38312B] leading-snug">
                      Physical book
                    </p>
                    <p className="text-[12.5px] text-[#81766D] leading-snug mt-0.5">
                      Manually add a printed book you own.
                    </p>
                  </div>
                </button>

                <input
                  ref={fileRef}
                  type="file"
                  accept=".pdf,.epub"
                  className="hidden"
                  onChange={handleFileSelect}
                />
              </div>
            )}

            {/* Details Step */}
            {!isExtracting && step === 'details' && (
              <div className="space-y-4 overflow-y-auto overscroll-contain pr-1 flex-1 min-h-0">
                {extractedSuccess && (
                  <div className="bg-[#DDE9DF]/55 border border-[#C8DBC9] text-[#354E3A] rounded-xl p-3 flex items-start gap-2.5 text-xs">
                    <CheckCircle2 size={15} className="text-[#4F6B56] mt-0.5 flex-shrink-0" />
                    <div>
                      <p className="font-semibold">Metadata detected automatically</p>
                      <p className="text-[#4F6B56] text-[11.5px] mt-0.5">
                        We extracted the available details from your file. You can edit any field below.
                      </p>
                    </div>
                  </div>
                )}

                {/* Cover and basic info */}
                <div className="flex gap-4 items-start">
                  <label className={`flex-shrink-0 relative group ${isSubmitting || isUploadingCover ? 'pointer-events-none opacity-70' : 'cursor-pointer'}`}>
                    <div className="w-20 h-28 rounded-none bg-[#F3EFE8] border border-[#EAE4DE] hover:border-[#C9BFB4] transition flex flex-col items-center justify-center text-[#81766D] hover:text-[#38312B] overflow-hidden relative">
                      {coverPreviewUrl || form.coverImage ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={coverPreviewUrl || form.coverImage || ''}
                          alt="cover"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <>
                          <Upload size={16} strokeWidth={1.75} />
                          <span className="text-[10.5px] mt-1 text-center px-1">Cover</span>
                        </>
                      )}
                      {isUploadingCover && (
                        <div className="absolute inset-0 bg-[#38312B]/55 flex items-center justify-center">
                          <Loader2 size={18} className="animate-spin text-[#FAF8F5]" />
                        </div>
                      )}
                    </div>
                    {(coverPreviewUrl || form.coverImage) && !isUploadingCover && (
                      <div className="absolute inset-0 bg-[#38312B]/50 opacity-0 group-hover:opacity-100 transition rounded-none flex items-center justify-center text-[#FAF8F5] text-[10px] font-medium text-center p-1">
                        Change cover
                      </div>
                    )}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif"
                      disabled={isSubmitting || isUploadingCover}
                      className="hidden"
                      onChange={handleCoverSelect}
                    />
                  </label>

                  <div className="flex-1 space-y-3 min-w-0">
                    <div>
                      <label className="block text-xs font-medium text-[#38312B] mb-1">Title *</label>
                      <input
                        type="text"
                        value={form.title}
                        onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                        className="w-full min-h-[42px] bg-[#FFFFFF] border border-[#EAE4DE] rounded-xl px-3 py-2 text-sm text-[#38312B] placeholder-[#A49A91] focus:outline-none focus:ring-2 focus:ring-[#38312B]/25 focus:border-[#81766D]"
                        placeholder="Book title"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#38312B] mb-1">Author *</label>
                      <input
                        type="text"
                        value={form.author}
                        onChange={(e) => setForm((f) => ({ ...f, author: e.target.value }))}
                        className="w-full min-h-[42px] bg-[#FFFFFF] border border-[#EAE4DE] rounded-xl px-3 py-2 text-sm text-[#38312B] placeholder-[#A49A91] focus:outline-none focus:ring-2 focus:ring-[#38312B]/25 focus:border-[#81766D]"
                        placeholder="Author name"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="add-book-series"
                      className="block text-xs font-medium text-[#38312B] mb-1"
                    >
                      Series
                    </label>
                    <select
                      id="add-book-series"
                      value={form.sagaId}
                      onChange={(e) => setForm((f) => ({ ...f, sagaId: e.target.value }))}
                      className="w-full min-h-[42px] bg-[#FFFFFF] border border-[#EAE4DE] rounded-xl px-3 py-2 text-sm text-[#38312B] focus:outline-none focus:ring-2 focus:ring-[#38312B]/25 focus:border-[#81766D]"
                    >
                      <option value="">No series</option>
                      {data.collections.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="add-book-status"
                      className="block text-xs font-medium text-[#38312B] mb-1"
                    >
                      Status
                    </label>
                    <select
                      id="add-book-status"
                      value={form.status}
                      onChange={(e) => {
                        const nextStatus = e.target.value as Book['status']
                        const today = formatLocalDateKey(new Date())
                        setErrorMsg(null)
                        setForm((f) => ({
                          ...f,
                          status: nextStatus,
                          dateStarted:
                            nextStatus === 'reading'
                              ? f.dateStarted || today
                              : nextStatus === 'unread'
                              ? ''
                              : f.dateStarted,
                          dateFinished:
                            nextStatus === 'finished'
                              ? f.dateFinished || today
                              : f.dateFinished,
                        }))
                      }}
                      className="w-full min-h-[42px] bg-[#FFFFFF] border border-[#EAE4DE] rounded-xl px-3 py-2 text-sm text-[#38312B] focus:outline-none focus:ring-2 focus:ring-[#38312B]/25 focus:border-[#81766D]"
                    >
                      {EDITABLE_BOOK_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {form.status !== 'unread' && (
                  <div className={`grid grid-cols-1 ${form.status === 'finished' ? 'sm:grid-cols-2' : ''} gap-3`}>
                    <div>
                      <label
                        htmlFor="add-book-started-date"
                        className="block text-xs font-medium text-[#38312B] mb-1"
                      >
                        Started date
                      </label>
                      <input
                        id="add-book-started-date"
                        type="date"
                        max={todayLocal}
                        value={form.dateStarted}
                        onChange={(e) => {
                          setErrorMsg(null)
                          setForm((f) => ({ ...f, dateStarted: e.target.value }))
                        }}
                        className="w-full min-h-[42px] bg-[#FFFFFF] border border-[#EAE4DE] rounded-xl px-3 py-2 text-sm text-[#38312B] focus:outline-none focus:ring-2 focus:ring-[#38312B]/25 focus:border-[#81766D]"
                      />
                    </div>

                    {form.status === 'finished' && (
                      <div>
                        <label
                          htmlFor="add-book-finished-date"
                          className="block text-xs font-medium text-[#38312B] mb-1"
                        >
                          Finished date
                        </label>
                        <input
                          id="add-book-finished-date"
                          type="date"
                          min={form.dateStarted || undefined}
                          max={todayLocal}
                          value={form.dateFinished}
                          onChange={(e) => {
                            setErrorMsg(null)
                            setForm((f) => ({ ...f, dateFinished: e.target.value }))
                          }}
                          className="w-full min-h-[42px] bg-[#FFFFFF] border border-[#EAE4DE] rounded-xl px-3 py-2 text-sm text-[#38312B] focus:outline-none focus:ring-2 focus:ring-[#38312B]/25 focus:border-[#81766D]"
                        />
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="add-book-description"
                    className="block text-xs font-medium text-[#38312B] mb-1"
                  >
                    Description
                  </label>
                  <textarea
                    id="add-book-description"
                    value={form.description}
                    onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                    rows={3}
                    className="w-full bg-[#FFFFFF] border border-[#EAE4DE] rounded-xl px-3 py-2 text-sm text-[#38312B] placeholder-[#A49A91] focus:outline-none focus:ring-2 focus:ring-[#38312B]/25 focus:border-[#81766D] resize-none"
                    placeholder="Short book synopsis..."
                  />
                </div>

                {form.fileName && (
                  <div className="flex items-center justify-between bg-[#F3EFE8] rounded-xl px-3 py-2 border border-[#EAE4DE]">
                    <div className="flex items-center gap-2 overflow-hidden">
                      <FileText size={14} className="text-[#38312B] flex-shrink-0" />
                      <span className="text-xs text-[#38312B] truncate">{form.fileName}</span>
                    </div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider bg-[#FAF8F5] text-[#81766D] border border-[#EAE4DE] px-1.5 py-0.5 rounded">
                      {form.format}
                    </span>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2 pt-3 border-t border-[#EAE4DE]">
                  <button
                    type="button"
                    onClick={() => setStep('source')}
                    className="min-h-[44px] border border-[#EAE4DE] text-[#81766D] hover:text-[#38312B] hover:bg-[#F3EFE8]/60 px-3.5 py-2 rounded-xl text-xs font-medium transition cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSubmit(false)}
                    disabled={!form.title.trim() || !form.author.trim() || isSubmitting}
                    className="min-h-[44px] flex-1 border border-[#EAE4DE] bg-[#F3EFE8]/70 hover:bg-[#EFE9DF] disabled:opacity-40 disabled:cursor-not-allowed text-[#38312B] px-4 py-2.5 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <span>Add to list</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSubmit(true)}
                    disabled={!form.title.trim() || !form.author.trim() || isSubmitting}
                    className="min-h-[44px] flex-1 bg-[#38312B] hover:bg-[#2B2520] disabled:opacity-40 disabled:cursor-not-allowed text-[#FAF8F5] px-4 py-2.5 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {isSubmitting ? (
                      <div className="w-3.5 h-3.5 border-2 border-[#FAF8F5] border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <Play size={12} fill="currentColor" />
                    )}
                    <span>Save and read</span>
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
