// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Db } from '../db/types.js';

/** Platform tables shared by every app in a database (D-029). Idempotent. */
export const PLATFORM_DDL = `
CREATE SCHEMA IF NOT EXISTS sd_core;
CREATE TABLE IF NOT EXISTS sd_core.tenants (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sd_core.users (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  full_name text,
  password_hash text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_uq ON sd_core.users (lower(email));
CREATE TABLE IF NOT EXISTS sd_core.memberships (
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES sd_core.users (id) ON DELETE CASCADE,
  roles text[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (tenant_id, user_id)
);
CREATE TABLE IF NOT EXISTS sd_core.tokens (
  id uuid PRIMARY KEY,
  token_hash text NOT NULL UNIQUE,
  kind text NOT NULL CHECK (kind IN ('session', 'api_key')),
  user_id uuid NOT NULL REFERENCES sd_core.users (id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  roles text[],
  name text,
  expires_at timestamptz,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sd_core.audit (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  user_id uuid,
  app text NOT NULL,
  object text NOT NULL,
  record_id uuid NOT NULL,
  action text NOT NULL,
  changes jsonb NOT NULL DEFAULT '{}',
  at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE sd_core.audit ADD COLUMN IF NOT EXISTS transition text;
ALTER TABLE sd_core.users ADD COLUMN IF NOT EXISTS lang text;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'audit_action_check'
      AND pg_get_constraintdef(oid) LIKE '%transition%') THEN
    ALTER TABLE sd_core.audit DROP CONSTRAINT IF EXISTS audit_action_check;
    ALTER TABLE sd_core.audit ADD CONSTRAINT audit_action_check
      CHECK (action IN ('insert', 'update', 'delete', 'transition'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS audit_record_idx ON sd_core.audit (tenant_id, app, object, record_id, at);
CREATE TABLE IF NOT EXISTS sd_core.saved_filters (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES sd_core.users (id) ON DELETE CASCADE,
  app text NOT NULL,
  object text NOT NULL,
  name text NOT NULL,
  query text NOT NULL,
  shared boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sd_core.notifications (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES sd_core.users (id) ON DELETE CASCADE,
  app text NOT NULL,
  object text NOT NULL,
  record_id uuid,
  title text NOT NULL,
  link text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  read_at timestamptz
);
CREATE INDEX IF NOT EXISTS notifications_user_idx
  ON sd_core.notifications (tenant_id, user_id, created_at);
CREATE TABLE IF NOT EXISTS sd_core.outbox (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  channel text NOT NULL,
  recipient text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  sent_at timestamptz
);
CREATE TABLE IF NOT EXISTS sd_core.jobs (
  app text NOT NULL,
  name text NOT NULL,
  cron text NOT NULL,
  next_run_at timestamptz NOT NULL,
  lease_owner text,
  lease_until timestamptz,
  last_run_at timestamptz,
  PRIMARY KEY (app, name)
);
CREATE TABLE IF NOT EXISTS sd_core.job_runs (
  id uuid PRIMARY KEY,
  app text NOT NULL,
  name text NOT NULL,
  tenant_id uuid,
  started_at timestamptz NOT NULL,
  duration_ms integer NOT NULL,
  status text NOT NULL CHECK (status IN ('ok', 'failed')),
  attempts integer NOT NULL,
  error text
);
CREATE INDEX IF NOT EXISTS job_runs_idx ON sd_core.job_runs (app, name, started_at);
CREATE UNIQUE INDEX IF NOT EXISTS saved_filters_name_uq
  ON sd_core.saved_filters (tenant_id, user_id, app, object, lower(name));`;

export async function ensurePlatformSchema(db: Db): Promise<void> {
  await db.exec(PLATFORM_DDL);
}
