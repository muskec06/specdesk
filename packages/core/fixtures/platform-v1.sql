-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Platform tables as specdesk wrote them before sd_core.meta (platform schema 1, Phase 8
-- before D-116): no users.lang, no audit transitions. Used by the upgrade test (D-120).
CREATE SCHEMA sd_core;
CREATE TABLE sd_core.tenants (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sd_core.users (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  full_name text,
  password_hash text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_uq ON sd_core.users (lower(email));
CREATE TABLE sd_core.memberships (
  tenant_id uuid NOT NULL REFERENCES sd_core.tenants (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES sd_core.users (id) ON DELETE CASCADE,
  roles text[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (tenant_id, user_id)
);
CREATE TABLE sd_core.audit (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  user_id uuid,
  app text NOT NULL,
  object text NOT NULL,
  record_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('insert', 'update', 'delete')),
  changes jsonb NOT NULL DEFAULT '{}',
  at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO sd_core.tenants (id, name) VALUES ('0190a000-0000-7000-8000-000000000001', 'Old Co');
INSERT INTO sd_core.users (id, email, full_name)
  VALUES ('0190a000-0000-7000-8000-000000000002', 'old@example.test', 'Old User');
INSERT INTO sd_core.memberships (tenant_id, user_id, roles)
  VALUES ('0190a000-0000-7000-8000-000000000001', '0190a000-0000-7000-8000-000000000002', '{buyer}');
INSERT INTO sd_core.audit (id, tenant_id, app, object, record_id, action)
  VALUES ('0190a000-0000-7000-8000-000000000003', '0190a000-0000-7000-8000-000000000001',
    'purchasing', 'supplier', '0190a000-0000-7000-8000-000000000004', 'insert');
