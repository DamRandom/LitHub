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
        className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A49A91] group-focus-within:text-[#38312B] md:text-neutral-400 md:group-focus-within:text-neutral-800 transition-colors pointer-events-none"
        size={15}
      />

      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="
          min-h-[42px] pl-9 pr-3 py-2 text-sm font-normal
          border-0 border-b border-[#DDD5CC] md:border-neutral-200
          focus:border-[#38312B] md:focus:border-neutral-800
          rounded-t-lg rounded-b-none
          bg-[#F7F4EF]/75 md:bg-[#FAF8F5]/85
          focus:bg-[#F5F1EB] md:focus:bg-[#F7F4EF]
          shadow-[inset_0_2px_4px_rgba(56,49,43,0.045)]
          focus:shadow-[inset_0_2px_5px_rgba(56,49,43,0.075)]
          focus:outline-none
          text-[#38312B] md:text-neutral-900
          placeholder:text-[#A49A91] md:placeholder:text-neutral-400
          transition-all
          w-full
        "
      />
    </div>
  )
}
