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
        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 group-focus-within:text-neutral-700 transition-colors"
        size={16}
      />

      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="
          min-h-[42px] pl-10 pr-3.5 py-2 text-sm font-normal md:font-medium
          border border-[#EAE4DE]/80 md:border-neutral-200/90 rounded-xl
          bg-[#F4EFEA]/70 md:bg-white
          focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400 focus:bg-white
          text-[#38312B] md:text-neutral-800 placeholder-[#A49A91] md:placeholder-neutral-400
          md:shadow-2xs
          transition-all
          w-full
        "
      />
    </div>
  )
}
