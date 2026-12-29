import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import { asOptionalString, isNonEmptyString, safeParseTags } from '@/lib/validation'

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized.' }, { status: 401 })
    }

    const { id } = await params
    const existing = await prisma.collection.findFirst({
      where: { id, usuario: user.usuario },
    })

    if (!existing) {
      return NextResponse.json({ success: false, message: 'Collection not found.' }, { status: 404 })
    }

    const rawBooks = await prisma.book.findMany({
      where: { sagaId: existing.id, usuario: user.usuario },
      orderBy: { createdAt: 'desc' },
    })

    const books = rawBooks.map((b) => ({
      ...b,
      tags: safeParseTags(b.tags),
    }))

    return NextResponse.json({
      success: true,
      collection: {
        id: existing.id,
        name: existing.name,
        createdAt: existing.createdAt,
        usuario: existing.usuario,
      },
      books,
    })
  } catch (error) {
    console.error('Error fetching collection detail:', error)
    return NextResponse.json({ success: false, message: 'Internal server error.' }, { status: 500 })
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
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, message: 'Invalid request body.' }, { status: 400 })
    }

    const existing = await prisma.collection.findFirst({
      where: { id, usuario: user.usuario },
    })

    if (!existing) {
      return NextResponse.json({ success: false, message: 'Collection not found.' }, { status: 404 })
    }

    const payload = body as Record<string, unknown>
    let nextName = existing.name
    if (payload.name !== undefined) {
      if (!isNonEmptyString(payload.name)) {
        return NextResponse.json({ success: false, message: 'Collection name cannot be empty.' }, { status: 400 })
      }
      nextName = payload.name.trim().slice(0, 150)
    }

    const nextDescription =
      payload.description !== undefined
        ? asOptionalString(payload.description, 1000) ?? ''
        : existing.description

    const updated = await prisma.collection.update({
      where: { id },
      data: {
        name: nextName,
        description: nextDescription,
      },
    })

    return NextResponse.json({ success: true, collection: updated })
  } catch (error) {
    console.error('Error updating collection:', error)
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
    const existing = await prisma.collection.findFirst({
      where: { id, usuario: user.usuario },
    })

    if (!existing) {
      return NextResponse.json({ success: false, message: 'Collection not found.' }, { status: 404 })
    }

    await prisma.collection.delete({
      where: { id },
    })

    return NextResponse.json({ success: true, message: 'Collection deleted successfully.' })
  } catch (error) {
    console.error('Error deleting collection:', error)
    return NextResponse.json({ success: false, message: 'Internal server error.' }, { status: 500 })
  }
}
