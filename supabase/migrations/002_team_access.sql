ALTER TABLE egg.consultants
  ADD COLUMN IF NOT EXISTS username text,
  ADD COLUMN IF NOT EXISTS invite_hash text,
  ADD COLUMN IF NOT EXISTS invite_expires bigint,
  ADD COLUMN IF NOT EXISTS mfa_pending text,
  ADD COLUMN IF NOT EXISTS mfa_secret text,
  ADD COLUMN IF NOT EXISTS mfa_step bigint NOT NULL DEFAULT -1,
  ADD COLUMN IF NOT EXISTS recovery_hash text;

CREATE UNIQUE INDEX IF NOT EXISTS egg_consultant_username ON egg.consultants(username);
