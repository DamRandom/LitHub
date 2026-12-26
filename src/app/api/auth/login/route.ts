import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import {
  comparePassword,
  signToken,
  AUTH_COOKIE_NAME,
  DUMMY_PASSWORD_HASH,
} from '@/lib/auth-jwt'
import { checkRateLimit, getClientIp } from '@/lib/rate-limit'
import { cookies } from 'next/headers'

const LOGIN_RATE_LIMIT = 10
const LOGIN_WINDOW_MS = 15 * 60 * 1000 // 15 minutes

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req)
    const rate = await checkRateLimit(`auth:login:${ip}`, LOGIN_RATE_LIMIT, LOGIN_WINDOW_MS)
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, message: 'Too many login attempts. Please try again later.' },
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

    const { usuario, password } = body as { usuario?: unknown; password?: unknown }
    const cleanUsername = typeof usuario === 'string' ? usuario.trim() : ''

    if (!cleanUsername || typeof password !== 'string' || !password) {
      return NextResponse.json(
        { success: false, message: 'Username and password are required.' },
        { status: 400 }
      )
    }

    const user = await prisma.user.findUnique({
      where: { usuario: cleanUsername },
    })

    if (!user) {
      // Equalize response timing to mitigate username enumeration
      await comparePassword(password, DUMMY_PASSWORD_HASH)
      return NextResponse.json(
        { success: false, message: 'Invalid username or password.' },
        { status: 401 }
      )
    }

    const validPassword = await comparePassword(password, user.passwordHash)
    if (!validPassword) {
      return NextResponse.json(
        { success: false, message: 'Invalid username or password.' },
        { status: 401 }
      )
    }

    const token = signToken({
      usuario: user.usuario,
      nombre: user.nombre,
      rol: user.rol,
      tokenVersion: user.tokenVersion,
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
      usuario: user.usuario,
      nombre: user.nombre,
      apellido: user.apellido,
      edad: user.edad,
      sexo: user.sexo,
      rol: user.rol,
      bio: user.bio,
      avatar: user.avatar,
      createdAt: user.createdAt,
    }

    return NextResponse.json({
      success: true,
      message: 'Sign in successful.',
      user: safeUser,
    })
  } catch (error) {
    console.error('Login error:', error)
    return NextResponse.json(
      { success: false, message: 'Internal server error while signing in.' },
      { status: 500 }
    )
  }
}
