import { hashPassword } from '../../src/lib/auth-jwt'
import { seedUserSampleBooks } from '../../src/lib/sample-books'
import { POST as loginPOST } from '../../src/app/api/auth/login/route'
import { prisma as mockPrisma } from '../mocks/prisma-mock'
import { __clearTestCookies, __getTestCookie } from '../mocks/next-headers'
import { AUTH_COOKIE_NAME } from '../../src/lib/auth-jwt'
import type { PrismaClient } from '@prisma/client'

export async function createTestUserAndSignIn(
  usuario: string,
  password: string,
  ip = '10.0.99.1',
  options?: {
    rol?: string
    isActive?: boolean
    seedDefaults?: boolean
    passwordHashOverride?: string
  }
): Promise<string> {
  const cleanUsuario = usuario.trim()
  const passwordHash = options?.passwordHashOverride ?? (await hashPassword(password))

  await mockPrisma.user.create({
    data: {
      usuario: cleanUsuario,
      nombre: usuario,
      apellido: 'Tester',
      passwordHash,
      edad: 28,
      sexo: 'Male',
      rol: options?.rol ?? 'user',
      isActive: options?.isActive ?? true,
    },
  })

  if (options?.seedDefaults !== false) {
    await seedUserSampleBooks(mockPrisma as unknown as PrismaClient, cleanUsuario)
  }

  __clearTestCookies()
  const res = await loginPOST(
    new Request('http://localhost/api/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-real-ip': ip,
      },
      body: JSON.stringify({ usuario: cleanUsuario, password }),
    })
  )

  if (res.status !== 200) {
    const err = await res.json().catch(() => ({}))
    throw new Error(`Test login failed (${res.status}): ${JSON.stringify(err)}`)
  }

  return __getTestCookie(AUTH_COOKIE_NAME) || ''
}
