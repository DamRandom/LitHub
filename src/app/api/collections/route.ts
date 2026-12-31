import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import { asOptionalString, isNonEmptyString } from '@/lib/validation'

export async function GET() {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, collections: [] }, { status: 401 })
    }

    const collections = await prisma.collection.findMany({
      where: { usuario: user.usuario, deletedAt: null },
      select: {
        id: true,
        name: true,
        description: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: 'desc' },
    })

    return NextResponse.json({ success: true, collections })
  } catch (error) {
    console.error('Error fetching collections:', error)
    return NextResponse.json({ success: false, collections: [] }, { status: 500 })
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

    const { name, description } = body as Record<string, unknown>

    if (!isNonEmptyString(name)) {
      return NextResponse.json({ success: false, message: 'Name is required.' }, { status: 400 })
    }

    const newCol = await prisma.collection.create({
      data: {
        name: name.trim().slice(0, 150),
        description: asOptionalString(description, 1000) ?? '',
        usuario: user.usuario,
      },
    })

    return NextResponse.json({ success: true, collection: newCol }, { status: 201 })
  } catch (error) {
    console.error('Error creating collection:', error)
    return NextResponse.json({ success: false, message: 'Internal server error.' }, { status: 500 })
  }
}
