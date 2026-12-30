import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import { parseBoundedInt } from '@/lib/validation'

const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/

export async function GET(req: Request) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, goals: [] }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const scope = searchParams.get('scope')?.trim()
    const periodKey = searchParams.get('periodKey')?.trim()

    const where: Record<string, unknown> = { usuario: user.usuario }
    if (scope === 'daily' || scope === 'monthly') {
      where.scope = scope
    }
    if (periodKey) {
      where.periodKey = periodKey
    }

    const goals = await prisma.readingGoal.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
    })

    return NextResponse.json({ success: true, goals })
  } catch (error) {
    console.error('Error fetching reading goals:', error)
    return NextResponse.json({ success: false, goals: [] }, { status: 500 })
  }
}

export async function PUT(req: Request) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized.' }, { status: 401 })
    }

    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, message: 'Invalid request body.' }, { status: 400 })
    }

    const { scope, periodKey, targetPages, targetBooks } = body as Record<string, unknown>
    if (scope !== 'daily' && scope !== 'monthly') {
      return NextResponse.json({ success: false, message: 'scope must be daily or monthly.' }, { status: 400 })
    }

    const normalizedPeriodKey =
      scope === 'daily'
        ? 'default'
        : typeof periodKey === 'string' && MONTH_KEY_RE.test(periodKey.trim())
        ? periodKey.trim()
        : null

    if (!normalizedPeriodKey) {
      return NextResponse.json(
        { success: false, message: 'Monthly goals require a valid periodKey (YYYY-MM).' },
        { status: 400 }
      )
    }

    let finalPages: number | null = null
    if (targetPages !== undefined && targetPages !== null && targetPages !== '') {
      const parsed = parseBoundedInt(targetPages, 1, 100000)
      if (!parsed.valid) {
        return NextResponse.json(
          { success: false, message: 'targetPages must be an integer between 1 and 100000.' },
          { status: 400 }
        )
      }
      finalPages = parsed.value
    }

    let finalBooks: number | null = null
    if (targetBooks !== undefined && targetBooks !== null && targetBooks !== '') {
      const parsed = parseBoundedInt(targetBooks, 1, 1000)
      if (!parsed.valid) {
        return NextResponse.json(
          { success: false, message: 'targetBooks must be an integer between 1 and 1000.' },
          { status: 400 }
        )
      }
      finalBooks = parsed.value
    }

    if (finalPages === null && finalBooks === null) {
      return NextResponse.json(
        { success: false, message: 'At least one target (pages or books) is required.' },
        { status: 400 }
      )
    }

    const goal = await prisma.readingGoal.upsert({
      where: {
        usuario_scope_periodKey: {
          usuario: user.usuario,
          scope,
          periodKey: normalizedPeriodKey,
        },
      },
      create: {
        usuario: user.usuario,
        scope,
        periodKey: normalizedPeriodKey,
        targetPages: finalPages,
        targetBooks: scope === 'daily' ? null : finalBooks,
      },
      update: {
        targetPages: finalPages,
        targetBooks: scope === 'daily' ? null : finalBooks,
      },
    })

    return NextResponse.json({ success: true, goal })
  } catch (error) {
    console.error('Error saving reading goal:', error)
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
    const scope = searchParams.get('scope')?.trim()
    const periodKey = searchParams.get('periodKey')?.trim()

    const where: Record<string, unknown> = { usuario: user.usuario }
    if (id) {
      where.id = id
    } else if ((scope === 'daily' || scope === 'monthly') && periodKey) {
      where.scope = scope
      where.periodKey = periodKey
    } else {
      return NextResponse.json(
        { success: false, message: 'Goal id or scope + periodKey is required.' },
        { status: 400 }
      )
    }

    const existing = await prisma.readingGoal.findFirst({ where })
    if (!existing) {
      return NextResponse.json({ success: false, message: 'Goal not found.' }, { status: 404 })
    }

    await prisma.readingGoal.delete({ where: { id: existing.id } })
    return NextResponse.json({ success: true, message: 'Goal deleted.' })
  } catch (error) {
    console.error('Error deleting reading goal:', error)
    return NextResponse.json({ success: false, message: 'Internal server error.' }, { status: 500 })
  }
}
