'use client'

import { useState } from 'react'
import { Plus, Trash2, Calendar, Clock, BookOpen } from 'lucide-react'
import { useApp } from '@/lib/context'

interface Props {
  bookId: string
}

export default function SessionLogger({ bookId }: Props) {
  const { data, addSession, deleteSession } = useApp()
  const sessions = data.sessions.filter((s) => s.bookId === bookId).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())

  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [minutes, setMinutes] = useState('')
  const [pagesRead, setPagesRead] = useState('')

  function handleAdd() {
    if (!minutes || parseInt(minutes) <= 0) return
    addSession({
      bookId,
      date,
      minutes: parseInt(minutes),
      pagesRead: parseInt(pagesRead) || 0,
    })
    setMinutes('')
    setPagesRead('')
  }

  const totalSeconds = sessions.reduce((acc, s) => acc + (s.seconds !== undefined ? s.seconds : s.minutes * 60), 0)
  const totalMinutes = Math.floor(totalSeconds / 60)
  const totalPages = sessions.reduce((acc, s) => acc + s.pagesRead, 0)

  return (
    <div className="space-y-6">
      {/* Stats summary */}
      {(totalMinutes > 0 || totalPages > 0) && (
         <div className="grid grid-cols-2 gap-3 mb-2">
            <div className="lh-inset lh-inset-divider rounded-t-lg rounded-b-none p-3 flex flex-col items-center justify-center">
              <span className="lh-label mb-1.5">Total Time</span>
              <span className="font-serif text-xl font-semibold lh-metric-value">{Math.floor(totalMinutes / 60)}h {totalMinutes % 60}m</span>
            </div>
            <div className="lh-inset lh-inset-divider rounded-t-lg rounded-b-none p-3 flex flex-col items-center justify-center">
              <span className="lh-label mb-1.5">Pages Read</span>
              <span className="font-serif text-xl font-semibold lh-metric-value">{totalPages}</span>
            </div>
         </div>
      )}

      {/* Add session form */}
      <div className="bg-gray-50 rounded-xl p-4">
        <h4 className="text-sm font-semibold text-gray-700 mb-3">Log session</h4>
        <div className="grid grid-cols-3 gap-2 mb-3">
          <div>
            <label className="block text-[10px] font-medium text-gray-500 uppercase mb-1">Date</label>
            <div className="relative">
              <Calendar size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full text-xs text-gray-700 bg-white border border-gray-200 rounded-lg pl-7 pr-2 py-2 focus:outline-none focus:ring-2 focus:ring-gray-300"
              />
            </div>
          </div>
          <div>
            <label className="block text-[10px] font-medium text-gray-500 uppercase mb-1">Minutes</label>
            <div className="relative">
              <Clock size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="number"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                placeholder="0"
                min="1"
                className="w-full text-xs text-gray-700 bg-white border border-gray-200 rounded-lg pl-7 pr-2 py-2 focus:outline-none focus:ring-2 focus:ring-gray-300"
              />
            </div>
          </div>
          <div>
            <label className="block text-[10px] font-medium text-gray-500 uppercase mb-1">Pages</label>
            <div className="relative">
              <BookOpen size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="number"
                value={pagesRead}
                onChange={(e) => setPagesRead(e.target.value)}
                placeholder="0"
                min="0"
                className="w-full text-xs text-gray-700 bg-white border border-gray-200 rounded-lg pl-7 pr-2 py-2 focus:outline-none focus:ring-2 focus:ring-gray-300"
              />
            </div>
          </div>
        </div>
        <button
          onClick={handleAdd}
          disabled={!minutes || parseInt(minutes) <= 0}
          className="w-full min-h-[42px] flex items-center justify-center gap-1.5 bg-[#111111] md:bg-gray-900 hover:bg-[#000000] md:hover:bg-gray-700 disabled:opacity-40 text-[#FFFFFF] md:text-white text-xs font-medium px-3 py-2 rounded-xl transition"
        >
          <Plus size={14} />
          Save session
        </button>
      </div>

      {/* Sessions list */}
      <div className="space-y-2">
        <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">History</h4>
        {sessions.length === 0 ? (
          <p className="text-sm text-gray-400 py-2">No logged sessions</p>
        ) : (
          <div className="divide-y divide-gray-100">
            {sessions.map((session) => (
              <div key={session.id} className="flex items-center justify-between py-2.5 group">
                <div className="flex items-center gap-4">
                  <span className="text-sm font-medium text-gray-800 w-24">
                     {new Date(session.date).toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </span>
                  <div className="flex gap-3 text-xs text-gray-500">
                    <span className="flex items-center gap-1">
                      <Clock size={12} />{' '}
                      {session.seconds !== undefined && session.seconds < 60
                        ? `${session.seconds}s`
                        : `${session.minutes} min`}
                    </span>
                    {session.pagesRead > 0 && (
                       <span className="flex items-center gap-1"><BookOpen size={12} /> {session.pagesRead} pages</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => deleteSession(session.id)}
                  aria-label="Delete session"
                  className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 min-w-[38px] min-h-[38px] flex items-center justify-center text-gray-500 hover:text-red-500 rounded-lg hover:bg-red-50 transition"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
