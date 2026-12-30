import crypto from 'node:crypto'

type Row = Record<string, unknown>

interface InMemoryDB {
  users: Row[]
  collections: Row[]
  books: Row[]
  quotes: Row[]
  notes: Row[]
  sessions: Row[]
  loans: Row[]
  readingGoals: Row[]
  plannedBooks: Row[]
  authRateLimits: Row[]
}

const db: InMemoryDB = {
  users: [],
  collections: [],
  books: [],
  quotes: [],
  notes: [],
  sessions: [],
  loans: [],
  readingGoals: [],
  plannedBooks: [],
  authRateLimits: [],
}

export function __resetMockDb() {
  db.users = []
  db.collections = []
  db.books = []
  db.quotes = []
  db.notes = []
  db.sessions = []
  db.loans = []
  db.readingGoals = []
  db.plannedBooks = []
  db.authRateLimits = []
}

function cuid(): string {
  return `test_${crypto.randomBytes(6).toString('hex')}`
}

function matchesWhere(row: Row, where?: Record<string, unknown>): boolean {
  if (!where) return true
  for (const [k, v] of Object.entries(where)) {
    if (v && typeof v === 'object' && 'equals' in v) {
      const eq = v as { equals: string; mode?: string }
      const actual = String(row[k] ?? '')
      if (eq.mode === 'insensitive') {
        if (actual.toLowerCase() !== eq.equals.toLowerCase()) return false
      } else if (actual !== eq.equals) {
        return false
      }
    } else if (v && typeof v === 'object' && 'startsWith' in v) {
      const sw = (v as { startsWith: string }).startsWith
      if (!String(row[k] ?? '').startsWith(sw)) return false
    } else if (row[k] !== v) {
      return false
    }
  }
  return true
}

function applySelect(row: Row | null, select?: Record<string, boolean>): Row | null {
  if (!row || !select) return row
  const out: Row = {}
  for (const [k, inc] of Object.entries(select)) {
    if (inc) out[k] = row[k]
  }
  return out
}

function applyUpdateData(row: Row, data: Record<string, unknown>) {
  for (const [k, v] of Object.entries(data)) {
    if (v && typeof v === 'object' && 'increment' in v) {
      row[k] = Number(row[k] ?? 0) + Number((v as { increment: number }).increment)
    } else {
      row[k] = v
    }
  }
}

export const prisma = {
  user: {
    async findUnique({ where, select }: { where: Record<string, unknown>; select?: Record<string, boolean> }) {
      const found = db.users.find((u) => matchesWhere(u, where)) ?? null
      return applySelect(found ? { ...found } : null, select)
    },
    async findFirst({ where, select }: { where: Record<string, unknown>; select?: Record<string, boolean> }) {
      const found = db.users.find((u) => matchesWhere(u, where)) ?? null
      return applySelect(found ? { ...found } : null, select)
    },
    async create({ data, select }: { data: Row; select?: Record<string, boolean> }) {
      const now = new Date()
      const row: Row = {
        bio: '',
        avatar: '',
        rol: 'user',
        isActive: true,
        mustChangePassword: false,
        lastLoginAt: null,
        tokenVersion: 0,
        dataEpoch: 1,
        syncSeq: 0,
        createdAt: now,
        updatedAt: now,
        ...data,
      }
      db.users.push(row)
      return applySelect({ ...row }, select)
    },
    async update({ where, data, select }: { where: Record<string, unknown>; data: Record<string, unknown>; select?: Record<string, boolean> }) {
      const row = db.users.find((u) => matchesWhere(u, where))
      if (!row) throw new Error('User not found')
      applyUpdateData(row, data)
      row.updatedAt = new Date()
      return applySelect({ ...row }, select)
    },
  },

  collection: {
    async findMany({ where }: { where?: Record<string, unknown> }) {
      return db.collections.filter((c) => matchesWhere(c, where)).map((c) => ({ ...c }))
    },
    async findFirst({ where, select }: { where: Record<string, unknown>; select?: Record<string, boolean> }) {
      const found = db.collections.find((c) => matchesWhere(c, where)) ?? null
      return applySelect(found ? { ...found } : null, select)
    },
    async create({ data }: { data: Row }) {
      const now = new Date()
      const row: Row = {
        id: cuid(),
        description: '',
        version: 1,
        serverSeq: 0,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
        ...data,
      }
      db.collections.push(row)
      return { ...row }
    },
    async update({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) {
      const row = db.collections.find((c) => matchesWhere(c, where))
      if (!row) throw new Error('Collection not found')
      applyUpdateData(row, data)
      row.updatedAt = new Date()
      return { ...row }
    },
    async delete({ where }: { where: Record<string, unknown> }) {
      const idx = db.collections.findIndex((c) => matchesWhere(c, where))
      if (idx === -1) throw new Error('Collection not found')
      const [removed] = db.collections.splice(idx, 1)
      // onDelete: SetNull on Book.sagaId
      for (const b of db.books) {
        if (b.sagaId === removed.id) b.sagaId = null
      }
      return removed
    },
  },

  book: {
    async findMany({ where }: { where?: Record<string, unknown> }) {
      return db.books.filter((b) => matchesWhere(b, where)).map((b) => ({ ...b }))
    },
    async findFirst({
      where,
      select,
      include,
    }: {
      where: Record<string, unknown>
      select?: Record<string, boolean>
      include?: Record<string, { where?: Record<string, unknown> } | boolean>
    }) {
      const found = db.books.find((b) => matchesWhere(b, where)) ?? null
      if (!found) return null
      const clone: Row = { ...found }
      if (include) {
        if (include.quotes) {
          const qWhere = typeof include.quotes === 'object' ? include.quotes.where : undefined
          clone.quotes = db.quotes.filter((q) => q.bookId === found.id && matchesWhere(q, qWhere))
        }
        if (include.notes) {
          const nWhere = typeof include.notes === 'object' ? include.notes.where : undefined
          clone.notes = db.notes.filter((n) => n.bookId === found.id && matchesWhere(n, nWhere))
        }
        if (include.sessions) {
          const sWhere = typeof include.sessions === 'object' ? include.sessions.where : undefined
          clone.sessions = db.sessions.filter((s) => s.bookId === found.id && matchesWhere(s, sWhere))
        }
      }
      return applySelect(clone, select)
    },
    async create({ data }: { data: Row }) {
      const now = new Date()
      const row: Row = {
        id: cuid(),
        sagaId: null,
        pages: 0,
        format: 'physical',
        description: '',
        status: 'unread',
        coverImage: '',
        fileUrl: '',
        fileSha256: null,
        fileSizeBytes: null,
        defaultBookKey: null,
        dateStarted: null,
        dateFinished: null,
        rating: 0,
        language: 'es',
        tags: '[]',
        favorite: false,
        progress: 0,
        isbn: '',
        publisher: '',
        lastCfi: null,
        lastOpenedAt: null,
        version: 1,
        serverSeq: 0,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
        ...data,
      }
      db.books.push(row)
      return { ...row }
    },
    async update({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) {
      const row = db.books.find((b) => matchesWhere(b, where))
      if (!row) throw new Error('Book not found')
      applyUpdateData(row, data)
      row.updatedAt = new Date()
      return { ...row }
    },
    async delete({ where }: { where: Record<string, unknown> }) {
      const idx = db.books.findIndex((b) => matchesWhere(b, where))
      if (idx === -1) throw new Error('Book not found')
      const [removed] = db.books.splice(idx, 1)
      // Cascade delete quotes, notes, sessions
      db.quotes = db.quotes.filter((q) => q.bookId !== removed.id)
      db.notes = db.notes.filter((n) => n.bookId !== removed.id)
      db.sessions = db.sessions.filter((s) => s.bookId !== removed.id)
      return removed
    },
  },

  quote: {
    async findMany({ where }: { where?: Record<string, unknown> }) {
      return db.quotes.filter((q) => matchesWhere(q, where)).map((q) => ({ ...q }))
    },
    async findFirst({ where }: { where: Record<string, unknown> }) {
      const found = db.quotes.find((q) => matchesWhere(q, where)) ?? null
      return found ? { ...found } : null
    },
    async create({ data }: { data: Row }) {
      const row: Row = {
        id: cuid(),
        page: null,
        favorite: false,
        imageUrl: '',
        readCount: 0,
        createdAt: new Date(),
        ...data,
      }
      db.quotes.push(row)
      return { ...row }
    },
    async update({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) {
      const row = db.quotes.find((q) => matchesWhere(q, where))
      if (!row) throw new Error('Quote not found')
      applyUpdateData(row, data)
      return { ...row }
    },
    async delete({ where }: { where: Record<string, unknown> }) {
      const idx = db.quotes.findIndex((q) => matchesWhere(q, where))
      if (idx === -1) throw new Error('Quote not found')
      return db.quotes.splice(idx, 1)[0]
    },
  },

  note: {
    async findMany({ where }: { where?: Record<string, unknown> }) {
      return db.notes.filter((n) => matchesWhere(n, where)).map((n) => ({ ...n }))
    },
    async findFirst({ where }: { where: Record<string, unknown> }) {
      const found = db.notes.find((n) => matchesWhere(n, where)) ?? null
      return found ? { ...found } : null
    },
    async create({ data }: { data: Row }) {
      const now = new Date()
      const row: Row = { id: cuid(), page: null, chapter: null, createdAt: now, updatedAt: now, ...data }
      db.notes.push(row)
      return { ...row }
    },
    async update({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) {
      const row = db.notes.find((n) => matchesWhere(n, where))
      if (!row) throw new Error('Note not found')
      applyUpdateData(row, data)
      row.updatedAt = new Date()
      return { ...row }
    },
    async delete({ where }: { where: Record<string, unknown> }) {
      const idx = db.notes.findIndex((n) => matchesWhere(n, where))
      if (idx === -1) throw new Error('Note not found')
      return db.notes.splice(idx, 1)[0]
    },
  },

  readingSession: {
    async findMany({ where }: { where?: Record<string, unknown> }) {
      return db.sessions.filter((s) => matchesWhere(s, where)).map((s) => ({ ...s }))
    },
    async findFirst({ where }: { where: Record<string, unknown> }) {
      const found = db.sessions.find((s) => matchesWhere(s, where)) ?? null
      return found ? { ...found } : null
    },
    async create({ data }: { data: Row }) {
      const row: Row = {
        id: cuid(),
        pagesRead: 0,
        durationMinutes: 0,
        durationSeconds: 0,
        startedAt: null,
        endedAt: null,
        createdAt: new Date(),
        ...data,
      }
      db.sessions.push(row)
      return { ...row }
    },
    async update({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) {
      const row = db.sessions.find((s) => matchesWhere(s, where))
      if (!row) throw new Error('ReadingSession not found')
      applyUpdateData(row, data)
      return { ...row }
    },
    async delete({ where }: { where: Record<string, unknown> }) {
      const idx = db.sessions.findIndex((s) => matchesWhere(s, where))
      if (idx === -1) throw new Error('ReadingSession not found')
      return db.sessions.splice(idx, 1)[0]
    },
  },

  loanRecord: {
    async findMany({ where }: { where?: Record<string, unknown> }) {
      return db.loans.filter((l) => matchesWhere(l, where)).map((l) => ({ ...l }))
    },
    async findFirst({ where, select }: { where: Record<string, unknown>; select?: Record<string, boolean> }) {
      const found = db.loans.find((l) => matchesWhere(l, where)) ?? null
      return applySelect(found ? { ...found } : null, select)
    },
    async create({ data }: { data: Row }) {
      const now = new Date()
      const row: Row = {
        id: cuid(),
        dueDate: null,
        returnedAt: null,
        status: 'on_loan',
        notes: '',
        createdAt: now,
        updatedAt: now,
        ...data,
      }
      db.loans.push(row)
      return { ...row }
    },
    async update({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) {
      const row = db.loans.find((l) => matchesWhere(l, where))
      if (!row) throw new Error('LoanRecord not found')
      applyUpdateData(row, data)
      row.updatedAt = new Date()
      return { ...row }
    },
    async delete({ where }: { where: Record<string, unknown> }) {
      const idx = db.loans.findIndex((l) => matchesWhere(l, where))
      if (idx === -1) throw new Error('LoanRecord not found')
      return db.loans.splice(idx, 1)[0]
    },
  },

  readingGoal: {
    async findMany({ where }: { where?: Record<string, unknown> }) {
      return db.readingGoals.filter((g) => matchesWhere(g, where)).map((g) => ({ ...g }))
    },
    async findFirst({ where }: { where: Record<string, unknown> }) {
      const found = db.readingGoals.find((g) => matchesWhere(g, where)) ?? null
      return found ? { ...found } : null
    },
    async upsert({
      where,
      create,
      update,
    }: {
      where: { usuario_scope_periodKey?: { usuario: string; scope: string; periodKey: string } }
      create: Row
      update: Record<string, unknown>
    }) {
      const key = where.usuario_scope_periodKey
      const existing = key
        ? db.readingGoals.find(
            (g) => g.usuario === key.usuario && g.scope === key.scope && g.periodKey === key.periodKey
          )
        : undefined
      if (existing) {
        applyUpdateData(existing, update)
        existing.updatedAt = new Date()
        return { ...existing }
      }
      const now = new Date()
      const row: Row = {
        id: cuid(),
        periodKey: 'default',
        targetPages: null,
        targetBooks: null,
        createdAt: now,
        updatedAt: now,
        ...create,
      }
      db.readingGoals.push(row)
      return { ...row }
    },
    async delete({ where }: { where: Record<string, unknown> }) {
      const idx = db.readingGoals.findIndex((g) => matchesWhere(g, where))
      if (idx === -1) throw new Error('ReadingGoal not found')
      return db.readingGoals.splice(idx, 1)[0]
    },
  },

  monthlyPlannedBook: {
    async findMany({ where }: { where?: Record<string, unknown> }) {
      return db.plannedBooks.filter((p) => matchesWhere(p, where)).map((p) => ({ ...p }))
    },
    async findFirst({ where }: { where: Record<string, unknown> }) {
      const found = db.plannedBooks.find((p) => matchesWhere(p, where)) ?? null
      return found ? { ...found } : null
    },
    async create({ data }: { data: Row }) {
      const row: Row = {
        id: cuid(),
        createdAt: new Date(),
        ...data,
      }
      db.plannedBooks.push(row)
      return { ...row }
    },
    async delete({ where }: { where: Record<string, unknown> }) {
      const idx = db.plannedBooks.findIndex((p) => matchesWhere(p, where))
      if (idx === -1) throw new Error('MonthlyPlannedBook not found')
      return db.plannedBooks.splice(idx, 1)[0]
    },
  },

  authRateLimit: {
    async findUnique({ where }: { where: { key: string } }) {
      const found = db.authRateLimits.find((r) => r.key === where.key) ?? null
      return found ? { ...found } : null
    },
    async upsert({
      where,
      create,
      update,
    }: {
      where: { key: string }
      create: Row
      update: Row
    }) {
      const existing = db.authRateLimits.find((r) => r.key === where.key)
      if (existing) {
        applyUpdateData(existing, update)
        existing.updatedAt = new Date()
        return { ...existing }
      }
      const now = new Date()
      const row: Row = {
        windowStart: now,
        updatedAt: now,
        ...create,
      }
      db.authRateLimits.push(row)
      return { ...row }
    },
    async update({ where, data }: { where: { key: string }; data: Record<string, unknown> }) {
      const row = db.authRateLimits.find((r) => r.key === where.key)
      if (!row) throw new Error('AuthRateLimit not found')
      applyUpdateData(row, data)
      row.updatedAt = new Date()
      return { ...row }
    },
    async deleteMany({ where }: { where?: { expiresAt?: { lte?: Date } } }) {
      if (!where || !where.expiresAt?.lte) {
        const count = db.authRateLimits.length
        db.authRateLimits = []
        return { count }
      }
      const cutoff = where.expiresAt.lte.getTime()
      const before = db.authRateLimits.length
      db.authRateLimits = db.authRateLimits.filter((r) => new Date(r.expiresAt as Date).getTime() > cutoff)
      return { count: before - db.authRateLimits.length }
    },
  },
}
