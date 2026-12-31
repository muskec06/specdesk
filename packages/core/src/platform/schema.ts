// SPDX-License-Identifier: AGPL-3.0-or-later
import { AUDIT_CHAIN_DDL, sealAudit } from '../data/audit-chain.js';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';

/** Platform tables shared by every app in a database (D-029). Idempotent. */
export const PLATFORM_DDL = `
CREATE SCHEMA IF NOT EXISTS sd_core;
CREATE TABLE IF NOT EXISTS sd_core.meta (
  key text PRIMARY KEY,
  value text NOT NULL
);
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
ALTER TABLE sd_core.users ADD COLUMN IF NOT EXISTS integration boolean NOT NULL DEFAULT false;
ALTER TABLE sd_core.tokens ADD COLUMN IF NOT EXISTS use_count bigint NOT NULL DEFAULT 0;
ALTER TABLE sd_core.tokens ADD COLUMN IF NOT EXISTS objects jsonb;
ALTER TABLE sd_core.tokens ADD COLUMN IF NOT EXISTS rate_limit integer;
ALTER TABLE sd_core.tokens ADD COLUMN IF NOT EXISTS agent boolean NOT NULL DEFAULT false;
ALTER TABLE sd_core.audit ADD COLUMN IF NOT EXISTS proposal_id uuid;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'audit_action_check'
      AND pg_get_constraintdef(oid) LIKE '%erase%') THEN
    ALTER TABLE sd_core.audit DROP CONSTRAINT IF EXISTS audit_action_check;
    ALTER TABLE sd_core.audit ADD CONSTRAINT audit_action_check
      CHECK (action IN
        ('insert', 'update', 'delete', 'restore', 'transition', 'amend', 'approval', 'erase'));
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
ALTER TABLE sd_core.notifications ADD COLUMN IF NOT EXISTS words jsonb;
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
ALTER TABLE sd_core.outbox ADD COLUMN IF NOT EXISTS link text;
ALTER TABLE sd_core.outbox ADD COLUMN IF NOT EXISTS lang text;
ALTER TABLE sd_core.outbox ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'queued';
ALTER TABLE sd_core.outbox ADD COLUMN IF NOT EXISTS attempts int NOT NULL DEFAULT 0;
ALTER TABLE sd_core.outbox ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp();
ALTER TABLE sd_core.outbox ADD COLUMN IF NOT EXISTS last_error text;
ALTER TABLE sd_core.outbox ADD COLUMN IF NOT EXISTS response text;
UPDATE sd_core.outbox SET status = 'sent' WHERE sent_at IS NOT NULL AND status = 'queued';
CREATE INDEX IF NOT EXISTS outbox_due_idx ON sd_core.outbox (status, next_attempt_at);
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
  ON sd_core.saved_filters (tenant_id, user_id, app, object, lower(name));
CREATE TABLE IF NOT EXISTS sd_core.rate_windows (
  key text NOT NULL,
  window_start bigint NOT NULL,
  count integer NOT NULL,
  PRIMARY KEY (key, window_start)
);
CREATE TABLE IF NOT EXISTS sd_core.login_failures (
  key text NOT NULL,
  at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS login_failures_idx ON sd_core.login_failures (key, at);
CREATE TABLE IF NOT EXISTS sd_core.comments (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  app text NOT NULL,
  object text NOT NULL,
  record_id uuid NOT NULL,
  author_id uuid REFERENCES sd_core.users (id) ON DELETE SET NULL,
  body text NOT NULL,
  mentions uuid[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  edited_at timestamptz,
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS comments_record_idx
  ON sd_core.comments (tenant_id, app, object, record_id, created_at);
CREATE TABLE IF NOT EXISTS sd_core.assignments (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  app text NOT NULL,
  object text NOT NULL,
  record_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES sd_core.users (id) ON DELETE CASCADE,
  assigned_by uuid REFERENCES sd_core.users (id) ON DELETE SET NULL,
  due_date date,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  done_at timestamptz,
  done_by uuid REFERENCES sd_core.users (id) ON DELETE SET NULL,
  removed_at timestamptz,
  reminded_at timestamptz
);
CREATE INDEX IF NOT EXISTS assignments_record_idx
  ON sd_core.assignments (tenant_id, app, object, record_id);
CREATE INDEX IF NOT EXISTS assignments_user_idx
  ON sd_core.assignments (tenant_id, app, object, user_id)
  WHERE done_at IS NULL AND removed_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS assignments_open_uq
  ON sd_core.assignments (tenant_id, app, object, record_id, user_id)
  WHERE done_at IS NULL AND removed_at IS NULL;
CREATE TABLE IF NOT EXISTS sd_core.proposals (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  app text NOT NULL,
  object text NOT NULL,
  record_id uuid,
  operation text NOT NULL,
  transition text,
  base_version integer,
  "values" jsonb NOT NULL DEFAULT '{}',
  reason text NOT NULL,
  proposed_by uuid REFERENCES sd_core.users (id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'rejected')),
  decided_by uuid REFERENCES sd_core.users (id) ON DELETE SET NULL,
  decided_at timestamptz,
  note text,
  result_id uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposals_operation_check'
      AND pg_get_constraintdef(oid) LIKE '%send%') THEN
    ALTER TABLE sd_core.proposals DROP CONSTRAINT IF EXISTS proposals_operation_check;
    ALTER TABLE sd_core.proposals ADD CONSTRAINT proposals_operation_check
      CHECK (operation IN ('insert', 'update', 'transition', 'comment', 'amend', 'send'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS proposals_open_idx
  ON sd_core.proposals (tenant_id, app, status, created_at);
CREATE INDEX IF NOT EXISTS proposals_record_idx
  ON sd_core.proposals (tenant_id, app, object, record_id);
ALTER TABLE sd_core.saved_filters ADD COLUMN IF NOT EXISTS columns jsonb;
ALTER TABLE sd_core.saved_filters ADD COLUMN IF NOT EXISTS density text;
CREATE TABLE IF NOT EXISTS sd_core.list_defaults (
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES sd_core.users (id) ON DELETE CASCADE,
  app text NOT NULL,
  object text NOT NULL,
  filter_id uuid NOT NULL REFERENCES sd_core.saved_filters (id) ON DELETE CASCADE,
  PRIMARY KEY (tenant_id, user_id, app, object)
);
ALTER TABLE sd_core.memberships ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;
CREATE TABLE IF NOT EXISTS sd_core.password_links (
  id uuid PRIMARY KEY,
  token_hash text NOT NULL UNIQUE,
  kind text NOT NULL CHECK (kind IN ('invite', 'reset')),
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES sd_core.users (id) ON DELETE CASCADE,
  created_by uuid REFERENCES sd_core.users (id) ON DELETE SET NULL,
  shown boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS password_links_user_idx
  ON sd_core.password_links (user_id, created_at);
CREATE TABLE IF NOT EXISTS sd_core.report_mails (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES sd_core.users (id) ON DELETE CASCADE,
  app text NOT NULL,
  object text NOT NULL,
  view text NOT NULL,
  query text NOT NULL,
  every text NOT NULL CHECK (every IN ('day', 'week', 'month')),
  skip_empty boolean NOT NULL DEFAULT false,
  next_run_at timestamptz NOT NULL,
  last_sent_at timestamptz,
  problem text,
  UNIQUE (tenant_id, user_id, app, object, view, query)
);
CREATE INDEX IF NOT EXISTS report_mails_due_idx ON sd_core.report_mails (app, next_run_at);
ALTER TABLE sd_core.outbox ADD COLUMN IF NOT EXISTS html text;
ALTER TABLE sd_core.outbox ADD COLUMN IF NOT EXISTS file bytea;
ALTER TABLE sd_core.outbox ADD COLUMN IF NOT EXISTS file_name text;
ALTER TABLE sd_core.report_mails ADD COLUMN IF NOT EXISTS attach boolean NOT NULL DEFAULT false;
ALTER TABLE sd_core.report_mails ADD COLUMN IF NOT EXISTS format text NOT NULL DEFAULT 'xlsx'
  CHECK (format IN ('xlsx', 'pdf'));
CREATE TABLE IF NOT EXISTS sd_core.repeats (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES sd_core.users (id) ON DELETE CASCADE,
  app text NOT NULL,
  object text NOT NULL,
  record_id uuid NOT NULL,
  every text NOT NULL CHECK (every IN ('day', 'week', 'month', 'year')),
  step integer NOT NULL DEFAULT 1 CHECK (step BETWEEN 1 AND 99),
  starts_on date NOT NULL,
  ends_on date,
  skip text[] NOT NULL DEFAULT '{}',
  next_on date NOT NULL,
  last_id uuid,
  problem text,
  UNIQUE (tenant_id, app, object, record_id)
);
CREATE INDEX IF NOT EXISTS repeats_due_idx ON sd_core.repeats (app, next_on);
CREATE TABLE IF NOT EXISTS sd_core.approvals (
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  app text NOT NULL,
  object text NOT NULL,
  record_id uuid NOT NULL,
  transition text NOT NULL,
  user_id uuid NOT NULL REFERENCES sd_core.users (id) ON DELETE CASCADE,
  roles jsonb NOT NULL,
  version integer NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, app, object, record_id, transition, user_id)
);
ALTER TABLE sd_core.approvals ADD COLUMN IF NOT EXISTS behalf_of uuid
  REFERENCES sd_core.users (id) ON DELETE CASCADE;
ALTER TABLE sd_core.audit ADD COLUMN IF NOT EXISTS behalf_of uuid;
CREATE TABLE IF NOT EXISTS sd_core.stand_ins (
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES sd_core.users (id) ON DELETE CASCADE,
  stand_in_id uuid NOT NULL REFERENCES sd_core.users (id) ON DELETE CASCADE,
  from_date date NOT NULL,
  to_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);
CREATE INDEX IF NOT EXISTS stand_ins_by_idx ON sd_core.stand_ins (tenant_id, stand_in_id);
CREATE TABLE IF NOT EXISTS sd_core.calendar_feeds (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES sd_core.users (id) ON DELETE CASCADE,
  app text NOT NULL,
  object text NOT NULL,
  view text NOT NULL,
  query text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_read_at timestamptz
);
CREATE INDEX IF NOT EXISTS calendar_feeds_user_idx ON sd_core.calendar_feeds (tenant_id, user_id);
CREATE TABLE IF NOT EXISTS sd_core.imports (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  user_id uuid,
  app text NOT NULL,
  object text NOT NULL,
  file text NOT NULL,
  inserted integer NOT NULL DEFAULT 0,
  updated integer NOT NULL DEFAULT 0,
  at timestamptz NOT NULL DEFAULT now(),
  undone_at timestamptz,
  undone_by uuid
);
CREATE INDEX IF NOT EXISTS imports_object_idx ON sd_core.imports (tenant_id, app, object, at);
ALTER TABLE sd_core.audit ADD COLUMN IF NOT EXISTS import_id uuid;
CREATE INDEX IF NOT EXISTS audit_import_idx ON sd_core.audit (import_id) WHERE import_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS sd_core.reminders (
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  app text NOT NULL,
  object text NOT NULL,
  record_id uuid NOT NULL,
  name text NOT NULL,
  for_date date NOT NULL,
  PRIMARY KEY (tenant_id, app, object, record_id, name)
);
CREATE TABLE IF NOT EXISTS sd_core.organisations (
  tenant_id uuid PRIMARY KEY REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  address text,
  tax_no text,
  phone text,
  email text,
  website text,
  logo bytea,
  logo_type text,
  logo_tag text,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE sd_core.outbox ADD COLUMN IF NOT EXISTS reply_to text;
CREATE TABLE IF NOT EXISTS sd_core.sendings (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES sd_core.users (id) ON DELETE CASCADE,
  app text NOT NULL,
  object text NOT NULL,
  record_id uuid NOT NULL,
  view text NOT NULL,
  recipients text[] NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  file_name text NOT NULL,
  outbox_id uuid,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS sendings_record_idx
  ON sd_core.sendings (tenant_id, app, object, record_id);
CREATE INDEX IF NOT EXISTS sendings_user_idx ON sd_core.sendings (tenant_id, user_id, created_at);
ALTER TABLE sd_core.tenants ADD COLUMN IF NOT EXISTS second_step text[] NOT NULL DEFAULT '{}';
ALTER TABLE sd_core.tokens ADD COLUMN IF NOT EXISTS sso boolean NOT NULL DEFAULT false;
ALTER TABLE sd_core.tokens ADD COLUMN IF NOT EXISTS device text;
ALTER TABLE sd_core.tokens ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;
ALTER TABLE sd_core.tenants ADD COLUMN IF NOT EXISTS sign_in_mail boolean NOT NULL DEFAULT true;
CREATE INDEX IF NOT EXISTS tokens_user_idx ON sd_core.tokens (user_id);
CREATE TABLE IF NOT EXISTS sd_core.sign_ins (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES sd_core.users (id) ON DELETE CASCADE,
  tenant_id uuid REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('in', 'password', 'code')),
  device text,
  browser text,
  mailed boolean NOT NULL DEFAULT false,
  at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS sign_ins_user_idx ON sd_core.sign_ins (user_id, at);
CREATE TABLE IF NOT EXISTS sd_core.second_steps (
  user_id uuid PRIMARY KEY REFERENCES sd_core.users (id) ON DELETE CASCADE,
  secret text NOT NULL,
  confirmed_at timestamptz,
  last_step bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS sd_core.recovery_codes (
  user_id uuid NOT NULL REFERENCES sd_core.users (id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  used_at timestamptz,
  PRIMARY KEY (user_id, code_hash)
);
CREATE TABLE IF NOT EXISTS sd_core.keeping (
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  app text NOT NULL,
  object text NOT NULL,
  rule text NOT NULL,
  user_id uuid REFERENCES sd_core.users (id) ON DELETE SET NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, app, object)
);
CREATE TABLE IF NOT EXISTS sd_core.take_outs (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES sd_core.users (id) ON DELETE CASCADE,
  app text NOT NULL,
  status text NOT NULL CHECK (status IN ('running', 'ready', 'failed')),
  asked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  alive_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz,
  bytes bigint,
  files integer,
  missing integer,
  ticket_hash text,
  ticket_until timestamptz
);
CREATE INDEX IF NOT EXISTS take_outs_tenant_idx ON sd_core.take_outs (tenant_id, user_id);
CREATE INDEX IF NOT EXISTS audit_newest_idx ON sd_core.audit (tenant_id, app, object, at);
CREATE TABLE IF NOT EXISTS sd_core.email_rules (
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  app text NOT NULL,
  object text NOT NULL,
  name text NOT NULL,
  rule text NOT NULL,
  user_id uuid REFERENCES sd_core.users (id) ON DELETE SET NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, app, object, name)
);
ALTER TABLE sd_core.sendings ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE sd_core.sendings ADD COLUMN IF NOT EXISTS rule text;
ALTER TABLE sd_core.sendings ADD COLUMN IF NOT EXISTS written_at timestamptz;
ALTER TABLE sd_core.sendings DROP CONSTRAINT IF EXISTS sendings_status_check;
ALTER TABLE sd_core.sendings ADD CONSTRAINT sendings_status_check
  CHECK (status IN ('due', 'queued', 'sent', 'failed'));
CREATE INDEX IF NOT EXISTS sendings_due_idx ON sd_core.sendings (app, tenant_id, created_at) WHERE status = 'due';
CREATE INDEX IF NOT EXISTS sendings_written_idx ON sd_core.sendings (tenant_id, written_at) WHERE rule IS NOT NULL;
CREATE TABLE IF NOT EXISTS sd_core.watches (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  app text NOT NULL,
  object text NOT NULL,
  view text NOT NULL,
  measure text NOT NULL,
  key text NOT NULL,
  tone text CHECK (tone IN ('warning', 'danger')),
  value text NOT NULL,
  warning_since timestamptz,
  danger_since timestamptz,
  opened_at timestamptz,
  closed_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS watches_open_idx ON sd_core.watches
  (tenant_id, app, object, view, measure, key) WHERE closed_at IS NULL;
ALTER TABLE sd_core.watches ADD COLUMN IF NOT EXISTS muted_until timestamptz;
ALTER TABLE sd_core.watches ADD COLUMN IF NOT EXISTS muted_by uuid REFERENCES sd_core.users (id) ON DELETE SET NULL;
CREATE TABLE IF NOT EXISTS sd_core.signal_alerts (
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  app text NOT NULL,
  signal text NOT NULL,
  alert text NOT NULL,
  key text NOT NULL,
  since timestamptz NOT NULL,
  over_at timestamptz,
  PRIMARY KEY (tenant_id, app, signal, alert, key)
);
CREATE TABLE IF NOT EXISTS sd_core.signal_silence (
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  app text NOT NULL,
  object text NOT NULL,
  record_id uuid NOT NULL,
  muted_until timestamptz NOT NULL,
  muted_by uuid REFERENCES sd_core.users (id) ON DELETE SET NULL,
  PRIMARY KEY (tenant_id, app, object, record_id)
);
CREATE TABLE IF NOT EXISTS sd_core.signal_key_silence (
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  app text NOT NULL,
  signal text NOT NULL,
  key text NOT NULL,
  muted_until timestamptz NOT NULL,
  muted_by uuid REFERENCES sd_core.users (id) ON DELETE SET NULL,
  PRIMARY KEY (tenant_id, app, signal, key)
);
CREATE TABLE IF NOT EXISTS sd_core.signal_notices (
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  app text NOT NULL,
  signal text NOT NULL,
  alert text NOT NULL,
  told timestamptz[] NOT NULL,
  last_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, app, signal, alert)
);
CREATE TABLE IF NOT EXISTS sd_core.history_checks (
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  app text NOT NULL,
  checked_at timestamptz NOT NULL,
  records integer NOT NULL,
  misfits integer NOT NULL,
  found jsonb NOT NULL,
  PRIMARY KEY (tenant_id, app)
);
CREATE TABLE IF NOT EXISTS sd_core.old_names (
  app text NOT NULL,
  object text NOT NULL,
  field text NOT NULL,
  name text NOT NULL,
  label jsonb NOT NULL,
  PRIMARY KEY (app, object, field, name)
);
CREATE TABLE IF NOT EXISTS sd_core.renames (
  app text NOT NULL,
  object text NOT NULL,
  field text NOT NULL,
  was text NOT NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (app, object, field, was)
);${AUDIT_CHAIN_DDL}`;

/**
 * Version of the platform tables (D-120), kept in sd_core.meta. 1: before users.lang
 * and audit transitions (Phase 8); 2: Phase 9; 3: outbox retries (faz-11/01); 4: outbox
 * responses (faz-11/02); 5: integrations (faz-11/03a); 6: key rate limits
 * (faz-11/03b); 7: shared rate limits (faz-13/04a); 8: comments (faz-15/01a); 9: assignments (faz-15/02a); 10: proposals and agent keys (faz-15/05a); 11: list views (faz-16/03a);
 * 12: deactivated members and password links (faz-20/02a);
 * 13: audit of restores (faz-21/02a); 14: report emails (faz-21/03);
 * 15: records that come back (faz-23/03); 16: corrected records (faz-23/05); 17: reminders sent (faz-24/02); 18: approvals (faz-24/03b); 19: stand-ins (faz-24/03c);
 * 20: calendar addresses (faz-24/05);
 * 21: imports (faz-25/02b); 22: files of report emails (faz-25/01b); 23: details of the organisation (faz-25/04); 24: records sent by email (faz-25/05); 25: second step of the sign-in (faz-26/01a);
 * 26: sessions and sign-ins (faz-26/02); 27: erased personal data in the history (faz-26/03b); 28: keeping times (faz-26/04); 29: files with everything of an organisation (faz-26/05b);
 * 30: newest activity of an object (faz-27/02); 31: emails that go by themselves (faz-28/01); 32: numbers past their limit (faz-31/07a); 33: one of them silenced for a time (faz-31/07b); 34: chained history (faz-32/08); 35: alerts of signals (faz-34/06); 36: those of one record silenced for a time (faz-35/01b); 37: what the nightly look at the history found (faz-35/07); 38: the kind of file of a report email (faz-36/05); 39: notices of signals counted for all servers, keys silenced for a time (faz-36/06). Raise it with every change to
 * 40: what the titles of notices are made of (faz-38/05a); 41: labels of steps and options, for those that go (faz-38/05b); 42: what objects and fields were called before (faz-41/01).
 * PLATFORM_DDL, add the version to CHANGELOG.md and keep migrate/upgrade.test.ts green.
 */
export const PLATFORM_SCHEMA_VERSION = 42;

/** The platform schema whose history is chained; what is older gets its chain on the way in. */
export const CHAINED_SINCE = 34;

/** A database written by a newer specdesk; this build must not touch it. */
export class NewerDatabaseError extends Error {
  constructor(readonly found: number) {
    super(
      `database:sd_core.meta PL010 platform schema ${found} is newer than this specdesk (${PLATFORM_SCHEMA_VERSION})\n` +
        '  hint: run the specdesk release that wrote this database, or restore a backup made by this one',
    );
  }
}

/** Platform schema version of a database: 0 when empty, 1 before sd_core.meta existed. */
export async function platformSchemaVersion(db: Db): Promise<number> {
  const [r] = await db.query<{ meta: boolean; core: boolean }>(sql`
    SELECT to_regclass('sd_core.meta') IS NOT NULL AS meta,
           to_regclass('sd_core.tenants') IS NOT NULL AS core`);
  if (!r!.meta) return r!.core ? 1 : 0;
  const [v] = await db.query<{ value: string }>(
    sql`SELECT value FROM sd_core.meta WHERE key = 'platform_schema'`,
  );
  return v ? Number(v.value) : 1;
}

/** Refuses a database from a newer specdesk (D-120). */
export async function checkPlatformSchema(db: Db): Promise<number> {
  const found = await platformSchemaVersion(db);
  if (found > PLATFORM_SCHEMA_VERSION) throw new NewerDatabaseError(found);
  return found;
}

/** Creates or upgrades the platform tables and records their version. */
export async function ensurePlatformSchema(db: Db): Promise<void> {
  const found = await checkPlatformSchema(db);
  // Once, and told by the tables: a number set back by hand must not make the hashes anew.
  const [chained] = await db.query(
    sql`SELECT 1 AS x WHERE to_regclass('sd_core.audit_heads') IS NOT NULL`,
  );
  await db.exec(PLATFORM_DDL);
  if (found > 0 && !chained) await sealAudit(db);
  await db.query(sql`
    INSERT INTO sd_core.meta (key, value) VALUES ('platform_schema', ${String(PLATFORM_SCHEMA_VERSION)})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
}
