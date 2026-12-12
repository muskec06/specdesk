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
);`;

export async function ensurePlatformSchema(db: Db): Promise<void> {
  await db.exec(PLATFORM_DDL);
}
