import { NextResponse } from 'next/server'

/**
 * POST /api/auth/register
 *
 * Public self-registration is permanently disabled.
 * Accounts are created and managed exclusively by the system administrator.
 */
export async function POST() {
  return NextResponse.json(
    {
      success: false,
      message: 'Public registration is disabled. Accounts are managed by the administrator.',
    },
    { status: 403 }
  )
}
