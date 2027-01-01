'use client'

import { Loader2, Plus } from 'lucide-react'

interface EditorialAddButtonProps {
  label: string
  onClick?: () => void
  type?: 'button' | 'submit'
  disabled?: boolean
  loading?: boolean
  className?: string
  ariaLabel?: string
}

/**
 * Minimal monochrome editorial creation action shared across LitHub sections
 * (Add series, Add book, Add quote, Add note, New loan, Add).
 */
export default function EditorialAddButton({
  label,
  onClick,
  type = 'button',
  disabled = false,
  loading = false,
  className = '',
  ariaLabel,
}: EditorialAddButtonProps) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      aria-label={ariaLabel}
      className={`group min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[13px] font-medium text-[var(--lh-ink-primary)] hover:bg-neutral-100 active:bg-neutral-200/70 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400/60 disabled:opacity-40 disabled:pointer-events-none transition-all cursor-pointer shrink-0 ${className}`}
    >
      {loading ? (
        <Loader2 size={14} className="animate-spin text-[var(--lh-ink-tertiary)]" />
      ) : (
        <Plus
          size={15}
          className="text-[var(--lh-ink-tertiary)] group-hover:text-[var(--lh-ink-primary)] stroke-[2] transition-colors"
        />
      )}
      <span>{label}</span>
    </button>
  )
}
