-- LitHub: Idempotent ReadingSession creation via (usuario, clientSessionKey)
-- 100% additive, preserves all historical ReadingSession rows (clientSessionKey = NULL).
-- DO NOT RUN WITHOUT APPROVAL.

ALTER TABLE "ReadingSession"
  ADD COLUMN IF NOT EXISTS "clientSessionKey" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "ReadingSession_usuario_clientSessionKey_key"
  ON "ReadingSession" ("usuario", "clientSessionKey");

-- ROLLBACK PLAN (manual, if ever needed):
--   DROP INDEX IF EXISTS "ReadingSession_usuario_clientSessionKey_key";
--   ALTER TABLE "ReadingSession" DROP COLUMN IF EXISTS "clientSessionKey";
