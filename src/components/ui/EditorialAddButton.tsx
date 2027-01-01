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
 * Minimal, editorial creation action button shared across LitHub sections
 * (Add series, Add book, Add quote, Add note, New loan, Add).
 * Avoids heavy rectangular containers while preserving clear button affordance
 * and comfortable mobile touch targets.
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
      className={`group min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[13px] font-medium text-[#38312B] md:text-neutral-900 hover:bg-[#F3EFE8]/85 md:hover:bg-neutral-100/90 active:bg-[#EAE4DE] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A49A91]/60 disabled:opacity-40 disabled:pointer-events-none transition-all cursor-pointer shrink-0 ${className}`}
    >
      {loading ? (
        <Loader2 size={14} className="animate-spin text-[#81766D] md:text-neutral-500" />
      ) : (
        <Plus
          size={15}
          className="text-[#81766D] group-hover:text-[#38312B] md:text-neutral-500 md:group-hover:text-neutral-900 stroke-[2] transition-colors"
        />
      )}
      <span>{label}</span>
    </button>
  )
}
