import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth-jwt'

export async function GET() {
  try {
    const user = await getSessionUser({ allowPasswordChangePending: true })
    if (!user) {
      return NextResponse.json({ success: false, user: null }, { status: 401 })
    }

    const { tokenVersion: _tv, ...safeUser } = user
    void _tv
    return NextResponse.json({ success: true, user: safeUser })
  } catch (error) {
    console.error('Error checking session:', error)
    return NextResponse.json({ success: false, user: null }, { status: 500 })
  }
}
