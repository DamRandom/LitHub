'use client'

import { useState, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X, Check, Pencil, Trash2, Loader2, AlertCircle } from 'lucide-react'
import EditorialAddButton from './ui/EditorialAddButton'
import { useApp } from '@/lib/context'
import { resolveAsyncViewState } from '@/lib/ui-state'
import { Book, LoanRecord } from '@/lib/store'
import { formatLocalDateKey } from '@/lib/reading-streak'
import { useModalScrollLock } from '@/lib/use-modal-scroll-lock'

function formatShortDate(dateStr?: string | null): string {
  if (!dateStr) return ''
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim())
  if (!match) return dateStr.slice(0, 10)
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  if (Number.isNaN(d.getTime())) return dateStr.slice(0, 10)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

interface LoanFormState {
  bookId: string
  borrowerName: string
  loanDate: string
  dueDate: string
  status: 'on_loan' | 'returned'
  returnedAt: string
  notes: string
}

function getEmptyLoanForm(defaultBookId = ''): LoanFormState {
  return {
    bookId: defaultBookId,
    borrowerName: '',
    loanDate: formatLocalDateKey(new Date()),
    dueDate: '',
    status: 'on_loan',
    returnedAt: '',
    notes: '',
  }
}

export default function LoanRecordsSection() {
  const { data, isLoadingData, hasLoadedData, loadError, refresh, addLoan, updateLoan, deleteLoan } = useApp()

  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyFilter, setHistoryFilter] = useState<'all' | 'on_loan' | 'returned'>('all')
  const [formOpen, setFormOpen] = useState(false)
  const [editingLoan, setEditingLoan] = useState<LoanRecord | null>(null)
  const [form, setForm] = useState<LoanFormState>(() => getEmptyLoanForm())
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [returningId, setReturningId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  useModalScrollLock(historyOpen, () => setHistoryOpen(false))
  useModalScrollLock(formOpen, () => {
    if (!submitting) setFormOpen(false)
  })

  const booksById = useMemo(() => {
    const map = new Map<string, Book>()
    for (const b of data.books) map.set(b.id, b)
    return map
  }, [data.books])

  const activeLoans = useMemo(
    () => data.loans.filter((l) => l.status === 'on_loan'),
    [data.loans]
  )

  const recentLoans = useMemo(() => {
    const sorted = [...data.loans].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'on_loan' ? -1 : 1
      return b.loanDate.localeCompare(a.loanDate)
    })
    return sorted.slice(0, 3)
  }, [data.loans])

  const filteredHistory = useMemo(() => {
    const list =
      historyFilter === 'all'
        ? data.loans
        : data.loans.filter((l) => l.status === historyFilter)
    return [...list].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'on_loan' ? -1 : 1
      return b.loanDate.localeCompare(a.loanDate)
    })
  }, [data.loans, historyFilter])

  const activeBookIds = useMemo(
    () => new Set(activeLoans.map((l) => l.bookId)),
    [activeLoans]
  )

  const openNewLoanModal = () => {
    const firstAvailable = data.books.find((b) => !activeBookIds.has(b.id))?.id || data.books[0]?.id || ''
    setEditingLoan(null)
    setForm(getEmptyLoanForm(firstAvailable))
    setFormError(null)
    setFormOpen(true)
  }

  const openEditLoanModal = (loan: LoanRecord) => {
    setEditingLoan(loan)
    setForm({
      bookId: loan.bookId,
      borrowerName: loan.borrowerName,
      loanDate: loan.loanDate.slice(0, 10),
      dueDate: loan.dueDate ? loan.dueDate.slice(0, 10) : '',
      status: loan.status,
      returnedAt: loan.returnedAt ? loan.returnedAt.slice(0, 10) : '',
      notes: loan.notes || '',
    })
    setFormError(null)
    setFormOpen(true)
  }

  const handleMarkReturned = async (loan: LoanRecord) => {
    if (returningId) return
    setReturningId(loan.id)
    await updateLoan(loan.id, {
      status: 'returned',
      returnedAt: formatLocalDateKey(new Date()),
    })
    setReturningId(null)
  }

  const handleDeleteLoan = async (id: string) => {
    await deleteLoan(id)
    setConfirmDeleteId(null)
  }

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
    setFormError(null)

    if (!form.bookId) {
      setFormError('Please select a book.')
      return
    }
    if (!form.borrowerName.trim()) {
      setFormError('Please enter the borrower name.')
      return
    }
    if (!form.loanDate) {
      setFormError('Please enter the loan date.')
      return
    }
    if (form.dueDate && form.dueDate < form.loanDate) {
      setFormError('Estimated return date cannot be before the loan date.')
      return
    }

    setSubmitting(true)
    const result = editingLoan
      ? await updateLoan(editingLoan.id, {
          bookId: form.bookId,
          borrowerName: form.borrowerName.trim(),
          loanDate: form.loanDate,
          dueDate: form.dueDate || null,
          status: form.status,
          returnedAt:
            form.status === 'returned'
              ? form.returnedAt || formatLocalDateKey(new Date())
              : null,
          notes: form.notes.trim(),
        })
      : await addLoan({
          bookId: form.bookId,
          borrowerName: form.borrowerName.trim(),
          loanDate: form.loanDate,
          dueDate: form.dueDate || null,
          returnedAt: null,
          status: 'on_loan',
          notes: form.notes.trim(),
        })
    setSubmitting(false)

    if (!result.ok) {
      setFormError(result.error || 'Could not save loan record.')
      return
    }

    setFormOpen(false)
    setEditingLoan(null)
  }

  return (
    <>
      <section
        aria-labelledby="loan-records-heading"
        className="bg-[#F6F2EC]/65 md:bg-[#F7F4EF]/70 rounded-t-xl rounded-b-none border-0 border-b border-[#E5DDD4] md:border-neutral-200/80 shadow-[inset_0_2px_6px_rgba(56,49,43,0.04)] px-4 py-4 sm:px-5 sm:py-5 flex flex-col justify-between gap-4"
      >
        {/* Top editorial masthead — aligned with Reading Streak */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 pb-2 border-b border-[#EAE4DE]/80 md:border-neutral-200/60">
            <h2
              id="loan-records-heading"
              className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#81766D] md:text-neutral-500 leading-none"
            >
              Loan records
            </h2>

            <div className="flex items-center gap-1 -my-2 -mr-2 shrink-0">
              {data.loans.length > 0 && (
                <button
                  type="button"
                  onClick={() => setHistoryOpen(true)}
                  className="min-h-[36px] px-2 text-[12px] font-medium text-[#81766D] hover:text-[#38312B] transition-colors cursor-pointer"
                >
                  View all
                </button>
              )}
              <EditorialAddButton
                label="New loan"
                onClick={openNewLoanModal}
                disabled={data.books.length === 0}
                className="min-h-[36px] py-1 text-[12.5px]"
              />
            </div>
          </div>

          {/* Primary status hierarchy */}
          <div className="flex items-baseline justify-between gap-3 pt-0.5">
            {activeLoans.length === 0 ? (
              <p className="font-serif text-[25px] sm:text-[27px] font-semibold text-[#38312B] md:text-neutral-900 leading-tight tracking-[-0.02em]">
                No active loans
              </p>
            ) : (
              <div className="flex items-baseline gap-2 min-w-0">
                <span className="font-serif text-[42px] sm:text-[46px] font-semibold text-[#38312B] md:text-neutral-900 leading-[0.95] tracking-[-0.03em] tabular-nums">
                  {activeLoans.length}
                </span>
                <span className="font-sans text-[13.5px] font-normal text-[#81766D] md:text-neutral-500 tracking-tight">
                  active {activeLoans.length === 1 ? 'loan' : 'loans'}
                </span>
              </div>
            )}

            {data.loans.length > 0 && (
              <p className="text-[11.5px] text-[#A49A91] md:text-neutral-400 tabular-nums shrink-0">
                {data.loans.length} {data.loans.length === 1 ? 'record' : 'records'}
              </p>
            )}
          </div>
        </div>

        {(() => {
          const loanViewState = resolveAsyncViewState({
            isLoading: isLoadingData,
            hasLoaded: hasLoadedData,
            error: loadError,
            itemCount: recentLoans.length,
          })
          if (loanViewState === 'loading') {
            return (
              <div className="py-5 flex items-center justify-center">
                <div className="w-5 h-5 border-2 border-[#38312B] md:border-neutral-800 border-t-transparent rounded-full animate-spin" />
              </div>
            )
          }
          if (loanViewState === 'error') {
            return (
              <div className="pt-2.5 border-t border-[#EAE4DE]/70 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-[#8A2C2C]">
                  <AlertCircle size={15} className="shrink-0" />
                  <span>Could not load loan records.</span>
                </div>
                <button
                  type="button"
                  onClick={() => refresh()}
                  className="text-xs font-medium text-[#38312B] underline cursor-pointer shrink-0"
                >
                  Retry
                </button>
              </div>
            )
          }
          if (loanViewState === 'empty') {
            return (
              <div className="pt-2.5 border-t border-[#EAE4DE]/70 md:border-neutral-200/60">
                <p className="text-[13px] text-[#81766D] md:text-neutral-500 leading-relaxed max-w-md">
                  Keep track of physical or digital books you lend to friends and family.
                </p>
              </div>
            )
          }
          return (
            <ul className="divide-y divide-[#EAE4DE]/75 md:divide-neutral-200/60 border-t border-[#EAE4DE]/75 md:border-neutral-200/60">
              {recentLoans.map((loan) => {
                const book = booksById.get(loan.bookId)
                const isReturned = loan.status === 'returned'
                return (
                  <li
                    key={loan.id}
                    className="py-2.5 first:pt-3 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-serif text-[14.5px] font-semibold text-[#38312B] md:text-neutral-900 truncate leading-snug">
                        {book?.title || 'Book'}
                      </p>
                      <p className="text-[12px] text-[#81766D] md:text-neutral-500 truncate mt-0.5">
                        {loan.borrowerName}
                        {loan.dueDate && !isReturned ? ` · Due ${formatShortDate(loan.dueDate)}` : ''}
                        {isReturned && loan.returnedAt ? ` · Returned ${formatShortDate(loan.returnedAt)}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#81766D]">
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            isReturned ? 'bg-[#6E9075]' : 'bg-[#B07A3B]'
                          }`}
                        />
                        <span>{isReturned ? 'Returned' : 'On loan'}</span>
                      </span>

                      {!isReturned && (
                        <button
                          type="button"
                          onClick={() => handleMarkReturned(loan)}
                          disabled={returningId === loan.id}
                          className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#FCFBF9] shadow-[0_1px_3px_rgba(56,49,43,0.08)] text-[11.5px] font-medium text-[#38312B] hover:bg-[#FFFFFF] active:scale-[0.98] transition cursor-pointer"
                        >
                          {returningId === loan.id ? '...' : 'Return'}
                        </button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )
        })()}
      </section>

      {/* Full Loan History Modal */}
      <AnimatePresence>
        {historyOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Loan records history"
            className="fixed inset-0 bg-[#231E1A]/50 backdrop-blur-xs z-[110] flex items-center justify-center p-3 sm:p-4"
            onClick={() => setHistoryOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 8 }}
              transition={{ duration: 0.2 }}
              className="bg-[#FAF8F5] border border-[#EAE4DE] rounded-2xl max-w-lg w-full max-h-[88dvh] flex flex-col overflow-hidden lithub-surface-lg"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-[#EAE4DE] bg-[#FFFFFF] flex items-center justify-between gap-3 shrink-0">
                <div>
                  <h3 className="font-serif text-[20px] font-semibold text-[#38312B] leading-tight">
                    Loan Records
                  </h3>
                  <p className="text-xs text-[#81766D] mt-0.5">
                    {activeLoans.length} active · {data.loans.length} total
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <EditorialAddButton
                    label="New loan"
                    onClick={openNewLoanModal}
                    disabled={data.books.length === 0}
                  />
                  <button
                    type="button"
                    onClick={() => setHistoryOpen(false)}
                    aria-label="Close"
                    className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-[#81766D] hover:text-[#38312B] cursor-pointer"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {/* Filter Tabs */}
              <div className="px-5 border-b border-[#EAE4DE] bg-[#FFFFFF] flex items-center gap-5 shrink-0">
                {(['all', 'on_loan', 'returned'] as const).map((f) => {
                  const active = historyFilter === f
                  const label = f === 'all' ? 'All' : f === 'on_loan' ? 'On loan' : 'Returned'
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setHistoryFilter(f)}
                      className={`relative min-h-[42px] text-[13px] transition-colors cursor-pointer ${
                        active ? 'font-semibold text-[#38312B]' : 'font-normal text-[#81766D]'
                      }`}
                    >
                      {label}
                      {active && (
                        <span className="absolute bottom-0 inset-x-0 h-[2px] rounded-full bg-[#38312B]" />
                      )}
                    </button>
                  )
                })}
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-5 py-2">
                {filteredHistory.length === 0 ? (
                  <p className="py-10 text-center text-sm text-[#81766D]">
                    No loan records in this view.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#EAE4DE]">
                    {filteredHistory.map((loan) => {
                      const book = booksById.get(loan.bookId)
                      const isReturned = loan.status === 'returned'
                      const confirming = confirmDeleteId === loan.id
                      return (
                        <li key={loan.id} className="py-3.5 space-y-2">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="font-serif text-[16px] font-semibold text-[#38312B] leading-snug">
                                {book?.title || 'Book'}
                              </p>
                              <p className="text-[13px] text-[#5A5047] mt-0.5">
                                {loan.borrowerName}
                              </p>
                              <p className="text-[12px] text-[#81766D] mt-1">
                                Loaned {formatShortDate(loan.loanDate)}
                                {loan.dueDate ? ` · Due ${formatShortDate(loan.dueDate)}` : ''}
                                {isReturned && loan.returnedAt
                                  ? ` · Returned ${formatShortDate(loan.returnedAt)}`
                                  : ''}
                              </p>
                              {loan.notes && (
                                <p className="text-[12.5px] text-[#81766D] mt-1 leading-relaxed">
                                  {loan.notes}
                                </p>
                              )}
                            </div>

                            <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#81766D] shrink-0 pt-0.5">
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  isReturned ? 'bg-[#6E9075]' : 'bg-[#B07A3B]'
                                }`}
                              />
                              <span>{isReturned ? 'Returned' : 'On loan'}</span>
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-1">
                            {confirming ? (
                              <div className="flex items-center gap-2.5 ml-auto">
                                <span className="text-xs text-red-700 font-medium">Delete record?</span>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteLoan(loan.id)}
                                  className="min-h-[34px] px-3 py-1 rounded-lg bg-red-600 text-white text-xs font-medium cursor-pointer"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="min-h-[34px] px-2 text-xs text-[#81766D] cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="flex items-center gap-2">
                                  {!isReturned && (
                                    <button
                                      type="button"
                                      onClick={() => handleMarkReturned(loan)}
                                      disabled={returningId === loan.id}
                                      className="min-h-[34px] inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#38312B] text-[#FBF9F7] text-xs font-medium cursor-pointer"
                                    >
                                      <Check size={12} />
                                      <span>Mark returned</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => openEditLoanModal(loan)}
                                    className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-[#38312B] hover:bg-[#F3EFE8] cursor-pointer"
                                  >
                                    <Pencil size={12} className="text-[#81766D]" />
                                    <span>Edit</span>
                                  </button>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(loan.id)}
                                  className="min-h-[34px] inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-red-600/90 hover:text-red-700 cursor-pointer"
                                >
                                  <Trash2 size={12} />
                                  <span>Delete</span>
                                </button>
                              </>
                            )}
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Create / Edit Loan Modal */}
      <AnimatePresence>
        {formOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingLoan ? 'Edit loan record' : 'New loan record'}
            className="fixed inset-0 bg-[#231E1A]/50 backdrop-blur-xs z-[120] flex items-center justify-center p-3 sm:p-4"
            onClick={() => !submitting && setFormOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 8 }}
              transition={{ duration: 0.2 }}
              className="bg-[#FAF8F5] border border-[#EAE4DE] rounded-2xl max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden lithub-surface-lg"
              onClick={(e) => e.stopPropagation()}
            >
              <form onSubmit={handleSubmitForm} className="flex flex-col flex-1 min-h-0">
                <div className="px-5 py-4 border-b border-[#EAE4DE] bg-[#FFFFFF] flex items-center justify-between shrink-0">
                  <h3 className="font-serif text-[20px] font-semibold text-[#38312B]">
                    {editingLoan ? 'Edit loan' : 'New loan'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setFormOpen(false)}
                    disabled={submitting}
                    aria-label="Close"
                    className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-[#81766D] hover:text-[#38312B] cursor-pointer"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
                  {formError && (
                    <div
                      role="alert"
                      className="rounded-xl bg-[#FDF2F2] border border-[#E8C5C5] px-3.5 py-2.5 text-xs text-[#8A2C2C] font-medium"
                    >
                      {formError}
                    </div>
                  )}

                  <div>
                    <label htmlFor="loan-book" className="block text-xs font-medium text-[#38312B] mb-1">
                      Book
                    </label>
                    <select
                      id="loan-book"
                      required
                      value={form.bookId}
                      onChange={(e) => setForm((f) => ({ ...f, bookId: e.target.value }))}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] text-sm text-[#38312B] focus:outline-none focus:ring-2 focus:ring-[#38312B]/20"
                    >
                      <option value="">Select a book...</option>
                      {data.books.map((b) => {
                        const alreadyOnLoan =
                          activeBookIds.has(b.id) && editingLoan?.bookId !== b.id
                        return (
                          <option key={b.id} value={b.id}>
                            {b.title}
                            {alreadyOnLoan ? ' (Already on loan)' : ''}
                          </option>
                        )
                      })}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="loan-borrower" className="block text-xs font-medium text-[#38312B] mb-1">
                      Loaned to
                    </label>
                    <input
                      id="loan-borrower"
                      type="text"
                      required
                      value={form.borrowerName}
                      onChange={(e) => setForm((f) => ({ ...f, borrowerName: e.target.value }))}
                      placeholder="Person's name"
                      className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] text-sm text-[#38312B] placeholder-[#A49A91] focus:outline-none focus:ring-2 focus:ring-[#38312B]/20"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="loan-date" className="block text-xs font-medium text-[#38312B] mb-1">
                        Loan date
                      </label>
                      <input
                        id="loan-date"
                        type="date"
                        required
                        value={form.loanDate}
                        onChange={(e) => setForm((f) => ({ ...f, loanDate: e.target.value }))}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] text-sm text-[#38312B] focus:outline-none focus:ring-2 focus:ring-[#38312B]/20"
                      />
                    </div>

                    <div>
                      <label htmlFor="loan-due" className="block text-xs font-medium text-[#38312B] mb-1">
                        Estimated return
                      </label>
                      <input
                        id="loan-due"
                        type="date"
                        value={form.dueDate}
                        onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] text-sm text-[#38312B] focus:outline-none focus:ring-2 focus:ring-[#38312B]/20"
                      />
                    </div>
                  </div>

                  {editingLoan && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label htmlFor="loan-status" className="block text-xs font-medium text-[#38312B] mb-1">
                          Status
                        </label>
                        <select
                          id="loan-status"
                          value={form.status}
                          onChange={(e) => {
                            const nextStatus = e.target.value as 'on_loan' | 'returned'
                            setForm((f) => ({
                              ...f,
                              status: nextStatus,
                              returnedAt:
                                nextStatus === 'returned'
                                  ? f.returnedAt || formatLocalDateKey(new Date())
                                  : '',
                            }))
                          }}
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] text-sm text-[#38312B] focus:outline-none focus:ring-2 focus:ring-[#38312B]/20"
                        >
                          <option value="on_loan">On loan</option>
                          <option value="returned">Returned</option>
                        </select>
                      </div>

                      {form.status === 'returned' && (
                        <div>
                          <label htmlFor="loan-returned-at" className="block text-xs font-medium text-[#38312B] mb-1">
                            Return date
                          </label>
                          <input
                            id="loan-returned-at"
                            type="date"
                            value={form.returnedAt}
                            onChange={(e) => setForm((f) => ({ ...f, returnedAt: e.target.value }))}
                            className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] text-sm text-[#38312B] focus:outline-none focus:ring-2 focus:ring-[#38312B]/20"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label htmlFor="loan-notes" className="block text-xs font-medium text-[#38312B] mb-1">
                      Notes
                    </label>
                    <textarea
                      id="loan-notes"
                      rows={2}
                      value={form.notes}
                      onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                      placeholder="Optional notes..."
                      className="w-full px-3.5 py-2 rounded-xl bg-[#FFFFFF] border border-[#EAE4DE] text-sm text-[#38312B] placeholder-[#A49A91] focus:outline-none focus:ring-2 focus:ring-[#38312B]/20 resize-none"
                    />
                  </div>
                </div>

                <div className="px-5 py-3.5 border-t border-[#EAE4DE] bg-[#FFFFFF] flex items-center justify-end gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setFormOpen(false)}
                    disabled={submitting}
                    className="min-h-[42px] px-4 py-2 rounded-xl text-sm font-medium text-[#81766D] hover:text-[#38312B] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="min-h-[42px] px-5 py-2 rounded-xl bg-[#38312B] hover:bg-[#2B2520] disabled:opacity-50 text-[#FBF9F7] text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
                  >
                    {submitting && <Loader2 size={14} className="animate-spin" />}
                    <span>{editingLoan ? 'Save changes' : 'Save loan'}</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  )
}
