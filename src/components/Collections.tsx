'use client'

import { useState, useMemo } from 'react'
import Image from 'next/image'
import { motion } from 'framer-motion'
import { FolderPlus, BookOpen, Plus } from 'lucide-react'
import SearchInput from './ui/SearchInput'
import SortDirectionButton from './ui/SortDirectionButton'
import SortSelect from './ui/SortSelect'
import { useApp } from '@/lib/context'

type SortField = 'name' | 'added' | 'author'

interface CollectionsProps {
  embeddedInTabs?: boolean
}

export default function Collections({ embeddedInTabs = false }: CollectionsProps) {
  const { data, addCollection } = useApp()
  const [search, setSearch] = useState('')
  const [sortField, setSortField] = useState<SortField>('name')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  const [newColName, setNewColName] = useState('')
  const [showAdd, setShowAdd] = useState(false)

  const books = data.books
  const collections = data.collections
  const organizedCount = books.filter((b) => b.sagaId).length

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
    <section className="py-1 md:py-4 px-0 md:px-2 max-w-4xl mx-auto space-y-4 md:space-y-5">
      <header className="space-y-3">
        {/* Compact metadata bar on mobile when embedded in Tabs; full title on standalone or desktop */}
        <div className="flex items-center justify-between gap-3">
          {embeddedInTabs ? (
            <>
              <div className="md:hidden flex items-baseline gap-2 min-w-0">
                <span className="text-[13.5px] font-semibold text-[#38312B]">
                  {collections.length} {collections.length === 1 ? 'collection' : 'collections'}
                </span>
                <span className="text-xs text-[#A49A91]">
                  · {organizedCount} {organizedCount === 1 ? 'book' : 'books'}
                </span>
              </div>
              <div className="hidden md:block">
                <div className="flex items-center gap-2">
                  <h2 className="text-2xl font-bold text-neutral-900 tracking-tight">Collections</h2>
                  <span className="text-xs font-semibold bg-neutral-900/5 text-neutral-700 px-2.5 py-0.5 rounded-full border border-neutral-200/60">
                    {collections.length}
                  </span>
                </div>
                <p className="text-neutral-500 text-[13px] mt-0.5">
                  {organizedCount} books organized
                </p>
              </div>
            </>
          ) : (
            <div>
              <div className="flex items-baseline md:items-center gap-2">
                <h1 className="font-serif md:font-sans text-[28px] md:text-2xl font-semibold md:font-bold text-[#38312B] md:text-neutral-900 leading-[1.15] tracking-tight">
                  Collections
                </h1>
                <span className="text-[13px] md:text-xs font-medium text-[#81766D] md:text-neutral-700 md:bg-neutral-900/5 md:px-2.5 md:py-0.5 md:rounded-full md:border md:border-neutral-200/60 tabular-nums">
                  ({collections.length})
                </span>
              </div>
              <p className="text-[#81766D] md:text-neutral-500 text-[14px] md:text-[13px] mt-1 md:mt-0.5 leading-snug">
                {organizedCount} {organizedCount === 1 ? 'book' : 'books'} organized
              </p>
            </div>
          )}

          {/* Discreet inline + New on mobile; standard button on desktop */}
          <button
            type="button"
            onClick={() => setShowAdd(!showAdd)}
            className="min-h-[40px] flex items-center gap-1 text-[#38312B] md:bg-neutral-900 md:hover:bg-neutral-800 md:text-white px-2 md:px-4 py-1.5 md:py-2 rounded-xl text-[13px] font-medium md:font-semibold transition-colors cursor-pointer flex-shrink-0"
          >
            <Plus size={15} className="md:hidden text-[#81766D]" />
            <FolderPlus size={15} className="hidden md:inline" />
            <span>New</span>
          </button>
        </div>

        {/* Light, flat Search + compact Sort controls */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="flex-1">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search collections…"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="md:hidden text-xs text-[#A49A91] flex-shrink-0">Sort:</span>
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
          className="py-3 md:p-4 md:bg-white md:rounded-2xl border-y md:border border-[#EAE4DE] md:border-neutral-200/90 md:shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 animate-fadeIn"
        >
          <input
            type="text"
            required
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
            placeholder="Name of the new series or collection..."
            className="flex-1 min-h-[42px] px-3.5 py-2 bg-white md:bg-neutral-50 border border-[#EAE4DE] md:border-neutral-200/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#A49A91] md:focus:ring-neutral-400 text-[#38312B] md:text-neutral-800"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 sm:flex-none min-h-[42px] px-5 py-2 bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white rounded-xl text-sm font-medium md:font-semibold transition cursor-pointer"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="min-h-[42px] px-4 py-2 text-[#81766D] md:text-neutral-600 rounded-xl text-sm font-medium transition cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {filteredAndSortedCollections.length === 0 ? (
        <div className="text-center py-10 px-4 md:bg-neutral-50/60 md:rounded-3xl md:border md:border-dashed md:border-neutral-200">
          <BookOpen size={24} className="text-[#A49A91] md:text-amber-700 mx-auto mb-2.5 stroke-[1.6]" />
          <h3 className="font-serif md:font-sans text-base font-semibold md:font-bold text-[#38312B] md:text-neutral-900">
            No collections created
          </h3>
          <p className="text-[13px] text-[#81766D] md:text-neutral-500 max-w-sm mx-auto mt-1 mb-4 leading-relaxed">
            Create collections or series to organize your books by themes or sagas.
          </p>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 bg-[#38312B] md:bg-neutral-900 text-[#FBF9F7] md:text-white rounded-xl text-sm font-medium transition cursor-pointer"
          >
            <FolderPlus size={15} />
            <span>Create my first collection</span>
          </button>
        </div>
      ) : (
        /* Mobile: clean flat editorial rows with fine dividers; Desktop (md+): preserved cards */
        <div className="divide-y divide-[#EAE4DE] md:divide-y-0 md:space-y-3.5">
          {filteredAndSortedCollections.map((col) => {
            const colBooks = books.filter((b) => b.sagaId === col.id)
            const sample = colBooks[0]
            const mainAuthor = sample?.author ?? ''
            const covers = colBooks.slice(0, 3)

            return (
              <motion.div
                key={col.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25 }}
                className="py-4 md:p-5 bg-transparent md:bg-white md:hover:bg-neutral-50 md:rounded-2xl md:border md:border-neutral-200/80 md:shadow-2xs md:hover:shadow-md transition-all duration-200 grid grid-cols-[76px_1fr] md:grid-cols-[100px_1fr] gap-4 md:gap-5 items-center overflow-hidden"
              >
                <div className="relative h-24 md:h-28 w-full flex items-center justify-center">
                  {covers.length > 0 ? (
                    covers.map((book, i) => {
                      const validSrc = book.coverImage && book.coverImage.trim() !== '' ? book.coverImage : null
                      const rotations = ['-4deg', '0deg', '4deg']
                      const offsets = ['-7px', '0px', '7px']

                      return (
                        <div
                          key={book.id}
                          className="absolute w-14 h-21 md:w-16 md:h-24 rounded-md overflow-hidden shadow-[0_3px_10px_rgba(56,49,43,0.12)] md:shadow-md"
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
                            <div className="w-full h-full bg-[#F6F2EE] md:bg-neutral-200 flex items-center justify-center text-[#A49A91]">
                              <BookOpen size={15} />
                            </div>
                          )}
                        </div>
                      )
                    })
                  ) : (
                    <div className="w-14 h-21 md:w-16 md:h-24 bg-[#F6F2EE] md:bg-neutral-100 rounded-md border border-dashed border-[#D8CFC6] md:border-neutral-300 flex items-center justify-center text-[#A49A91] text-[11px]">
                      Empty
                    </div>
                  )}
                </div>

                <div className="space-y-1 min-w-0">
                  <div className="flex items-baseline justify-between gap-2.5">
                    <h3 className="font-serif md:font-sans text-[17px] md:text-base font-semibold md:font-bold text-[#38312B] md:text-neutral-900 tracking-tight leading-snug truncate">
                      {col.name}
                    </h3>
                    <span className="flex-shrink-0 text-xs text-[#A49A91] md:text-neutral-600 md:bg-neutral-100 md:border md:border-neutral-200/70 md:px-2.5 md:py-0.5 md:rounded-full font-medium">
                      {colBooks.length} {colBooks.length === 1 ? 'book' : 'books'}
                    </span>
                  </div>

                  {mainAuthor && (
                    <p className="text-[13px] text-[#81766D] md:text-neutral-600 truncate">by {mainAuthor}</p>
                  )}

                  {col.description ? (
                    <p className="text-[13px] text-[#81766D] md:text-neutral-600 leading-relaxed line-clamp-2 max-w-[48ch]">
                      {col.description}
                    </p>
                  ) : (
                    <p className="text-xs text-[#A49A91] md:text-neutral-400 italic">No description added.</p>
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
