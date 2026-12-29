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

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized.' }, { status: 401 })
    }

    const { id } = await params
    const existing = await prisma.loanRecord.findFirst({
      where: { id, usuario: user.usuario },
    })
    if (!existing) {
      return NextResponse.json({ success: false, message: 'Loan record not found.' }, { status: 404 })
    }

    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, message: 'Invalid request body.' }, { status: 400 })
    }

    const payload = body as Record<string, unknown>
    const updateData: Record<string, unknown> = {}

    let nextBookId = existing.bookId
    if (payload.bookId !== undefined) {
      if (!isNonEmptyString(payload.bookId)) {
        return NextResponse.json({ success: false, message: 'Invalid bookId.' }, { status: 400 })
      }
      const ownedBook = await prisma.book.findFirst({
        where: { id: payload.bookId.trim(), usuario: user.usuario },
        select: { id: true },
      })
      if (!ownedBook) {
        return NextResponse.json(
          { success: false, message: 'Book not found or access denied.' },
          { status: 403 }
        )
      }
      nextBookId = ownedBook.id
      updateData.bookId = nextBookId
    }

    if (payload.borrowerName !== undefined) {
      if (!isNonEmptyString(payload.borrowerName)) {
        return NextResponse.json({ success: false, message: 'Borrower name cannot be empty.' }, { status: 400 })
      }
      updateData.borrowerName = payload.borrowerName.trim().slice(0, 120)
    }

    let nextLoanDate = existing.loanDate
    if (payload.loanDate !== undefined) {
      if (typeof payload.loanDate !== 'string' || !isValidIsoDateString(payload.loanDate.trim())) {
        return NextResponse.json({ success: false, message: 'Invalid loan date.' }, { status: 400 })
      }
      nextLoanDate = payload.loanDate.trim().slice(0, 10)
      updateData.loanDate = nextLoanDate
    }

    let nextDueDate = existing.dueDate
    if (payload.dueDate !== undefined) {
      if (payload.dueDate === null || payload.dueDate === '') {
        nextDueDate = null
        updateData.dueDate = null
      } else if (typeof payload.dueDate === 'string' && isValidIsoDateString(payload.dueDate.trim())) {
        nextDueDate = payload.dueDate.trim().slice(0, 10)
        updateData.dueDate = nextDueDate
      } else {
        return NextResponse.json({ success: false, message: 'Invalid estimated return date.' }, { status: 400 })
      }
    }

    if (nextDueDate && nextDueDate < nextLoanDate) {
      return NextResponse.json(
        { success: false, message: 'Estimated return date cannot be before the loan date.' },
        { status: 400 }
      )
    }

    let nextStatus = existing.status
    if (payload.status !== undefined) {
      if (typeof payload.status !== 'string' || !(VALID_LOAN_STATUSES as readonly string[]).includes(payload.status)) {
        return NextResponse.json({ success: false, message: 'Invalid loan status.' }, { status: 400 })
      }
      nextStatus = payload.status
      updateData.status = nextStatus
    }

    if (payload.returnedAt !== undefined) {
      if (payload.returnedAt === null || payload.returnedAt === '') {
        updateData.returnedAt = null
      } else if (typeof payload.returnedAt === 'string' && isValidIsoDateString(payload.returnedAt.trim())) {
        updateData.returnedAt = payload.returnedAt.trim().slice(0, 10)
      } else {
        return NextResponse.json({ success: false, message: 'Invalid return date.' }, { status: 400 })
      }
    } else if (nextStatus === 'returned' && !existing.returnedAt) {
      updateData.returnedAt = new Date().toISOString().slice(0, 10)
    } else if (nextStatus === 'on_loan' && existing.status === 'returned') {
      updateData.returnedAt = null
    }

    if (payload.notes !== undefined) {
      updateData.notes = asOptionalString(payload.notes, 1000) ?? ''
    }

    // Prevent two simultaneous active loans for the same book
    if (nextStatus === 'on_loan') {
      const otherActive = await prisma.loanRecord.findMany({
        where: {
          bookId: nextBookId,
          usuario: user.usuario,
          status: 'on_loan',
        },
      })
      if (otherActive.some((l) => l.id !== id)) {
        return NextResponse.json(
          { success: false, message: 'This book already has an active loan.' },
          { status: 409 }
        )
      }
    }

    const updated = await prisma.loanRecord.update({
      where: { id },
      data: updateData,
    })

    return NextResponse.json({
      success: true,
      loan: serializeLoan(updated),
    })
  } catch (error) {
    console.error('Error updating loan record:', error)
    return NextResponse.json({ success: false, message: 'Internal server error.' }, { status: 500 })
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized.' }, { status: 401 })
    }

    const { id } = await params
    const existing = await prisma.loanRecord.findFirst({
      where: { id, usuario: user.usuario },
      select: { id: true },
    })
    if (!existing) {
      return NextResponse.json({ success: false, message: 'Loan record not found.' }, { status: 404 })
    }

    await prisma.loanRecord.delete({ where: { id } })
    return NextResponse.json({ success: true, message: 'Loan record deleted.' })
  } catch (error) {
    console.error('Error deleting loan record:', error)
    return NextResponse.json({ success: false, message: 'Internal server error.' }, { status: 500 })
  }
}
