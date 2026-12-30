import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import { isNonEmptyString } from '@/lib/validation'

const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/

export async function GET(req: Request) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, plannedBooks: [] }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const monthKey = searchParams.get('monthKey')?.trim()

    const where: Record<string, unknown> = { usuario: user.usuario }
    if (monthKey && MONTH_KEY_RE.test(monthKey)) {
      where.monthKey = monthKey
    }

    const plannedBooks = await prisma.monthlyPlannedBook.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    })

    return NextResponse.json({ success: true, plannedBooks })
  } catch (error) {
    console.error('Error fetching planned books:', error)
    return NextResponse.json({ success: false, plannedBooks: [] }, { status: 500 })
  }
}

export async function POST(req: Request) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized.' }, { status: 401 })
    }

    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, message: 'Invalid request body.' }, { status: 400 })
    }

    const { bookId, monthKey } = body as Record<string, unknown>
    if (!isNonEmptyString(bookId)) {
      return NextResponse.json({ success: false, message: 'bookId is required.' }, { status: 400 })
    }
    if (typeof monthKey !== 'string' || !MONTH_KEY_RE.test(monthKey.trim())) {
      return NextResponse.json({ success: false, message: 'Valid monthKey (YYYY-MM) is required.' }, { status: 400 })
    }

    const trimmedBookId = bookId.trim()
    const trimmedMonth = monthKey.trim()

    // Ownership check on target book (IDOR protection)
    const ownedBook = await prisma.book.findFirst({
      where: { id: trimmedBookId, usuario: user.usuario },
      select: { id: true },
    })
    if (!ownedBook) {
      return NextResponse.json(
        { success: false, message: 'Book not found or access denied.' },
        { status: 403 }
      )
    }

    // Prevent duplicate entry for same user + book + month
    const existing = await prisma.monthlyPlannedBook.findFirst({
      where: { usuario: user.usuario, bookId: ownedBook.id, monthKey: trimmedMonth },
    })
    if (existing) {
      return NextResponse.json({ success: true, plannedBook: existing }, { status: 200 })
    }

    // Note: intentionally does NOT modify Book.status
    const plannedBook = await prisma.monthlyPlannedBook.create({
      data: {
        usuario: user.usuario,
        bookId: ownedBook.id,
        monthKey: trimmedMonth,
      },
    })

    return NextResponse.json({ success: true, plannedBook }, { status: 201 })
  } catch (error) {
    console.error('Error adding planned book:', error)
    return NextResponse.json({ success: false, message: 'Internal server error.' }, { status: 500 })
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized.' }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const id = searchParams.get('id')?.trim()
    const bookId = searchParams.get('bookId')?.trim()
    const monthKey = searchParams.get('monthKey')?.trim()

    const where: Record<string, unknown> = { usuario: user.usuario }
    if (id) {
      where.id = id
    } else if (bookId && monthKey && MONTH_KEY_RE.test(monthKey)) {
      where.bookId = bookId
      where.monthKey = monthKey
    } else {
      return NextResponse.json(
        { success: false, message: 'id or bookId + monthKey is required.' },
        { status: 400 }
      )
    }

    const existing = await prisma.monthlyPlannedBook.findFirst({ where })
    if (!existing) {
      return NextResponse.json({ success: false, message: 'Planned book not found.' }, { status: 404 })
    }

    await prisma.monthlyPlannedBook.delete({ where: { id: existing.id } })
    return NextResponse.json({ success: true, message: 'Removed from monthly plan.' })
  } catch (error) {
    console.error('Error deleting planned book:', error)
    return NextResponse.json({ success: false, message: 'Internal server error.' }, { status: 500 })
  }
}
