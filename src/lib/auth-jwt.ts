import crypto from 'crypto'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { cookies } from 'next/headers'
import { prisma } from './prisma'

const JWT_ALGORITHM: jwt.Algorithm = 'HS256'

// Ephemeral per-process fallback used ONLY in non-production when JWT_SECRET is unset
const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex')

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim()
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        '[auth] JWT_SECRET environment variable is not set. Refusing to start in production without a secure secret.'
      )
    }
    console.warn(
      '[auth] WARNING: JWT_SECRET is not set. Using ephemeral per-process secret for development. Set JWT_SECRET in .env.local.'
    )
    return EPHEMERAL_DEV_SECRET
  }
  if (process.env.NODE_ENV === 'production' && secret.length < 32) {
    throw new Error(
      '[auth] JWT_SECRET must be at least 32 characters in production.'
    )
  }
  return secret
}

export const AUTH_COOKIE_NAME = 'lithub_session_token'
export const BCRYPT_COST = 12

// Dummy cost-12 bcrypt hash used to equalize login timing when a username does not exist
export const DUMMY_PASSWORD_HASH =
  '$2b$12$CwTycUXWue0Thq9StjUM0uJ8dY3P8r9G6Q4sG1k0jO4O4f6d8W5tW'

export interface JWTPayload {
  usuario: string
  nombre: string
  rol: string
  tokenVersion?: number
}

export async function hashPassword(plainText: string): Promise<string> {
  const salt = await bcrypt.genSalt(BCRYPT_COST)
  return bcrypt.hash(plainText, salt)
}

export function needsPasswordRehash(hashed: string): boolean {
  try {
    return bcrypt.getRounds(hashed) < BCRYPT_COST
  } catch {
    return true
  }
}

export async function comparePassword(plainText: string, hashed: string): Promise<boolean> {
  return bcrypt.compare(plainText, hashed)
}

export function signToken(payload: JWTPayload): string {
  return jwt.sign(payload, getJwtSecret(), {
    algorithm: JWT_ALGORITHM,
    expiresIn: '30d',
  })
}

export function verifyToken(token: string): JWTPayload | null {
  try {
    return jwt.verify(token, getJwtSecret(), {
      algorithms: [JWT_ALGORITHM],
    }) as JWTPayload
  } catch {
    return null
  }
}

export async function invalidateUserSessions(usuario: string): Promise<number> {
  const updated = await prisma.user.update({
    where: { usuario },
    data: { tokenVersion: { increment: 1 } },
    select: { tokenVersion: true },
  })
  return updated.tokenVersion
}

export async function getSessionUser(options?: { allowPasswordChangePending?: boolean }) {
  const cookieStore = await cookies()
  const token = cookieStore.get(AUTH_COOKIE_NAME)?.value
  if (!token) return null

  const decoded = verifyToken(token)
  if (!decoded || !decoded.usuario) return null

  const user = await prisma.user.findUnique({
    where: { usuario: decoded.usuario },
    select: {
      usuario: true,
      nombre: true,
      apellido: true,
      edad: true,
      sexo: true,
      rol: true,
      isActive: true,
      mustChangePassword: true,
      lastLoginAt: true,
      bio: true,
      avatar: true,
      tokenVersion: true,
      createdAt: true,
      updatedAt: true,
    },
  })

  if (!user || !user.isActive) return null

  // Enforce server-side session revocation (compatible with pre-Phase-1 tokens lacking tokenVersion)
  const tokenVersion = decoded.tokenVersion ?? 0
  if (tokenVersion !== user.tokenVersion) {
    return null
  }

  // Central enforcement: block all regular APIs while a mandatory password change is pending
  if (user.mustChangePassword && !options?.allowPasswordChangePending) {
    return null
  }

  return user
}
