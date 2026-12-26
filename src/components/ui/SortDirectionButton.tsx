'use client'

import { ChevronDown } from 'lucide-react'

interface SortDirectionButtonProps {
  direction: 'asc' | 'desc'
  onToggle: () => void
}

export default function SortDirectionButton({
  direction,
  onToggle,
}: SortDirectionButtonProps) {
  const label = direction === 'asc' ? 'Ascending' : 'Descending'

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={`Sort ${label}`}
      title={`Sort ${label}`}
      className="
        min-w-[44px] min-h-[44px]
        flex items-center justify-center
        border border-neutral-200/90 rounded-xl
        bg-white
        shadow-2xs
        transition-all
        hover:bg-neutral-50 hover:border-neutral-300
        active:bg-neutral-100
        cursor-pointer flex-shrink-0
      "
    >
      <ChevronDown
        size={16}
        className={`${direction === 'desc' ? 'rotate-180' : ''} transition-transform text-neutral-700`}
      />
    </button>
  )
}
