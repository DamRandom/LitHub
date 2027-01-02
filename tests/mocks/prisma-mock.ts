import crypto from 'node:crypto'

type Row = Record<string, unknown>

interface InMemoryDB {
  users: Row[]
  collections: Row[]
  books: Row[]
  quotes: Row[]
  notes: Row[]
  highlights: Row[]
  sessions: Row[]
  readingCycles: Row[]
  loans: Row[]
  readingGoals: Row[]
  plannedBooks: Row[]
  userPreferences: Row[]
  idempotencyRecords: Row[]
  authRateLimits: Row[]
}

const db: InMemoryDB = {
  users: [],
  collections: [],
  books: [],
  quotes: [],
  notes: [],
  highlights: [],
  sessions: [],
  readingCycles: [],
  loans: [],
  readingGoals: [],
  plannedBooks: [],
  userPreferences: [],
  idempotencyRecords: [],
  authRateLimits: [],
}

export function __resetMockDb() {
  db.users = []
  db.collections = []
  db.books = []
  db.quotes = []
  db.notes = []
  db.highlights = []
  db.sessions = []
  db.readingCycles = []
  db.loans = []
  db.readingGoals = []
  db.plannedBooks = []
  db.userPreferences = []
  db.idempotencyRecords = []
  db.authRateLimits = []
}

let mockTxFailureHook: (() => void) | null = null
let txChain: Promise<unknown> = Promise.resolve()
export function __setMockTxFailureHook(fn: (() => void) | null) {
  mockTxFailureHook = fn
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

const prismaModels = {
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
    async findMany({ where, select }: { where?: Record<string, unknown>; select?: Record<string, boolean> }) {
      return db.collections
        .filter((c) => matchesWhere(c, where))
        .map((c) => applySelect({ ...c }, select)!)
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
    async deleteMany({ where }: { where?: Record<string, unknown> }) {
      const before = db.collections.length
      db.collections = db.collections.filter((c) => !matchesWhere(c, where))
      return { count: before - db.collections.length }
    },
  },

  book: {
    async findMany({
      where,
      include,
      select,
    }: {
      where?: Record<string, unknown>
      include?: Record<string, { where?: Record<string, unknown> } | boolean>
      select?: Record<string, unknown>
    }) {
      return db.books
        .filter((b) => matchesWhere(b, where))
        .map((b) => {
          const clone: Row = { ...b }
          const rcSpec = include?.readingCycles ?? (select?.readingCycles as { where?: Record<string, unknown> } | boolean | undefined)
          if (rcSpec) {
            const rcWhere = typeof rcSpec === 'object' ? rcSpec.where : undefined
            clone.readingCycles = db.readingCycles.filter(
              (rc) => rc.bookId === b.id && matchesWhere(rc, rcWhere)
            )
          }
          if (select) {
            const out: Row = {}
            for (const [k, v] of Object.entries(select)) {
              if (v) out[k] = clone[k]
            }
            return out
          }
          return clone
        })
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
        if (include.readingCycles) {
          const rcWhere =
            typeof include.readingCycles === 'object' ? include.readingCycles.where : undefined
          clone.readingCycles = db.readingCycles.filter(
            (rc) => rc.bookId === found.id && matchesWhere(rc, rcWhere)
          )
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
    async update({
      where,
      data,
      include,
    }: {
      where: Record<string, unknown>
      data: Record<string, unknown>
      include?: Record<string, { where?: Record<string, unknown> } | boolean>
    }) {
      const row = db.books.find((b) => matchesWhere(b, where))
      if (!row) throw new Error('Book not found')
      applyUpdateData(row, data)
      row.updatedAt = new Date()
      const clone: Row = { ...row }
      if (include?.readingCycles) {
        const rcWhere =
          typeof include.readingCycles === 'object' ? include.readingCycles.where : undefined
        clone.readingCycles = db.readingCycles.filter(
          (rc) => rc.bookId === row.id && matchesWhere(rc, rcWhere)
        )
      }
      return clone
    },
    async delete({ where }: { where: Record<string, unknown> }) {
      const idx = db.books.findIndex((b) => matchesWhere(b, where))
      if (idx === -1) throw new Error('Book not found')
      const [removed] = db.books.splice(idx, 1)
      // Cascade delete quotes, notes, sessions, readingCycles
      db.quotes = db.quotes.filter((q) => q.bookId !== removed.id)
      db.notes = db.notes.filter((n) => n.bookId !== removed.id)
      db.sessions = db.sessions.filter((s) => s.bookId !== removed.id)
      db.readingCycles = db.readingCycles.filter((rc) => rc.bookId !== removed.id)
      return removed
    },
    async deleteMany({ where }: { where?: Record<string, unknown> }) {
      const before = db.books.length
      db.books = db.books.filter((b) => !matchesWhere(b, where))
      return { count: before - db.books.length }
    },
  },

  readingCycle: {
    async findMany({ where, select }: { where?: Record<string, unknown>; select?: Record<string, boolean> }) {
      return db.readingCycles
        .filter((rc) => matchesWhere(rc, where))
        .map((rc) => applySelect({ ...rc }, select)!)
    },
    async findFirst({
      where,
      select,
      orderBy,
    }: {
      where?: Record<string, unknown>
      select?: Record<string, boolean>
      orderBy?: Record<string, 'asc' | 'desc'>
    }) {
      const list = db.readingCycles.filter((rc) => matchesWhere(rc, where))
      if (orderBy && 'cycleNumber' in orderBy) {
        list.sort((a, b) =>
          orderBy.cycleNumber === 'desc'
            ? Number(b.cycleNumber) - Number(a.cycleNumber)
            : Number(a.cycleNumber) - Number(b.cycleNumber)
        )
      }
      const found = list[0] ?? null
      return applySelect(found ? { ...found } : null, select)
    },
    async create({ data }: { data: Row }) {
      const duplicate = db.readingCycles.find(
        (rc) => rc.bookId === data.bookId && rc.cycleNumber === (data.cycleNumber ?? 1)
      )
      if (duplicate) {
        throw new Error('Unique constraint failed on ReadingCycle (bookId, cycleNumber)')
      }
      const now = new Date()
      const row: Row = {
        id: cuid(),
        cycleNumber: 1,
        startedAt: null,
        finishedAt: null,
        rating: null,
        personalReview: null,
        createdAt: now,
        updatedAt: now,
        ...data,
      }
      db.readingCycles.push(row)
      return { ...row }
    },
    async update({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) {
      const row = db.readingCycles.find((rc) => matchesWhere(rc, where))
      if (!row) throw new Error('ReadingCycle not found')
      applyUpdateData(row, data)
      row.updatedAt = new Date()
      return { ...row }
    },
    async deleteMany({ where }: { where?: Record<string, unknown> }) {
      const before = db.readingCycles.length
      db.readingCycles = db.readingCycles.filter((rc) => !matchesWhere(rc, where))
      return { count: before - db.readingCycles.length }
    },
  },

  quote: {
    async findMany({ where, select }: { where?: Record<string, unknown>; select?: Record<string, boolean> }) {
      return db.quotes
        .filter((q) => matchesWhere(q, where))
        .map((q) => applySelect({ ...q }, select)!)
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
        version: 1,
        serverSeq: 0,
        deletedAt: null,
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
    async deleteMany({ where }: { where?: Record<string, unknown> }) {
      const before = db.quotes.length
      db.quotes = db.quotes.filter((q) => !matchesWhere(q, where))
      return { count: before - db.quotes.length }
    },
  },

  note: {
    async findMany({ where, select }: { where?: Record<string, unknown>; select?: Record<string, boolean> }) {
      return db.notes
        .filter((n) => matchesWhere(n, where))
        .map((n) => applySelect({ ...n }, select)!)
    },
    async findFirst({ where }: { where: Record<string, unknown> }) {
      const found = db.notes.find((n) => matchesWhere(n, where)) ?? null
      return found ? { ...found } : null
    },
    async create({ data }: { data: Row }) {
      const now = new Date()
      const row: Row = {
        id: cuid(),
        reflection: null,
        imageUrl: '',
        page: null,
        chapter: null,
        source: null,
        version: 1,
        serverSeq: 0,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
        ...data,
      }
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
    async deleteMany({ where }: { where?: Record<string, unknown> }) {
      const before = db.notes.length
      db.notes = db.notes.filter((n) => !matchesWhere(n, where))
      return { count: before - db.notes.length }
    },
  },

  highlight: {
    async findMany({ where }: { where?: Record<string, unknown> }) {
      return db.highlights.filter((h) => matchesWhere(h, where)).map((h) => ({ ...h }))
    },
    async create({ data }: { data: Row }) {
      const now = new Date()
      const row: Row = {
        id: cuid(),
        color: 'amber',
        note: '',
        version: 1,
        serverSeq: 0,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
        ...data,
      }
      db.highlights.push(row)
      return { ...row }
    },
    async deleteMany({ where }: { where?: Record<string, unknown> }) {
      const before = db.highlights.length
      db.highlights = db.highlights.filter((h) => !matchesWhere(h, where))
      return { count: before - db.highlights.length }
    },
  },

  readingSession: {
    async findMany({ where, select }: { where?: Record<string, unknown>; select?: Record<string, boolean> }) {
      return db.sessions
        .filter((s) => matchesWhere(s, where))
        .map((s) => applySelect({ ...s }, select)!)
    },
    async findFirst({ where }: { where: Record<string, unknown> }) {
      const found = db.sessions.find((s) => matchesWhere(s, where)) ?? null
      return found ? { ...found } : null
    },
    async create({ data }: { data: Row }) {
      const row: Row = {
        id: cuid(),
        cycleId: null,
        clientSessionKey: null,
        pagesRead: 0,
        durationMinutes: 0,
        durationSeconds: 0,
        startedAt: null,
        endedAt: null,
        version: 1,
        serverSeq: 0,
        deletedAt: null,
        createdAt: new Date(),
        ...data,
      }
      if (row.clientSessionKey !== null && row.clientSessionKey !== undefined) {
        const dup = db.sessions.find(
          (s) => s.usuario === row.usuario && s.clientSessionKey === row.clientSessionKey
        )
        if (dup) {
          const err = new Error('Unique constraint failed on (usuario, clientSessionKey)') as Error & { code?: string }
          err.code = 'P2002'
          throw err
        }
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
    async deleteMany({ where }: { where?: Record<string, unknown> }) {
      const before = db.sessions.length
      db.sessions = db.sessions.filter((s) => !matchesWhere(s, where))
      return { count: before - db.sessions.length }
    },
  },

  loanRecord: {
    async findMany({ where, select }: { where?: Record<string, unknown>; select?: Record<string, boolean> }) {
      return db.loans
        .filter((l) => matchesWhere(l, where))
        .map((l) => applySelect({ ...l }, select)!)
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
        version: 1,
        serverSeq: 0,
        deletedAt: null,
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
    async deleteMany({ where }: { where?: Record<string, unknown> }) {
      const before = db.loans.length
      db.loans = db.loans.filter((l) => !matchesWhere(l, where))
      return { count: before - db.loans.length }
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
    async deleteMany({ where }: { where?: Record<string, unknown> }) {
      const before = db.readingGoals.length
      db.readingGoals = db.readingGoals.filter((g) => !matchesWhere(g, where))
      return { count: before - db.readingGoals.length }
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
    async deleteMany({ where }: { where?: Record<string, unknown> }) {
      const before = db.plannedBooks.length
      db.plannedBooks = db.plannedBooks.filter((p) => !matchesWhere(p, where))
      return { count: before - db.plannedBooks.length }
    },
  },

  userPreferences: {
    async findMany({ where }: { where?: Record<string, unknown> }) {
      return db.userPreferences.filter((p) => matchesWhere(p, where)).map((p) => ({ ...p }))
    },
    async create({ data }: { data: Row }) {
      const row: Row = { theme: 'light', fontSize: 100, updatedAt: new Date(), ...data }
      db.userPreferences.push(row)
      return { ...row }
    },
    async deleteMany({ where }: { where?: Record<string, unknown> }) {
      const before = db.userPreferences.length
      db.userPreferences = db.userPreferences.filter((p) => !matchesWhere(p, where))
      return { count: before - db.userPreferences.length }
    },
  },

  idempotencyRecord: {
    async findMany({ where }: { where?: Record<string, unknown> }) {
      return db.idempotencyRecords.filter((r) => matchesWhere(r, where)).map((r) => ({ ...r }))
    },
    async create({ data }: { data: Row }) {
      const row: Row = { id: cuid(), createdAt: new Date(), ...data }
      db.idempotencyRecords.push(row)
      return { ...row }
    },
    async deleteMany({ where }: { where?: Record<string, unknown> }) {
      const before = db.idempotencyRecords.length
      db.idempotencyRecords = db.idempotencyRecords.filter((r) => !matchesWhere(r, where))
      return { count: before - db.idempotencyRecords.length }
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

export const prisma = {
  ...prismaModels,
  async $transaction<T>(fn: (tx: typeof prismaModels) => Promise<T>): Promise<T> {
    const run = txChain.then(async () => {
      const snapshot = structuredClone(db)
      try {
        const res = await fn(prismaModels)
        if (mockTxFailureHook) {
          const hook = mockTxFailureHook
          mockTxFailureHook = null
          hook()
        }
        return res
      } catch (err) {
        Object.assign(db, snapshot)
        throw err
      }
    })
    txChain = run.catch(() => {})
    return run
  },
}
