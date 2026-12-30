import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import bcrypt from 'bcryptjs'

process.env.LITHUB_TEST_HARNESS = '1'
process.env.JWT_SECRET = 'test_only_jwt_secret_with_at_least_32_characters_12345'

import { POST as loginPOST } from '../src/app/api/auth/login/route'
import { POST as logoutPOST } from '../src/app/api/auth/logout/route'
import { GET as meGET } from '../src/app/api/auth/me/route'
import { PUT as profilePUT } from '../src/app/api/auth/profile/route'
import { POST as registerPOST } from '../src/app/api/auth/register/route'
import { GET as booksGET } from '../src/app/api/books/route'
import {
  AUTH_COOKIE_NAME,
  BCRYPT_COST,
  hashPassword,
  invalidateUserSessions,
  needsPasswordRehash,
} from '../src/lib/auth-jwt'
import {
  AUTH_RATE_WINDOW_MS,
  checkRateLimit,
  LOGIN_IP_RATE_LIMIT,
  LOGIN_IP_USER_RATE_LIMIT,
  resetRateLimitStore,
} from '../src/lib/rate-limit'
import { validateCsrfRequest } from '../src/lib/csrf'
import { __resetMockDb, prisma as mockPrisma } from './mocks/prisma-mock'
import { __clearTestCookies, __getTestCookie, __setTestCookie } from './mocks/next-headers'
import { createTestUserAndSignIn } from './helpers/auth-test-helper'

function jsonReq(url: string, method: string, body: unknown, ip = '10.0.77.1'): Request {
  return new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-real-ip': ip },
    body: JSON.stringify(body),
  })
}

describe('Phase A: Authentication Hardening, Private Registration, Neon Rate Limit & CSRF', () => {
  beforeEach(async () => {
    __resetMockDb()
    __clearTestCookies()
    await resetRateLimitStore()
  })

  it('blocks public registration (403) and removes Register tab from login page', async () => {
    const res = await registerPOST()
    assert.equal(res.status, 403)
    const body = await res.json()
    assert.equal(body.success, false)

    const loginPageSrc = fs.readFileSync(path.join(process.cwd(), 'src/app/page.tsx'), 'utf8')
    assert.equal(loginPageSrc.includes('handleRegister'), false)
    assert.equal(loginPageSrc.includes('Create Your Library'), false)
  })

  it('supports case-insensitive login, generic error messages, disabled accounts, revoked tokens, and transparent cost-10 -> cost-12 rehash', async () => {
    // Seed user with legacy cost-10 bcrypt hash
    const legacyHash = await bcrypt.hash('LegacyPass1234!', 10)
    assert.equal(needsPasswordRehash(legacyHash), true)

    await mockPrisma.user.create({
      data: {
        usuario: 'damian.test',
        nombre: 'Damian',
        apellido: 'Reader',
        passwordHash: legacyHash,
        edad: 30,
        sexo: 'Male',
        rol: 'user',
        isActive: true,
      },
    })

    // 1. Nonexistent user -> generic 401
    const nonExistent = await loginPOST(
      jsonReq('http://localhost/api/auth/login', 'POST', {
        usuario: 'nobody_here',
        password: 'SomePassword1234!',
      }, '10.0.77.2')
    )
    assert.equal(nonExistent.status, 401)
    const nonExistentBody = await nonExistent.json()
    assert.equal(nonExistentBody.message, 'Invalid username or password.')

    // 2. Wrong password -> identical generic 401
    const wrongPw = await loginPOST(
      jsonReq('http://localhost/api/auth/login', 'POST', {
        usuario: 'damian.test',
        password: 'WrongPassword123!',
      }, '10.0.77.3')
    )
    assert.equal(wrongPw.status, 401)
    assert.equal((await wrongPw.json()).message, nonExistentBody.message)

    // 3. Valid login with UPPERCASE username -> succeeds, updates lastLoginAt, and transparently rehashes to cost 12
    const okLogin = await loginPOST(
      jsonReq('http://localhost/api/auth/login', 'POST', {
        usuario: 'DAMIAN.TEST',
        password: 'LegacyPass1234!',
      }, '10.0.77.4')
    )
    assert.equal(okLogin.status, 200)
    const token = __getTestCookie(AUTH_COOKIE_NAME)
    assert.ok(token)

    const updatedUser = await mockPrisma.user.findUnique({ where: { usuario: 'damian.test' } })
    assert.ok(updatedUser?.lastLoginAt instanceof Date)
    assert.equal(bcrypt.getRounds(String(updatedUser?.passwordHash)), BCRYPT_COST)
    assert.equal(needsPasswordRehash(String(updatedUser?.passwordHash)), false)

    // 4. Valid session via /api/auth/me
    __setTestCookie(AUTH_COOKIE_NAME, token)
    assert.equal((await meGET()).status, 200)

    // 5. Password change enforces 12-char minimum and increments tokenVersion
    const shortPwRes = await profilePUT(
      jsonReq('http://localhost/api/auth/profile', 'PUT', {
        currentPassword: 'LegacyPass1234!',
        password: 'short10ch!',
      }, '10.0.77.5')
    )
    assert.equal(shortPwRes.status, 400)

    const goodPwRes = await profilePUT(
      jsonReq('http://localhost/api/auth/profile', 'PUT', {
        currentPassword: 'LegacyPass1234!',
        password: 'NewStrongPassword123!',
      }, '10.0.77.6')
    )
    assert.equal(goodPwRes.status, 200)
    const refreshedToken = __getTestCookie(AUTH_COOKIE_NAME)
    assert.ok(refreshedToken && refreshedToken !== token)

    // Old token must be rejected
    __setTestCookie(AUTH_COOKIE_NAME, token)
    assert.equal((await meGET()).status, 401)

    // 6. Disabling account immediately blocks both existing sessions and new logins with generic 401
    __setTestCookie(AUTH_COOKIE_NAME, refreshedToken)
    assert.equal((await meGET()).status, 200)

    await mockPrisma.user.update({
      where: { usuario: 'damian.test' },
      data: { isActive: false },
    })
    await invalidateUserSessions('damian.test')
    assert.equal((await meGET()).status, 401)

    const disabledLogin = await loginPOST(
      jsonReq('http://localhost/api/auth/login', 'POST', {
        usuario: 'damian.test',
        password: 'NewStrongPassword123!',
      }, '10.0.77.7')
    )
    assert.equal(disabledLogin.status, 401)
    assert.equal((await disabledLogin.json()).message, 'Invalid username or password.')
  })

  it('enforces persistent per-IP (15) and per-(IP+user) (5) rate limits, progressive backoff, concurrency, and window recovery', async () => {
    const baseTime = 1_750_000_000_000

    // Per-(IP+user) limit = 5
    for (let i = 0; i < LOGIN_IP_USER_RATE_LIMIT; i++) {
      const r = await checkRateLimit('auth:login:ip_user:10.1.1.1:alice', LOGIN_IP_USER_RATE_LIMIT, AUTH_RATE_WINDOW_MS, baseTime)
      assert.equal(r.allowed, true)
    }
    const blocked1 = await checkRateLimit('auth:login:ip_user:10.1.1.1:alice', LOGIN_IP_USER_RATE_LIMIT, AUTH_RATE_WINDOW_MS, baseTime + 1000)
    const blocked2 = await checkRateLimit('auth:login:ip_user:10.1.1.1:alice', LOGIN_IP_USER_RATE_LIMIT, AUTH_RATE_WINDOW_MS, baseTime + 2000)
    assert.equal(blocked1.allowed, false)
    assert.equal(blocked2.allowed, false)
    assert.ok(blocked2.retryAfterSeconds > blocked1.retryAfterSeconds, 'Progressive backoff must increase Retry-After')

    // Window expiration recovers automatically (never permanent lockout)
    const recovered = await checkRateLimit(
      'auth:login:ip_user:10.1.1.1:alice',
      LOGIN_IP_USER_RATE_LIMIT,
      AUTH_RATE_WINDOW_MS,
      baseTime + AUTH_RATE_WINDOW_MS + 1000
    )
    assert.equal(recovered.allowed, true)

    // Per-IP limit = 15 under concurrent requests
    const concurrent = await Promise.all(
      Array.from({ length: LOGIN_IP_RATE_LIMIT + 3 }, () =>
        checkRateLimit('auth:login:ip:10.2.2.2', LOGIN_IP_RATE_LIMIT, AUTH_RATE_WINDOW_MS, baseTime)
      )
    )
    const allowedCount = concurrent.filter((r) => r.allowed).length
    const blockedCount = concurrent.filter((r) => !r.allowed).length
    assert.equal(allowedCount, LOGIN_IP_RATE_LIMIT)
    assert.equal(blockedCount, 3)

    // Verify HTTP 429 + Retry-After on login endpoint after 5 failed attempts for same (IP, user)
    await createTestUserAndSignIn('ratelimited_user', 'ValidPassword1234!', '10.3.3.1')
    __clearTestCookies()
    for (let i = 0; i < LOGIN_IP_USER_RATE_LIMIT; i++) {
      await loginPOST(
        jsonReq('http://localhost/api/auth/login', 'POST', {
          usuario: 'ratelimited_user',
          password: 'WrongPassword1234!',
        }, '10.3.3.9')
      )
    }
    const res429 = await loginPOST(
      jsonReq('http://localhost/api/auth/login', 'POST', {
        usuario: 'ratelimited_user',
        password: 'WrongPassword1234!',
      }, '10.3.3.9')
    )
    assert.equal(res429.status, 429)
    assert.ok(Number(res429.headers.get('Retry-After')) >= 5)
  })

  it('enforces strict CSRF origin validation on mutating /api/* requests while permitting legitimate same-origin calls', async () => {
    // Authorized same-origin POST -> allowed
    assert.equal(
      validateCsrfRequest({
        method: 'POST',
        url: 'https://lithub.app/api/books',
        headers: new Headers({
          host: 'lithub.app',
          origin: 'https://lithub.app',
        }),
      }).allowed,
      true
    )

    // External origin -> rejected
    assert.equal(
      validateCsrfRequest({
        method: 'POST',
        url: 'https://lithub.app/api/books',
        headers: new Headers({
          host: 'lithub.app',
          origin: 'https://evil.example',
        }),
      }).allowed,
      false
    )

    // Substring/prefix spoofing origin -> rejected
    assert.equal(
      validateCsrfRequest({
        method: 'DELETE',
        url: 'https://lithub.app/api/books/123',
        headers: new Headers({
          host: 'lithub.app',
          origin: 'https://lithub.app.evil.com',
        }),
      }).allowed,
      false
    )

    // Explicit Sec-Fetch-Site: cross-site -> rejected even without Origin
    assert.equal(
      validateCsrfRequest({
        method: 'PUT',
        url: 'https://lithub.app/api/auth/profile',
        headers: new Headers({
          host: 'lithub.app',
          'sec-fetch-site': 'cross-site',
        }),
      }).allowed,
      false
    )

    // Safe GET request from external site -> allowed
    assert.equal(
      validateCsrfRequest({
        method: 'GET',
        url: 'https://lithub.app/api/catalog/defaults',
        headers: new Headers({
          host: 'lithub.app',
          origin: 'https://other.example',
        }),
      }).allowed,
      true
    )

    // Logout still works cleanly
    const token = await createTestUserAndSignIn('logout_ok', 'ValidPassword1234!', '10.4.4.1')
    __setTestCookie(AUTH_COOKIE_NAME, token)
    assert.equal((await logoutPOST()).status, 200)
    assert.equal((await meGET()).status, 401)
  })

  it('Phase A.2: enforces mustChangePassword across all regular APIs, clears flag on password change, and rejects cookie-bearing mutating CSRF without Origin/Referer in production', async () => {
    const tempHash = await hashPassword('TempInitialPass123!')
    await mockPrisma.user.create({
      data: {
        usuario: 'temp_pw_user',
        nombre: 'Temp',
        apellido: 'User',
        passwordHash: tempHash,
        edad: 25,
        sexo: 'Male',
        rol: 'user',
        isActive: true,
        mustChangePassword: true,
      },
    })

    // Login succeeds and exposes mustChangePassword = true
    const loginRes = await loginPOST(
      jsonReq('http://localhost/api/auth/login', 'POST', {
        usuario: 'temp_pw_user',
        password: 'TempInitialPass123!',
      }, '10.5.5.1')
    )
    assert.equal(loginRes.status, 200)
    const loginBody = await loginRes.json()
    assert.equal(loginBody.user.mustChangePassword, true)

    const token = __getTestCookie(AUTH_COOKIE_NAME)
    assert.ok(token)
    __setTestCookie(AUTH_COOKIE_NAME, token)

    // /api/auth/me works so UI knows mustChangePassword is true
    const meRes = await meGET()
    assert.equal(meRes.status, 200)
    assert.equal((await meRes.json()).user.mustChangePassword, true)

    // Regular data APIs MUST be blocked until password is changed
    const booksRes = await booksGET()
    assert.equal(booksRes.status, 401)

    // Non-password profile update MUST be blocked with 403 PASSWORD_CHANGE_REQUIRED
    const bioRes = await profilePUT(
      jsonReq('http://localhost/api/auth/profile', 'PUT', { bio: 'Trying to bypass' }, '10.5.5.2')
    )
    assert.equal(bioRes.status, 403)
    assert.equal((await bioRes.json()).code, 'PASSWORD_CHANGE_REQUIRED')

    // Changing password clears mustChangePassword = false and unlocks regular APIs
    const pwRes = await profilePUT(
      jsonReq('http://localhost/api/auth/profile', 'PUT', {
        currentPassword: 'TempInitialPass123!',
        password: 'PermanentStrongPass123!',
      }, '10.5.5.3')
    )
    assert.equal(pwRes.status, 200)
    const pwBody = await pwRes.json()
    assert.equal(pwBody.user.mustChangePassword, false)

    const freshToken = __getTestCookie(AUTH_COOKIE_NAME)
    assert.ok(freshToken)
    __setTestCookie(AUTH_COOKIE_NAME, freshToken)
    assert.equal((await booksGET()).status, 200)

    // Production CSRF: cookie-bearing mutating request with NO Origin, NO Referer, NO Sec-Fetch-Site MUST be rejected
    const prevNodeEnv = process.env.NODE_ENV
    try {
      ;(process.env as Record<string, string | undefined>).NODE_ENV = 'production'
      const noOriginWithCookie = validateCsrfRequest({
        method: 'POST',
        url: 'https://lithub.app/api/books',
        headers: new Headers({
          host: 'lithub.app',
          cookie: 'lithub_session_token=abc123',
        }),
      })
      assert.equal(noOriginWithCookie.allowed, false)

      // Same-origin Sec-Fetch-Site without Origin/Referer IS allowed
      const sameOriginFetch = validateCsrfRequest({
        method: 'POST',
        url: 'https://lithub.app/api/books',
        headers: new Headers({
          host: 'lithub.app',
          cookie: 'lithub_session_token=abc123',
          'sec-fetch-site': 'same-origin',
        }),
      })
      assert.equal(sameOriginFetch.allowed, true)
    } finally {
      ;(process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv
    }
  })
})
