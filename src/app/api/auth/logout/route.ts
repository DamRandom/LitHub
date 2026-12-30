import { NextResponse } from 'next/server'
import {
  AUTH_COOKIE_NAME,
  getSessionUser,
  invalidateUserSessions,
} from '@/lib/auth-jwt'
import { cookies } from 'next/headers'

export async function POST() {
  try {
    const user = await getSessionUser({ allowPasswordChangePending: true })
    if (user) {
      // Server-side JWT revocation: increments tokenVersion so stolen/old tokens are rejected
      await invalidateUserSessions(user.usuario)
    }
  } catch (error) {
    console.error('Logout revocation error:', error)
  }

  const cookieStore = await cookies()
  cookieStore.delete(AUTH_COOKIE_NAME)
  return NextResponse.json({ success: true, message: 'Logged out successfully.' })
}
