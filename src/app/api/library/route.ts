import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import { safeParseTags } from '@/lib/validation'

/**
 * GET /api/library
 *
 * Online-First consolidated library bootstrap endpoint.
 * Replaces 6 parallel HTTP requests (/api/books, /collections, /quotes, /notes, /sessions, /loans)
 * with 1 authenticated request, 1 `getSessionUser()` DB check (instead of 6), and explicit
 * Prisma `select` projections that omit internal sync columns (`version`, `serverSeq`, `deletedAt`).
 *
 * Strict multi-user isolation: every query is scoped to `user.usuario` and `deletedAt: null`.
 */
export async function GET() {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json(
        {
          success: false,
          books: [],
          collections: [],
          quotes: [],
          notes: [],
          sessions: [],
          loans: [],
        },
        { status: 401, headers: { 'Cache-Control': 'no-store, private' } }
      )
    }

    const usuario = user.usuario

    const [books, collections, quotes, notes, sessions, loans] = await Promise.all([
      prisma.book.findMany({
        where: { usuario, deletedAt: null },
        select: {
          id: true,
          title: true,
          author: true,
          sagaId: true,
          pages: true,
          format: true,
          description: true,
          status: true,
          coverImage: true,
          fileUrl: true,
          fileSha256: true,
          fileSizeBytes: true,
          defaultBookKey: true,
          dateStarted: true,
          dateFinished: true,
          rating: true,
          language: true,
          tags: true,
          favorite: true,
          progress: true,
          isbn: true,
          publisher: true,
          lastCfi: true,
          lastOpenedAt: true,
          createdAt: true,
          updatedAt: true,
          readingCycles: {
            where: { usuario },
            select: {
              id: true,
              bookId: true,
              cycleNumber: true,
              startedAt: true,
              finishedAt: true,
              rating: true,
              personalReview: true,
              createdAt: true,
              updatedAt: true,
            },
            orderBy: { cycleNumber: 'asc' },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.collection.findMany({
        where: { usuario, deletedAt: null },
        select: {
          id: true,
          name: true,
          description: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.quote.findMany({
        where: { usuario, deletedAt: null },
        select: {
          id: true,
          bookId: true,
          text: true,
          page: true,
          favorite: true,
          imageUrl: true,
          readCount: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.note.findMany({
        where: { usuario, deletedAt: null },
        select: {
          id: true,
          bookId: true,
          content: true,
          reflection: true,
          imageUrl: true,
          page: true,
          chapter: true,
          source: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.readingSession.findMany({
        where: { usuario, deletedAt: null },
        select: {
          id: true,
          bookId: true,
          cycleId: true,
          pagesRead: true,
          durationMinutes: true,
          durationSeconds: true,
          date: true,
          startedAt: true,
          endedAt: true,
        },
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      }),
      prisma.loanRecord.findMany({
        where: { usuario, deletedAt: null },
        select: {
          id: true,
          bookId: true,
          borrowerName: true,
          loanDate: true,
          dueDate: true,
          returnedAt: true,
          status: true,
          notes: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: [{ status: 'asc' }, { loanDate: 'desc' }, { createdAt: 'desc' }],
      }),
    ])

    return NextResponse.json(
      {
        success: true,
        books: books.map((b) => ({
          ...b,
          tags: safeParseTags(b.tags),
        })),
        collections,
        quotes,
        notes: notes.map((n) => ({
          id: n.id,
          bookId: n.bookId,
          text: n.content,
          reflection: n.reflection ?? null,
          imageUrl: n.imageUrl ?? '',
          page: n.page,
          chapter: n.chapter,
          source: n.source === 'reader' ? 'reader' : n.source === 'manual' ? 'manual' : null,
          createdAt: n.createdAt instanceof Date ? n.createdAt.toISOString() : n.createdAt,
          updatedAt: n.updatedAt instanceof Date ? n.updatedAt.toISOString() : n.updatedAt,
        })),
        sessions: sessions.map((s) => ({
          id: s.id,
          usuario,
          bookId: s.bookId,
          cycleId: s.cycleId ?? null,
          date: s.date,
          minutes: s.durationMinutes,
          seconds: s.durationSeconds > 0 ? s.durationSeconds : s.durationMinutes * 60,
          pagesRead: s.pagesRead,
          startedAt: s.startedAt instanceof Date ? s.startedAt.toISOString() : s.startedAt,
          endedAt: s.endedAt instanceof Date ? s.endedAt.toISOString() : s.endedAt,
        })),
        loans: loans.map((l) => ({
          id: l.id,
          usuario,
          bookId: l.bookId,
          borrowerName: l.borrowerName,
          loanDate: l.loanDate,
          dueDate: l.dueDate,
          returnedAt: l.returnedAt,
          status: l.status === 'returned' ? 'returned' : 'on_loan',
          notes: l.notes ?? '',
          createdAt: l.createdAt instanceof Date ? l.createdAt.toISOString() : l.createdAt,
          updatedAt: l.updatedAt instanceof Date ? l.updatedAt.toISOString() : l.updatedAt,
        })),
      },
      { headers: { 'Cache-Control': 'no-store, private' } }
    )
  } catch (error) {
    console.error('Error fetching library bootstrap:', error)
    return NextResponse.json(
      {
        success: false,
        books: [],
        collections: [],
        quotes: [],
        notes: [],
        sessions: [],
        loans: [],
      },
      { status: 500, headers: { 'Cache-Control': 'no-store, private' } }
    )
  }
}
