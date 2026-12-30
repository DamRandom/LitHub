import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import {
  comparePassword,
  hashPassword,
  needsPasswordRehash,
  signToken,
  AUTH_COOKIE_NAME,
  DUMMY_PASSWORD_HASH,
} from '@/lib/auth-jwt'
import {
  AUTH_RATE_WINDOW_MS,
  checkRateLimit,
  getClientIp,
  LOGIN_IP_RATE_LIMIT,
  LOGIN_IP_USER_RATE_LIMIT,
} from '@/lib/rate-limit'
import { cookies } from 'next/headers'

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req)
    const ipRate = await checkRateLimit(
      `auth:login:ip:${ip}`,
      LOGIN_IP_RATE_LIMIT,
      AUTH_RATE_WINDOW_MS
    )
    if (!ipRate.allowed) {
      return NextResponse.json(
        { success: false, message: 'Too many login attempts. Please try again later.' },
        {
          status: 429,
          headers: { 'Retry-After': String(ipRate.retryAfterSeconds) },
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
    const normalizedUsername = cleanUsername.toLowerCase()

    if (!normalizedUsername || typeof password !== 'string' || !password) {
      return NextResponse.json(
        { success: false, message: 'Username and password are required.' },
        { status: 400 }
      )
    }

    // Per-(IP + normalized username) rate limiting with progressive backoff
    const ipUserRate = await checkRateLimit(
      `auth:login:ip_user:${ip}:${normalizedUsername}`,
      LOGIN_IP_USER_RATE_LIMIT,
      AUTH_RATE_WINDOW_MS
    )
    if (!ipUserRate.allowed) {
      return NextResponse.json(
        { success: false, message: 'Too many login attempts. Please try again later.' },
        {
          status: 429,
          headers: { 'Retry-After': String(ipUserRate.retryAfterSeconds) },
        }
      )
    }

    // Case-insensitive username lookup to avoid mobile capitalization mismatches
    const user = await prisma.user.findFirst({
      where: {
        usuario: {
          equals: normalizedUsername,
          mode: 'insensitive',
        },
      },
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
    if (!validPassword || !user.isActive) {
      // Generic message for wrong password and disabled accounts (prevents account state enumeration)
      return NextResponse.json(
        { success: false, message: 'Invalid username or password.' },
        { status: 401 }
      )
    }

    // Update lastLoginAt and transparently upgrade legacy bcrypt hashes (< cost 12)
    const loginUpdates: { lastLoginAt: Date; passwordHash?: string } = {
      lastLoginAt: new Date(),
    }
    if (needsPasswordRehash(user.passwordHash)) {
      loginUpdates.passwordHash = await hashPassword(password)
    }

    await prisma.user.update({
      where: { usuario: user.usuario },
      data: loginUpdates,
    })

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
      mustChangePassword: user.mustChangePassword,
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
    console.error('Login error:', error instanceof Error ? error.message : 'Unexpected error')
    return NextResponse.json(
      { success: false, message: 'Internal server error while signing in.' },
      { status: 500 }
    )
  }
}
