-- ════════════════════════════════════════════════════════════
--  Webinar → GHL Marketplace App — schema
--  Idempotent: safe to run repeatedly (used by migrate.js).
-- ════════════════════════════════════════════════════════════

-- Agency-level installs (Target User: Company). Stores the company
-- token used to MINT per-location tokens on demand. For purely
-- sub-account installs this table may stay empty.
CREATE TABLE IF NOT EXISTS installations (
  company_id        TEXT PRIMARY KEY,
  access_token_enc  TEXT NOT NULL,
  refresh_token_enc TEXT,
  expires_at        TIMESTAMPTZ NOT NULL,
  scopes            TEXT,
  user_type         TEXT,                       -- 'Company'
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Per-location record: OAuth tokens (for Location installs, or minted
-- from an agency token) PLUS the per-location app configuration.
CREATE TABLE IF NOT EXISTS locations (
  location_id              TEXT PRIMARY KEY,
  company_id               TEXT,                -- owning agency, if known
  installed                BOOLEAN NOT NULL DEFAULT TRUE,

  -- OAuth
  access_token_enc         TEXT,
  refresh_token_enc        TEXT,
  expires_at               TIMESTAMPTZ,
  scopes                   TEXT,
  user_type                TEXT,                -- 'Location'

  -- Display / config
  name                     TEXT,
  webinarjam_api_key_enc   TEXT,
  pipeline_id              TEXT,
  stage_registered_id      TEXT,
  workflow_registration    TEXT,
  workflow_attended        TEXT,
  workflow_no_show         TEXT,
  workflow_replay          TEXT,

  -- Per-location webhook auth token (random, rotatable)
  webhook_token            TEXT NOT NULL,

  -- Whether we've created the webinar custom fields in this location
  custom_fields_provisioned BOOLEAN NOT NULL DEFAULT FALSE,

  -- Per-webinar / per-schedule workflow overrides (array of objects)
  webinar_overrides        JSONB NOT NULL DEFAULT '[]'::jsonb,

  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_locations_company ON locations (company_id);

-- Additive migration for DBs created before `webinar_overrides` existed.
ALTER TABLE locations ADD COLUMN IF NOT EXISTS webinar_overrides JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Persisted event log (survives restarts; one row per inbound webhook).
CREATE TABLE IF NOT EXISTS events (
  id           BIGSERIAL PRIMARY KEY,
  location_id  TEXT NOT NULL,
  kind         TEXT,                -- registration | attended | no_show | replay | unhandled
  trigger      TEXT,
  email        TEXT,
  name         TEXT,
  webinar_name TEXT,
  webinar_id   TEXT,
  status       TEXT,                -- queued | retrying | ok | warn | error
  message      TEXT,
  attempts     INT NOT NULL DEFAULT 0,
  payload      JSONB,
  pipeline     JSONB,               -- step-by-step trace returned by the handler
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_events_location_time
  ON events (location_id, created_at DESC);

-- Additive migrations for DBs created before these columns existed.
ALTER TABLE events ADD COLUMN IF NOT EXISTS pipeline JSONB;
ALTER TABLE events ADD COLUMN IF NOT EXISTS attempts INT NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- ─── Durable job queue (replaces the file-based queue) ───────
-- One row per pending webhook job. The worker claims due jobs with
-- SKIP LOCKED so multiple app instances can share the queue safely.
CREATE TABLE IF NOT EXISTS jobs (
  id           TEXT PRIMARY KEY,           -- uuid
  event_id     BIGINT NOT NULL,            -- the events row this job updates
  location_id  TEXT NOT NULL,
  kind         TEXT,
  trigger      TEXT,
  email        TEXT,
  name         TEXT,
  webinar_name TEXT,
  webinar_id   TEXT,
  payload      JSONB,
  attempts     INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 3,
  next_attempt TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error   TEXT,
  locked_at    TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_jobs_ready ON jobs (next_attempt) WHERE locked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_jobs_location ON jobs (location_id);
