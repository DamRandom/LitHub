import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { hashPassword, signToken, AUTH_COOKIE_NAME } from '@/lib/auth-jwt'
import { checkRateLimit, getClientIp } from '@/lib/rate-limit'
import {
  asOptionalString,
  parseBoundedInt,
  validatePasswordForNewOrChange,
} from '@/lib/validation'
import { cookies } from 'next/headers'
import { seedUserSampleBooks } from '@/lib/sample-books'

const REGISTER_RATE_LIMIT = 5
const REGISTER_WINDOW_MS = 15 * 60 * 1000 // 15 minutes
const ALLOWED_SEXOS = ['Male', 'Female', 'Other', 'Prefer not to say', 'Masculino', 'Femenino', 'Otro', 'Prefiero no decir']

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req)
    const rate = await checkRateLimit(`auth:register:${ip}`, REGISTER_RATE_LIMIT, REGISTER_WINDOW_MS)
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, message: 'Too many registration attempts. Please try again later.' },
        {
          status: 429,
          headers: { 'Retry-After': String(rate.retryAfterSeconds) },
        }
      )
    }

    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, message: 'Invalid request body.' },
        { status: 400 }
      )
    }

    const { usuario, nombre, apellido, password, edad, sexo } = body as Record<string, unknown>

    const cleanUsername = typeof usuario === 'string' ? usuario.trim() : ''
    if (!cleanUsername || cleanUsername.length < 3 || cleanUsername.length > 32) {
      return NextResponse.json(
        { success: false, message: 'Username must be between 3 and 32 characters.' },
        { status: 400 }
      )
    }

    if (!/^[a-zA-Z0-9_.-]+$/.test(cleanUsername)) {
      return NextResponse.json(
        { success: false, message: 'Username can only contain letters, numbers, hyphens, and dots.' },
        { status: 400 }
      )
    }

    const cleanNombre = asOptionalString(nombre, 100)
    const cleanApellido = asOptionalString(apellido, 100)
    if (!cleanNombre || !cleanApellido) {
      return NextResponse.json(
        { success: false, message: 'First name and last name are required.' },
        { status: 400 }
      )
    }

    const passwordCheck = validatePasswordForNewOrChange(password)
    if (!passwordCheck.valid) {
      return NextResponse.json(
        { success: false, message: passwordCheck.message },
        { status: 400 }
      )
    }

    const parsedAge = parseBoundedInt(edad, 1, 120)
    if (!parsedAge.valid) {
      return NextResponse.json(
        { success: false, message: 'Age must be a valid integer between 1 and 120.' },
        { status: 400 }
      )
    }

    const cleanSexo =
      typeof sexo === 'string' && ALLOWED_SEXOS.includes(sexo) ? sexo : 'Male'

    // Check if user already exists (case-insensitive check to prevent confusing duplicates)
    const existing = await prisma.user.findFirst({
      where: {
        usuario: {
          equals: cleanUsername,
          mode: 'insensitive',
        },
      },
      select: { usuario: true },
    })

    if (existing) {
      return NextResponse.json(
        { success: false, message: 'Username is not available.' },
        { status: 409 }
      )
    }

    const passwordHash = await hashPassword(password as string)

    const newUser = await prisma.user.create({
      data: {
        usuario: cleanUsername,
        nombre: cleanNombre,
        apellido: cleanApellido,
        passwordHash,
        edad: parsedAge.value,
        sexo: cleanSexo,
        rol: 'user',
      },
      select: {
        usuario: true,
        nombre: true,
        apellido: true,
        edad: true,
        sexo: true,
        rol: true,
        bio: true,
        avatar: true,
        tokenVersion: true,
        createdAt: true,
      },
    })

    // Seed sample books so new user starts with Blood and Moonlight books
    await seedUserSampleBooks(prisma, newUser.usuario)

    const token = signToken({
      usuario: newUser.usuario,
      nombre: newUser.nombre,
      rol: newUser.rol,
      tokenVersion: newUser.tokenVersion,
    })

    const cookieStore = await cookies()
    cookieStore.set(AUTH_COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 30, // 30 days
    })

    const safeUser = {
      usuario: newUser.usuario,
      nombre: newUser.nombre,
      apellido: newUser.apellido,
      edad: newUser.edad,
      sexo: newUser.sexo,
      rol: newUser.rol,
      bio: newUser.bio,
      avatar: newUser.avatar,
      createdAt: newUser.createdAt,
    }

    return NextResponse.json(
      {
        success: true,
        message: 'Account created and registered successfully.',
        user: safeUser,
      },
      { status: 201 }
    )
  } catch (error) {
    console.error('Register error:', error)
    return NextResponse.json(
      { success: false, message: 'Internal server error while registering user.' },
      { status: 500 }
    )
  }
}
