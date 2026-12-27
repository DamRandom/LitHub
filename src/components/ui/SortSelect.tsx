'use client'

import { ChevronDown } from 'lucide-react'
import { useState, useRef, useEffect } from 'react'

interface SortSelectProps {
  value: string
  onChange: (val: string) => void
  options: {
    label: string
    value: string
  }[]
}

export default function SortSelect({ value, onChange, options }: SortSelectProps) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onOutside)
    return () => document.removeEventListener('mousedown', onOutside)
  }, [])

  return (
    <div className="relative flex-1 sm:flex-none" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="listbox"
        className="
          min-h-[40px] md:min-h-[44px] w-full sm:w-36
          flex items-center justify-between gap-2
          text-[13px] font-medium md:font-semibold text-[#38312B] md:text-neutral-800
          bg-[#F4EFEA]/70 md:bg-white
          border border-[#EAE4DE]/80 md:border-neutral-200/90 rounded-xl
          px-3 py-1.5 md:px-3.5 md:py-2
          md:shadow-2xs
          cursor-pointer select-none
          transition-all
          hover:bg-[#EFE9E2] md:hover:bg-neutral-50
          focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400
        "
      >
        <span>{options.find((o) => o.value === value)?.label}</span>
        <ChevronDown
          size={15}
          className={`transition-transform text-neutral-500 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="
            absolute left-0 mt-1.5 w-full
            bg-white
            border border-neutral-200/90 rounded-xl
            shadow-lg
            overflow-hidden
            animate-fadeIn
            z-30 p-1
          "
        >
          {options.map((opt) => {
            const active = opt.value === value
            return (
              <button
                type="button"
                role="option"
                aria-selected={active}
                key={opt.value}
                className={`
                  w-full text-left min-h-[40px] text-[13px] px-3 py-2 cursor-pointer rounded-lg
                  transition-colors font-medium
                  ${
                    active
                      ? 'bg-neutral-900 text-white font-semibold'
                      : 'text-neutral-700 hover:bg-neutral-100 hover:text-neutral-900'
                  }
                `}
                onClick={() => {
                  onChange(opt.value)
                  setOpen(false)
                }}
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
