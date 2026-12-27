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
        min-w-[40px] min-h-[40px] md:min-w-[44px] md:min-h-[44px]
        flex items-center justify-center
        border border-[#EAE4DE]/80 md:border-neutral-200/90 rounded-xl
        bg-[#F4EFEA]/70 md:bg-white
        md:shadow-2xs
        transition-all
        hover:bg-[#EFE9E2] md:hover:bg-neutral-50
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
