interface RateLimitEntry {
  timestamps: number[]
}

const memoryStore = new Map<string, RateLimitEntry>()

const CLEANUP_INTERVAL_MS = 5 * 60 * 1000
let lastCleanup = Date.now()

function cleanupExpired(now: number, maxWindowMs: number) {
  if (now - lastCleanup < CLEANUP_INTERVAL_MS) return
  lastCleanup = now
  for (const [key, entry] of memoryStore.entries()) {
    entry.timestamps = entry.timestamps.filter((ts) => now - ts < maxWindowMs)
    if (entry.timestamps.length === 0) {
      memoryStore.delete(key)
    }
  }
}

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

function checkRateLimitMemory(
  key: string,
  limit: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now()
  cleanupExpired(now, windowMs)

  const entry = memoryStore.get(key) ?? { timestamps: [] }
  entry.timestamps = entry.timestamps.filter((ts) => now - ts < windowMs)

  if (entry.timestamps.length >= limit) {
    const oldest = entry.timestamps[0]
    const retryAfterMs = Math.max(1000, windowMs - (now - oldest))
    memoryStore.set(key, entry)
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    }
  }

  entry.timestamps.push(now)
  memoryStore.set(key, entry)

  return {
    allowed: true,
    remaining: Math.max(0, limit - entry.timestamps.length),
    retryAfterSeconds: 0,
  }
}

async function checkRateLimitUpstash(
  key: string,
  limit: number,
  windowMs: number,
  restUrl: string,
  restToken: string
): Promise<RateLimitResult | null> {
  try {
    const redisKey = `lithub:rl:${key}`
    const res = await fetch(`${restUrl.replace(/\/+$/, '')}/pipeline`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${restToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', redisKey],
        ['PTTL', redisKey],
      ]),
    })

    if (!res.ok) return null
    const results = (await res.json()) as Array<{ result?: number }>
    const count = Number(results?.[0]?.result ?? 0)
    let pttl = Number(results?.[1]?.result ?? -1)

    if (count === 1 || pttl < 0) {
      await fetch(`${restUrl.replace(/\/+$/, '')}/pexpire/${encodeURIComponent(redisKey)}/${windowMs}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${restToken}` },
      }).catch(() => {})
      pttl = windowMs
    }

    if (count > limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil(pttl / 1000)),
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds: 0,
    }
  } catch (err) {
    console.warn('[rate-limit] Upstash Redis unavailable, falling back to local memory:', err)
    return null
  }
}

/**
 * Distributed-ready rate limiter:
 * - Uses Upstash Redis REST API when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set.
 * - Falls back to in-memory sliding-window Map in local development or if Redis is unset.
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): Promise<RateLimitResult> {
  const restUrl = process.env.UPSTASH_REDIS_REST_URL?.trim()
  const restToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim()

  if (restUrl && restToken) {
    const distributed = await checkRateLimitUpstash(key, limit, windowMs, restUrl, restToken)
    if (distributed) return distributed
  }

  return checkRateLimitMemory(key, limit, windowMs)
}

export function resetRateLimitStore() {
  memoryStore.clear()
}
