import { prisma } from './prisma'

export const LOGIN_IP_RATE_LIMIT = 15
export const LOGIN_IP_USER_RATE_LIMIT = 5
export const AUTH_RATE_WINDOW_MS = 15 * 60 * 1000 // 15 minutes

const CLEANUP_INTERVAL_MS = 5 * 60 * 1000
let lastCleanupAt = 0
const harnessKeyLocks = new Map<string, Promise<unknown>>()

/**
 * Extracts client IP preferring non-spoofable platform proxy headers.
 * Priority:
 * 1. `x-vercel-forwarded-for` (overwritten by Vercel edge — cannot be spoofed by client)
 * 2. `cf-connecting-ip` (Cloudflare edge)
 * 3. `x-real-ip` (reverse proxy)
 * 4. `x-forwarded-for` (last hop fallback when behind standard proxy)
 */
export function getClientIp(req: Request): string {
  const vercelIp = req.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim()
  if (vercelIp) return vercelIp

  const cfIp = req.headers.get('cf-connecting-ip')?.trim()
  if (cfIp) return cfIp

  const realIp = req.headers.get('x-real-ip')?.trim()
  if (realIp) return realIp

  const forwarded = req.headers.get('x-forwarded-for')
  if (forwarded) {
    const parts = forwarded
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    if (parts.length > 0) {
      return parts[parts.length - 1]
    }
  }

  return 'unknown'
}

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  retryAfterSeconds: number
}

function computeProgressiveRetryAfter(
  count: number,
  limit: number,
  remainingWindowMs: number
): number {
  const maxWindowSec = Math.max(1, Math.ceil(remainingWindowMs / 1000))
  const excess = Math.max(1, count - limit)
  // Progressive exponential backoff: 5s, 10s, 20s, 40s, 80s... capped at remaining window (never permanent lockout)
  const backoffSec = Math.min(maxWindowSec, 5 * Math.pow(2, Math.min(excess - 1, 8)))
  return Math.max(1, Math.ceil(backoffSec))
}

async function maybeCleanupExpired(now: Date): Promise<void> {
  if (now.getTime() - lastCleanupAt < CLEANUP_INTERVAL_MS) return
  lastCleanupAt = now.getTime()
  try {
    await prisma.authRateLimit.deleteMany({
      where: { expiresAt: { lte: now } },
    })
  } catch {
    /* non-fatal cleanup */
  }
}

/**
 * Persistent, atomic rate limiter backed exclusively by Neon PostgreSQL (`AuthRateLimit`).
 * Zero external/paid services (no Redis/Upstash). Safe under concurrent Vercel Serverless invocations.
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  nowMs: number = Date.now()
): Promise<RateLimitResult> {
  const now = new Date(nowMs)
  const nextExpiry = new Date(nowMs + windowMs)

  // Fire-and-forget periodic cleanup of expired buckets
  void maybeCleanupExpired(now)

  // Atomic single-statement PostgreSQL upsert when running against real Prisma/Neon
  if (
    process.env.LITHUB_TEST_HARNESS !== '1' &&
    typeof (prisma as unknown as { $queryRaw?: unknown }).$queryRaw === 'function'
  ) {
    const rows = await prisma.$queryRaw<Array<{ count: number; expiresAt: Date }>>`
      INSERT INTO "AuthRateLimit" ("key", "count", "windowStart", "expiresAt", "updatedAt")
      VALUES (${key}, 1, ${now}, ${nextExpiry}, ${now})
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE
          WHEN "AuthRateLimit"."expiresAt" <= ${now} THEN 1
          ELSE "AuthRateLimit"."count" + 1
        END,
        "windowStart" = CASE
          WHEN "AuthRateLimit"."expiresAt" <= ${now} THEN ${now}
          ELSE "AuthRateLimit"."windowStart"
        END,
        "expiresAt" = CASE
          WHEN "AuthRateLimit"."expiresAt" <= ${now} THEN ${nextExpiry}
          ELSE "AuthRateLimit"."expiresAt"
        END,
        "updatedAt" = ${now}
      RETURNING "count", "expiresAt"
    `

    const row = rows[0]
    const count = Number(row?.count ?? 1)
    const expiresAtMs = row?.expiresAt ? new Date(row.expiresAt).getTime() : nextExpiry.getTime()
    const remainingWindowMs = Math.max(1000, expiresAtMs - nowMs)

    if (count > limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: computeProgressiveRetryAfter(count, limit, remainingWindowMs),
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds: 0,
    }
  }

  // Test harness path: serialized per-key to mirror PostgreSQL's atomic ON CONFLICT DO UPDATE
  const prevLock = harnessKeyLocks.get(key) ?? Promise.resolve()
  const runAtomic = prevLock.then(async (): Promise<RateLimitResult> => {
    const existing = await prisma.authRateLimit.findUnique({ where: { key } })
    let count: number
    let expiresAt: Date

    if (!existing || new Date(existing.expiresAt).getTime() <= nowMs) {
      const created = await prisma.authRateLimit.upsert({
        where: { key },
        create: { key, count: 1, windowStart: now, expiresAt: nextExpiry },
        update: { count: 1, windowStart: now, expiresAt: nextExpiry },
      })
      count = created.count
      expiresAt = new Date(created.expiresAt)
    } else {
      const updated = await prisma.authRateLimit.update({
        where: { key },
        data: { count: { increment: 1 } },
      })
      count = updated.count
      expiresAt = new Date(updated.expiresAt)
    }

    const remainingWindowMs = Math.max(1000, expiresAt.getTime() - nowMs)
    if (count > limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: computeProgressiveRetryAfter(count, limit, remainingWindowMs),
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds: 0,
    }
  })

  harnessKeyLocks.set(key, runAtomic.catch(() => {}))
  return runAtomic
}

/**
 * Resets rate-limit buckets (for automated tests only).
 */
export async function resetRateLimitStore(): Promise<void> {
  lastCleanupAt = 0
  harnessKeyLocks.clear()
  if (process.env.LITHUB_TEST_HARNESS === '1') {
    await prisma.authRateLimit.deleteMany({})
  }
}
