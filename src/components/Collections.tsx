'use client'

import { useState, useMemo } from 'react'
import Image from 'next/image'
import { motion } from 'framer-motion'
import { FolderPlus, BookOpen } from 'lucide-react'
import SearchInput from './ui/SearchInput'
import SortDirectionButton from './ui/SortDirectionButton'
import SortSelect from './ui/SortSelect'
import { useApp } from '@/lib/context'

type SortField = 'name' | 'added' | 'author'

export default function Collections() {
  const { data, addCollection } = useApp()
  const [search, setSearch] = useState('')
  const [sortField, setSortField] = useState<SortField>('name')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  const [newColName, setNewColName] = useState('')
  const [showAdd, setShowAdd] = useState(false)

  const books = data.books
  const collections = data.collections

  const handleCreateCollection = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newColName.trim()) return
    addCollection(newColName.trim())
    setNewColName('')
    setShowAdd(false)
  }

  const filteredAndSortedCollections = useMemo(() => {
    const getBooks = (id: string) => books.filter((b) => b.sagaId === id)
    let result = [...collections]

    const q = search.trim().toLowerCase()
    if (q !== '') {
      result = result.filter((col) => {
        if (col.name.toLowerCase().includes(q)) return true
        const colBooks = getBooks(col.id)
        if (colBooks.some((b) => b.author?.toLowerCase().includes(q))) return true
        if (colBooks.some((b) => (b.tags || []).some((tag) => tag.toLowerCase().includes(q)))) return true
        return false
      })
    }

    result.sort((a, b) => {
      const aBooks = getBooks(a.id)
      const bBooks = getBooks(b.id)

      let valA = ''
      let valB = ''

      switch (sortField) {
        case 'name':
          valA = a.name
          valB = b.name
          break
        case 'author':
          valA = aBooks[0]?.author ?? ''
          valB = bBooks[0]?.author ?? ''
          break
        case 'added':
          valA = a.createdAt ?? ''
          valB = b.createdAt ?? ''
          break
      }

      if (sortDir === 'asc') return valA.localeCompare(valB)
      return valB.localeCompare(valA)
    })

    return result
  }, [collections, search, sortField, sortDir, books])

  return (
    <section className="py-2 sm:py-4 px-0 sm:px-2 max-w-4xl mx-auto space-y-5">
      {/* Header Row: Title + Count + Primary New Action */}
      <header className="space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-serif md:font-sans text-xl sm:text-2xl font-semibold md:font-bold text-[#38312B] md:text-neutral-900 tracking-tight">Collections</h2>
              <span className="text-xs font-medium bg-[#F6F2EE] md:bg-neutral-900/5 text-[#81766D] md:text-neutral-700 px-2.5 py-0.5 rounded-full border border-[#EAE4DE] md:border-neutral-200/60">
                {collections.length}
              </span>
            </div>
            <p className="text-[#81766D] md:text-neutral-500 text-[13px] mt-0.5">
              {books.filter((b) => b.sagaId).length} books organized
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowAdd(!showAdd)}
            className="min-h-[42px] md:min-h-[40px] flex items-center gap-1.5 bg-[#F6F2EE] md:bg-neutral-900 md:hover:bg-neutral-800 active:bg-[#EFE9E2] text-[#38312B] md:text-white border border-[#EAE4DE] md:border-transparent px-4 py-2 rounded-xl text-[13px] font-medium md:font-semibold transition-all cursor-pointer flex-shrink-0"
          >
            <FolderPlus size={15} className="text-[#81766D] md:text-white" />
            <span>New</span>
          </button>
        </div>

        {/* Dedicated Search + Sort Row (stacks cleanly on mobile, inline on sm+) */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="flex-1">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search collections…"
            />
          </div>

          <div className="flex items-center gap-2">
            <SortSelect
              value={sortField}
              onChange={(val) => setSortField(val as SortField)}
              options={[
                { label: 'Name', value: 'name' },
                { label: 'Author', value: 'author' },
                { label: 'Date', value: 'added' },
              ]}
            />

            <SortDirectionButton
              direction={sortDir}
              onToggle={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
            />
          </div>
        </div>
      </header>

      {showAdd && (
        <form
          onSubmit={handleCreateCollection}
          className="p-4 bg-white rounded-2xl border border-neutral-200/90 shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 animate-fadeIn"
        >
          <input
            type="text"
            required
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
            placeholder="Name of the new series or collection..."
            className="flex-1 min-h-[44px] px-3.5 py-2 bg-neutral-50 border border-neutral-200/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-neutral-400 focus:bg-white transition-all text-neutral-800"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 sm:flex-none min-h-[44px] px-5 py-2 bg-neutral-900 text-white rounded-xl text-sm font-semibold hover:bg-neutral-800 transition cursor-pointer"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="min-h-[44px] px-4 py-2 text-neutral-600 hover:bg-neutral-100 rounded-xl text-sm font-medium transition cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {filteredAndSortedCollections.length === 0 ? (
        <div className="text-center py-12 px-4 bg-neutral-50/60 rounded-2xl sm:rounded-3xl border border-dashed border-neutral-200">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-700 border border-amber-500/20 flex items-center justify-center mx-auto mb-3">
            <BookOpen size={22} className="stroke-[1.75]" />
          </div>
          <h3 className="text-base font-bold text-neutral-900">No collections created</h3>
          <p className="text-[13px] text-neutral-500 max-w-sm mx-auto mt-1 mb-4 leading-relaxed">
            Create collections or series to organize your books by themes or sagas.
          </p>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 bg-neutral-900 text-white rounded-xl text-sm font-semibold hover:bg-neutral-800 transition cursor-pointer"
          >
            <FolderPlus size={16} />
            <span>Create my first collection</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredAndSortedCollections.map((col) => {
            const colBooks = books.filter((b) => b.sagaId === col.id)
            const sample = colBooks[0]
            const mainAuthor = sample?.author ?? ''
            const covers = colBooks.slice(0, 3)

            return (
              <motion.div
                key={col.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3 }}
                className="bg-white hover:bg-[#FBF9F7] md:hover:bg-neutral-50 rounded-2xl border border-[#EAE4DE] md:border-neutral-200/80 p-4 sm:p-5 shadow-[0_2px_10px_rgba(56,49,43,0.03)] md:shadow-2xs transition-all duration-200 grid grid-cols-[84px_1fr] sm:grid-cols-[100px_1fr] gap-4 sm:gap-5 items-center overflow-hidden"
              >
                <div className="relative h-28 w-full flex items-center justify-center">
                  {covers.length > 0 ? (
                    covers.map((book, i) => {
                      const validSrc = book.coverImage && book.coverImage.trim() !== '' ? book.coverImage : null
                      const rotations = ['-5deg', '0deg', '5deg']
                      const offsets = ['-8px', '0px', '8px']

                      return (
                        <div
                          key={book.id}
                          className="absolute w-16 h-24 rounded-md overflow-hidden shadow-md"
                          style={{
                            transform: `rotate(${rotations[i]}) translateX(${offsets[i]})`,
                            zIndex: 10 - i,
                          }}
                        >
                          {validSrc ? (
                            <Image
                              src={validSrc}
                              alt={book.title}
                              fill
                              sizes="72px"
                              className="object-cover"
                            />
                          ) : (
                            <div className="w-full h-full bg-gradient-to-br from-neutral-100 to-neutral-200 flex items-center justify-center text-xs text-neutral-500 font-medium">
                              <BookOpen size={16} />
                            </div>
                          )}
                        </div>
                      )
                    })
                  ) : (
                    <div className="w-16 h-24 bg-gradient-to-br from-neutral-100 to-neutral-200 rounded-md border border-dashed border-neutral-300 flex items-center justify-center text-neutral-400 text-xs font-medium">
                      Empty
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-start justify-between gap-2.5">
                    <h3 className="font-serif md:font-sans text-[17px] md:text-base font-semibold md:font-bold text-[#38312B] md:text-neutral-900 tracking-tight leading-snug">
                      {col.name}
                    </h3>
                    <span className="flex-shrink-0 text-xs font-medium text-[#81766D] md:text-neutral-600 bg-[#F6F2EE] md:bg-neutral-100 border border-[#EAE4DE] md:border-neutral-200/70 px-2.5 py-0.5 rounded-full">
                      {colBooks.length} {colBooks.length === 1 ? 'book' : 'books'}
                    </span>
                  </div>

                  {mainAuthor && (
                    <p className="text-[13px] text-[#81766D] md:text-neutral-600 font-medium truncate">by {mainAuthor}</p>
                  )}

                  {col.description ? (
                    <p className="text-[13px] text-[#81766D] md:text-neutral-600 leading-relaxed line-clamp-2 max-w-[48ch]">
                      {col.description}
                    </p>
                  ) : (
                    <p className="text-[13px] text-[#A49A91] md:text-neutral-400 italic">No description added.</p>
                  )}
                </div>
              </motion.div>
            )
          })}
        </div>
      )}
    </section>
  )
}
