import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import {
  asOptionalString,
  isNonEmptyString,
  isValidIsoDateString,
} from '@/lib/validation'

const VALID_LOAN_STATUSES = ['on_loan', 'returned'] as const

function serializeLoan(l: {
  id: string
  bookId: string
  borrowerName: string
  loanDate: string
  dueDate: string | null
  returnedAt: string | null
  status: string
  notes: string | null
  usuario: string
  createdAt: Date
  updatedAt: Date
}) {
  return {
    id: l.id,
    usuario: l.usuario,
    bookId: l.bookId,
    borrowerName: l.borrowerName,
    loanDate: l.loanDate,
    dueDate: l.dueDate,
    returnedAt: l.returnedAt,
    status: l.status === 'returned' ? 'returned' : 'on_loan',
    notes: l.notes ?? '',
    createdAt: l.createdAt.toISOString(),
    updatedAt: l.updatedAt.toISOString(),
  }
}

export async function GET(req: Request) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, loans: [] }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const status = searchParams.get('status')?.trim()
    const bookId = searchParams.get('bookId')?.trim()

    const where: { usuario: string; status?: string; bookId?: string } = {
      usuario: user.usuario,
    }
    if (status && (VALID_LOAN_STATUSES as readonly string[]).includes(status)) {
      where.status = status
    }
    if (bookId) {
      where.bookId = bookId
    }

    const loans = await prisma.loanRecord.findMany({
      where,
      orderBy: [{ status: 'asc' }, { loanDate: 'desc' }, { createdAt: 'desc' }],
    })

    return NextResponse.json({
      success: true,
      loans: loans.map(serializeLoan),
    })
  } catch (error) {
    console.error('Error fetching loans:', error)
    return NextResponse.json({ success: false, loans: [] }, { status: 500 })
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

    const { bookId, borrowerName, loanDate, dueDate, returnedAt, status, notes } = body as Record<
      string,
      unknown
    >

    if (!isNonEmptyString(bookId)) {
      return NextResponse.json({ success: false, message: 'Book is required.' }, { status: 400 })
    }

    if (!isNonEmptyString(borrowerName)) {
      return NextResponse.json({ success: false, message: 'Borrower name is required.' }, { status: 400 })
    }

    // Ownership check on bookId (IDOR protection)
    const ownedBook = await prisma.book.findFirst({
      where: { id: bookId.trim(), usuario: user.usuario },
      select: { id: true },
    })
    if (!ownedBook) {
      return NextResponse.json(
        { success: false, message: 'Book not found or access denied.' },
        { status: 403 }
      )
    }

    const finalStatus =
      status === undefined || status === ''
        ? 'on_loan'
        : typeof status === 'string' && (VALID_LOAN_STATUSES as readonly string[]).includes(status)
        ? status
        : null
    if (!finalStatus) {
      return NextResponse.json({ success: false, message: 'Invalid loan status.' }, { status: 400 })
    }

    let finalLoanDate: string
    if (loanDate === undefined || loanDate === null || loanDate === '') {
      finalLoanDate = new Date().toISOString().slice(0, 10)
    } else if (typeof loanDate === 'string' && isValidIsoDateString(loanDate.trim())) {
      finalLoanDate = loanDate.trim().slice(0, 10)
    } else {
      return NextResponse.json({ success: false, message: 'Invalid loan date.' }, { status: 400 })
    }

    let finalDueDate: string | null = null
    if (dueDate !== undefined && dueDate !== null && dueDate !== '') {
      if (typeof dueDate !== 'string' || !isValidIsoDateString(dueDate.trim())) {
        return NextResponse.json({ success: false, message: 'Invalid estimated return date.' }, { status: 400 })
      }
      finalDueDate = dueDate.trim().slice(0, 10)
      if (finalDueDate < finalLoanDate) {
        return NextResponse.json(
          { success: false, message: 'Estimated return date cannot be before the loan date.' },
          { status: 400 }
        )
      }
    }

    let finalReturnedAt: string | null = null
    if (returnedAt !== undefined && returnedAt !== null && returnedAt !== '') {
      if (typeof returnedAt !== 'string' || !isValidIsoDateString(returnedAt.trim())) {
        return NextResponse.json({ success: false, message: 'Invalid return date.' }, { status: 400 })
      }
      finalReturnedAt = returnedAt.trim().slice(0, 10)
    } else if (finalStatus === 'returned') {
      finalReturnedAt = new Date().toISOString().slice(0, 10)
    }

    // Prevent two simultaneous active loans for the same book
    if (finalStatus === 'on_loan') {
      const activeDuplicate = await prisma.loanRecord.findFirst({
        where: {
          bookId: ownedBook.id,
          usuario: user.usuario,
          status: 'on_loan',
        },
        select: { id: true },
      })
      if (activeDuplicate) {
        return NextResponse.json(
          { success: false, message: 'This book already has an active loan.' },
          { status: 409 }
        )
      }
    }

    const cleanNotes = asOptionalString(notes, 1000) ?? ''

    const created = await prisma.loanRecord.create({
      data: {
        bookId: ownedBook.id,
        borrowerName: borrowerName.trim().slice(0, 120),
        loanDate: finalLoanDate,
        dueDate: finalDueDate,
        returnedAt: finalReturnedAt,
        status: finalStatus,
        notes: cleanNotes,
        usuario: user.usuario,
      },
    })

    return NextResponse.json(
      { success: true, loan: serializeLoan(created) },
      { status: 201 }
    )
  } catch (error) {
    console.error('Error creating loan record:', error)
    return NextResponse.json({ success: false, message: 'Internal server error.' }, { status: 500 })
  }
}
