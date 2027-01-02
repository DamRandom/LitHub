import crypto from 'node:crypto'
import { prisma } from './prisma'

export const CLIENT_SESSION_KEY_REGEX = /^[a-zA-Z0-9_-]{8,64}$/

export function validateClientSessionKey(
  raw: unknown
): { valid: true; value: string | null } | { valid: false; message: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { valid: true, value: null }
  }
  if (typeof raw !== 'string') {
    return { valid: false, message: 'clientSessionKey must be a string.' }
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    return { valid: true, value: null }
  }
  if (!CLIENT_SESSION_KEY_REGEX.test(trimmed)) {
    return {
      valid: false,
      message: 'clientSessionKey must be 8-64 alphanumeric, dash, or underscore characters.',
    }
  }
  return { valid: true, value: trimmed }
}

export interface PersistedReadingSessionRow {
  id: string
  bookId: string
  cycleId: string | null
  clientSessionKey: string | null
  pagesRead: number
  durationMinutes: number
  durationSeconds: number
  date: string
  startedAt: Date | null
  endedAt: Date | null
  usuario: string
}

export interface AtomicUpsertSessionInput {
  bookId: string
  cycleId: string | null
  clientSessionKey: string
  date: string
  durationMinutes: number
  durationSeconds: number
  pagesRead: number
  startedAt: Date | null
  endedAt: Date | null
  usuario: string
}

export type AtomicUpsertSessionResult =
  | { status: 'created'; session: PersistedReadingSessionRow }
  | { status: 'merged'; session: PersistedReadingSessionRow }
  | { status: 'conflict' }

function isUsingTestHarness(): boolean {
  return process.env.LITHUB_TEST_HARNESS === '1'
}

/**
 * Atomically inserts or monotonically merges a ReadingSession keyed by (usuario, clientSessionKey).
 *
 * Production PostgreSQL path:
 * - Single SQL INSERT ... ON CONFLICT ("usuario", "clientSessionKey") DO UPDATE ...
 *   WHERE "ReadingSession"."bookId" = EXCLUDED."bookId"
 *     AND "ReadingSession"."cycleId" IS NOT DISTINCT FROM EXCLUDED."cycleId"
 *   RETURNING ...
 * - Uses deterministic `row.id === generatedId` to distinguish 201 Created vs 200 Merged
 *   (portable across PgBouncer/Neon without relying on internal MVCC `xmax` semantics).
 * - If RETURNING yields 0 rows, the key belongs to another book or cycle -> 409 Conflict.
 */
export async function atomicUpsertReadingSession(
  input: AtomicUpsertSessionInput
): Promise<AtomicUpsertSessionResult> {
  const generatedId = `rs_${crypto.randomBytes(12).toString('hex')}`

  if (!isUsingTestHarness()) {
    const rows = await prisma.$queryRaw<PersistedReadingSessionRow[]>`
      INSERT INTO "ReadingSession" (
        "id",
        "bookId",
        "cycleId",
        "clientSessionKey",
        "date",
        "durationMinutes",
        "durationSeconds",
        "pagesRead",
        "startedAt",
        "endedAt",
        "usuario"
      )
      VALUES (
        ${generatedId}::text,
        ${input.bookId}::text,
        ${input.cycleId}::text,
        ${input.clientSessionKey}::text,
        ${input.date}::text,
        ${input.durationMinutes}::integer,
        ${input.durationSeconds}::integer,
        ${input.pagesRead}::integer,
        ${input.startedAt}::timestamp(3),
        ${input.endedAt}::timestamp(3),
        ${input.usuario}::text
      )
      ON CONFLICT ("usuario", "clientSessionKey")
      DO UPDATE SET
        "durationSeconds" = GREATEST("ReadingSession"."durationSeconds", EXCLUDED."durationSeconds"),
        "durationMinutes" = FLOOR(GREATEST("ReadingSession"."durationSeconds", EXCLUDED."durationSeconds") / 60.0)::INTEGER,
        "pagesRead"       = GREATEST("ReadingSession"."pagesRead", EXCLUDED."pagesRead"),
        "startedAt"       = COALESCE(
                              LEAST("ReadingSession"."startedAt", EXCLUDED."startedAt"),
                              "ReadingSession"."startedAt",
                              EXCLUDED."startedAt"
                            ),
        "endedAt"         = COALESCE(
                              GREATEST("ReadingSession"."endedAt", EXCLUDED."endedAt"),
                              "ReadingSession"."endedAt",
                              EXCLUDED."endedAt"
                            )
      WHERE "ReadingSession"."bookId" = EXCLUDED."bookId"
        AND "ReadingSession"."cycleId" IS NOT DISTINCT FROM EXCLUDED."cycleId"
      RETURNING
        "id",
        "bookId",
        "cycleId",
        "clientSessionKey",
        "date",
        "durationMinutes",
        "durationSeconds",
        "pagesRead",
        "startedAt",
        "endedAt",
        "usuario"
    `

    if (!rows || rows.length === 0) {
      return { status: 'conflict' }
    }

    const row = rows[0]
    return {
      status: row.id === generatedId ? 'created' : 'merged',
      session: row,
    }
  }

  // Test harness fallback (prisma-mock serialized transaction — mirrors exact SQL semantics)
  return prisma.$transaction(async (tx) => {
    const existing = await tx.readingSession.findFirst({
      where: {
        usuario: input.usuario,
        clientSessionKey: input.clientSessionKey,
      },
    })

    if (!existing) {
      const created = await tx.readingSession.create({
        data: {
          id: generatedId,
          bookId: input.bookId,
          cycleId: input.cycleId,
          clientSessionKey: input.clientSessionKey,
          date: input.date,
          durationMinutes: input.durationMinutes,
          durationSeconds: input.durationSeconds,
          pagesRead: input.pagesRead,
          startedAt: input.startedAt,
          endedAt: input.endedAt,
          usuario: input.usuario,
        },
      })
      return {
        status: 'created' as const,
        session: created as PersistedReadingSessionRow,
      }
    }

    const existingCycle = existing.cycleId ?? null
    const incomingCycle = input.cycleId ?? null
    if (existing.bookId !== input.bookId || existingCycle !== incomingCycle) {
      return { status: 'conflict' as const }
    }

    const mergedSeconds = Math.max(existing.durationSeconds, input.durationSeconds)
    const mergedMinutes = Math.floor(mergedSeconds / 60)
    const mergedPages = Math.max(existing.pagesRead, input.pagesRead)

    const mergedStartedAt =
      existing.startedAt && input.startedAt
        ? existing.startedAt <= input.startedAt
          ? existing.startedAt
          : input.startedAt
        : existing.startedAt ?? input.startedAt

    const mergedEndedAt =
      existing.endedAt && input.endedAt
        ? existing.endedAt >= input.endedAt
          ? existing.endedAt
          : input.endedAt
        : existing.endedAt ?? input.endedAt

    const updated = await tx.readingSession.update({
      where: { id: existing.id },
      data: {
        durationSeconds: mergedSeconds,
        durationMinutes: mergedMinutes,
        pagesRead: mergedPages,
        startedAt: mergedStartedAt,
        endedAt: mergedEndedAt,
      },
    })

    return {
      status: 'merged' as const,
      session: updated as PersistedReadingSessionRow,
    }
  })
}

export interface AtomicMonotonicUpdateInput {
  id: string
  usuario: string
  durationSeconds?: number
  pagesRead?: number
  endedAt?: Date | null
}

/**
 * Atomically updates an automatic ReadingSession (clientSessionKey IS NOT NULL) using
 * monotonic GREATEST semantics so a delayed PUT can never reduce persisted progress.
 * Never modifies startedAt, date, cycleId, bookId, or clientSessionKey.
 */
export async function atomicMonotonicUpdateReadingSession(
  input: AtomicMonotonicUpdateInput
): Promise<PersistedReadingSessionRow | null> {
  if (!isUsingTestHarness()) {
    const incomingSeconds = input.durationSeconds ?? 0
    const incomingPages = input.pagesRead ?? 0
    const incomingEndedAt = input.endedAt ?? null

    const rows = await prisma.$queryRaw<PersistedReadingSessionRow[]>`
      UPDATE "ReadingSession"
      SET
        "durationSeconds" = GREATEST("durationSeconds", ${incomingSeconds}::integer),
        "durationMinutes" = FLOOR(GREATEST("durationSeconds", ${incomingSeconds}::integer) / 60.0)::INTEGER,
        "pagesRead"       = GREATEST("pagesRead", ${incomingPages}::integer),
        "endedAt"         = COALESCE(
                              GREATEST("endedAt", ${incomingEndedAt}::timestamp(3)),
                              "endedAt",
                              ${incomingEndedAt}::timestamp(3)
                            )
      WHERE "id" = ${input.id}::text
        AND "usuario" = ${input.usuario}::text
      RETURNING
        "id",
        "bookId",
        "cycleId",
        "clientSessionKey",
        "date",
        "durationMinutes",
        "durationSeconds",
        "pagesRead",
        "startedAt",
        "endedAt",
        "usuario"
    `
    return rows && rows.length > 0 ? rows[0] : null
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.readingSession.findFirst({
      where: { id: input.id, usuario: input.usuario },
    })
    if (!existing) return null

    const mergedSeconds =
      input.durationSeconds !== undefined
        ? Math.max(existing.durationSeconds, input.durationSeconds)
        : existing.durationSeconds
    const mergedMinutes = Math.floor(mergedSeconds / 60)
    const mergedPages =
      input.pagesRead !== undefined
        ? Math.max(existing.pagesRead, input.pagesRead)
        : existing.pagesRead
    const mergedEndedAt =
      input.endedAt !== undefined && input.endedAt !== null
        ? existing.endedAt && existing.endedAt >= input.endedAt
          ? existing.endedAt
          : input.endedAt
        : existing.endedAt

    const updated = await tx.readingSession.update({
      where: { id: existing.id },
      data: {
        durationSeconds: mergedSeconds,
        durationMinutes: mergedMinutes,
        pagesRead: mergedPages,
        endedAt: mergedEndedAt,
      },
    })
    return updated as PersistedReadingSessionRow
  })
}
