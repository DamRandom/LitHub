'use client'

import { Search } from 'lucide-react'

interface SearchInputProps {
  value: string
  onChange: (val: string) => void
  placeholder?: string
  autoFocus?: boolean
  debounceMs?: number
}

export default function SearchInput({
  value,
  onChange,
  placeholder = 'Search…',
}: SearchInputProps) {
  return (
    <div className="relative group w-full">
      <Search
        className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--lh-ink-muted)] group-focus-within:text-[var(--lh-ink-primary)] transition-colors pointer-events-none"
        size={15}
      />

      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="
          lh-inset lh-inset-divider
          min-h-[42px] pl-9 pr-3 py-2 text-sm font-normal
          rounded-t-lg rounded-b-none
          focus:bg-[#f5f5f5]
          focus:border-neutral-900
          focus:shadow-[inset_0_2px_6px_rgba(0,0,0,0.08)]
          focus:outline-none
          text-[var(--lh-ink-primary)]
          placeholder:text-[var(--lh-ink-muted)]
          w-full
        "
      />
    </div>
  )
}
