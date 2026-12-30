import { NextResponse } from 'next/server'
import {
  AUTH_COOKIE_NAME,
  comparePassword,
  getSessionUser,
  hashPassword,
  signToken,
} from '@/lib/auth-jwt'
import { prisma } from '@/lib/prisma'
import { checkRateLimit, getClientIp } from '@/lib/rate-limit'
import {
  asOptionalString,
  detectSafeCoverImage,
  parseBoundedInt,
  validatePasswordForNewOrChange,
} from '@/lib/validation'
import { cookies } from 'next/headers'

const ALLOWED_SEXOS = [
  'Male',
  'Female',
  'Other',
  'Prefer not to say',
  'Masculino',
  'Femenino',
  'Otro',
  'Prefiero no decir',
]

export async function PUT(req: Request) {
  try {
    const user = await getSessionUser({ allowPasswordChangePending: true })
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized.' }, { status: 401 })
    }

    const ip = getClientIp(req)
    const rate = await checkRateLimit(`auth:profile:${user.usuario}:${ip}`, 10, 15 * 60 * 1000)
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, message: 'Too many profile update attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) } }
      )
    }

    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, message: 'Invalid request body.' }, { status: 400 })
    }

    const { nombre, apellido, edad, sexo, bio, avatar, password, currentPassword } = body as Record<
      string,
      unknown
    >

    // If a mandatory password change is pending, block non-password profile mutations
    if (user.mustChangePassword && (password === undefined || password === '')) {
      return NextResponse.json(
        {
          success: false,
          code: 'PASSWORD_CHANGE_REQUIRED',
          message: 'You must change your password before accessing your account.',
        },
        { status: 403 }
      )
    }

    const dataToUpdate: Record<string, unknown> = {}

    if (nombre !== undefined) {
      const cleanNombre = asOptionalString(nombre, 100)
      if (!cleanNombre) {
        return NextResponse.json(
          { success: false, message: 'First name cannot be empty.' },
          { status: 400 }
        )
      }
      dataToUpdate.nombre = cleanNombre
    }

    if (apellido !== undefined) {
      const cleanApellido = asOptionalString(apellido, 100)
      if (!cleanApellido) {
        return NextResponse.json(
          { success: false, message: 'Last name cannot be empty.' },
          { status: 400 }
        )
      }
      dataToUpdate.apellido = cleanApellido
    }

    if (edad !== undefined) {
      const parsedAge = parseBoundedInt(edad, 1, 120)
      if (!parsedAge.valid) {
        return NextResponse.json(
          { success: false, message: 'Age must be a valid integer between 1 and 120.' },
          { status: 400 }
        )
      }
      dataToUpdate.edad = parsedAge.value
    }

    if (sexo !== undefined) {
      if (typeof sexo !== 'string' || !ALLOWED_SEXOS.includes(sexo)) {
        return NextResponse.json(
          { success: false, message: 'Invalid gender value.' },
          { status: 400 }
        )
      }
      dataToUpdate.sexo = sexo
    }

    if (bio !== undefined) {
      if (typeof bio !== 'string' || bio.length > 1000) {
        return NextResponse.json(
          { success: false, message: 'Bio must be a string of at most 1000 characters.' },
          { status: 400 }
        )
      }
      dataToUpdate.bio = bio.trim()
    }

    if (avatar !== undefined) {
      if (avatar === null || avatar === '') {
        dataToUpdate.avatar = ''
      } else if (typeof avatar === 'string') {
        const trimmedAvatar = avatar.trim()
        const match = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(trimmedAvatar)
        if (!match || trimmedAvatar.length > 700_000) {
          return NextResponse.json(
            { success: false, message: 'Profile picture must be a valid JPEG, PNG, or WebP image under 500 KB.' },
            { status: 400 }
          )
        }
        const buf = Buffer.from(match[2], 'base64')
        const detected = detectSafeCoverImage(buf)
        if (buf.length === 0 || buf.length > 512 * 1024 || !detected) {
          return NextResponse.json(
            { success: false, message: 'Invalid image content for profile picture.' },
            { status: 400 }
          )
        }
        dataToUpdate.avatar = trimmedAvatar
      } else {
        return NextResponse.json(
          { success: false, message: 'Invalid profile picture format.' },
          { status: 400 }
        )
      }
    }

    let passwordChanged = false
    if (password !== undefined && password !== '') {
      const pwCheck = validatePasswordForNewOrChange(password)
      if (!pwCheck.valid) {
        return NextResponse.json({ success: false, message: pwCheck.message }, { status: 400 })
      }

      if (typeof currentPassword !== 'string' || !currentPassword) {
        return NextResponse.json(
          { success: false, message: 'Current password is required to set a new password.' },
          { status: 400 }
        )
      }

      const dbUser = await prisma.user.findUnique({
        where: { usuario: user.usuario },
        select: { passwordHash: true },
      })
      if (!dbUser || !(await comparePassword(currentPassword, dbUser.passwordHash))) {
        return NextResponse.json(
          { success: false, message: 'Current password is incorrect.' },
          { status: 401 }
        )
      }

      dataToUpdate.passwordHash = await hashPassword(password as string)
      dataToUpdate.tokenVersion = { increment: 1 }
      dataToUpdate.mustChangePassword = false
      passwordChanged = true
    }

    const updated = await prisma.user.update({
      where: { usuario: user.usuario },
      data: dataToUpdate,
      select: {
        usuario: true,
        nombre: true,
        apellido: true,
        edad: true,
        sexo: true,
        rol: true,
        mustChangePassword: true,
        bio: true,
        avatar: true,
        tokenVersion: true,
        createdAt: true,
      },
    })

    // Re-issue cookie with incremented tokenVersion so this session stays active while older tokens are revoked
    if (passwordChanged) {
      const newToken = signToken({
        usuario: updated.usuario,
        nombre: updated.nombre,
        rol: updated.rol,
        tokenVersion: updated.tokenVersion,
      })
      const cookieStore = await cookies()
      cookieStore.set(AUTH_COOKIE_NAME, newToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 60 * 60 * 24 * 30,
      })
    }

    const { tokenVersion: _tv, ...safeUser } = updated
    void _tv

    return NextResponse.json({
      success: true,
      message: 'Profile updated successfully.',
      user: safeUser,
    })
  } catch (error) {
    console.error('Error updating profile:', error)
    return NextResponse.json(
      { success: false, message: 'Error updating profile.' },
      { status: 500 }
    )
  }
}
