-- SPDX-License-Identifier: AGPL-3.0-or-later
-- A whole database written by specdesk at commit d49704e (Phase 8, platform schema 1, before
-- sd_core.meta) for examples/purchasing: pg_dump --inserts after db apply, admin users and
-- two orders made through the API (one submitted). Used by the upgrade test (faz-13/05).

CREATE SCHEMA app_purchasing;

CREATE SCHEMA sd_core;

CREATE SCHEMA sd_meta;

CREATE TABLE app_purchasing.item (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    record_name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    version bigint DEFAULT 1 NOT NULL,
    deleted_at timestamp with time zone,
    item_code text NOT NULL,
    item_name text NOT NULL,
    unit text NOT NULL,
    default_supplier uuid,
    last_price numeric(18,4),
    description text,
    image jsonb,
    active boolean,
    CONSTRAINT item_item_code_chk CHECK ((char_length(item_code) <= 40)),
    CONSTRAINT item_item_name_chk CHECK ((char_length(item_name) <= 140)),
    CONSTRAINT item_last_price_chk CHECK ((last_price >= (0)::numeric)),
    CONSTRAINT item_unit_chk CHECK ((unit = ANY (ARRAY['pcs'::text, 'kg'::text, 'm'::text, 'l'::text, 'h'::text])))
);

CREATE TABLE app_purchasing.purchase_order (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    record_name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    version bigint DEFAULT 1 NOT NULL,
    deleted_at timestamp with time zone,
    supplier uuid NOT NULL,
    request uuid,
    order_date date NOT NULL,
    delivery_date date,
    status text,
    subtotal numeric(18,4),
    tax_total numeric(18,4),
    grand_total numeric(18,4),
    approved_by uuid,
    approved_at timestamp with time zone,
    notes text,
    CONSTRAINT purchase_order_status_chk CHECK ((status = ANY (ARRAY['draft'::text, 'pending_approval'::text, 'approved'::text, 'sent'::text, 'received'::text, 'cancelled'::text])))
);

CREATE TABLE app_purchasing.purchase_order__lines (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    parent_id uuid NOT NULL,
    idx integer NOT NULL,
    item uuid NOT NULL,
    qty numeric(18,3) NOT NULL,
    price numeric(18,4) NOT NULL,
    tax_rate numeric(5,2),
    amount numeric(18,4),
    CONSTRAINT purchase_order__lines_price_chk CHECK ((price >= (0)::numeric)),
    CONSTRAINT purchase_order__lines_qty_chk CHECK ((qty >= (0)::numeric)),
    CONSTRAINT purchase_order__lines_tax_rate_chk CHECK (((tax_rate >= (0)::numeric) AND (tax_rate <= (100)::numeric)))
);

CREATE TABLE app_purchasing.purchase_request (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    record_name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    version bigint DEFAULT 1 NOT NULL,
    deleted_at timestamp with time zone,
    subject text NOT NULL,
    request_date date NOT NULL,
    needed_by date,
    status text,
    reason text,
    estimated_total numeric(18,4),
    attachments jsonb,
    CONSTRAINT purchase_request_status_chk CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text, 'approved'::text, 'rejected'::text, 'ordered'::text]))),
    CONSTRAINT purchase_request_subject_chk CHECK ((char_length(subject) <= 140))
);

CREATE TABLE app_purchasing.purchase_request__lines (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    parent_id uuid NOT NULL,
    idx integer NOT NULL,
    item uuid NOT NULL,
    qty numeric(18,3) NOT NULL,
    estimated_price numeric(18,4),
    note text,
    CONSTRAINT purchase_request__lines_estimated_price_chk CHECK ((estimated_price >= (0)::numeric)),
    CONSTRAINT purchase_request__lines_note_chk CHECK ((char_length(note) <= 140)),
    CONSTRAINT purchase_request__lines_qty_chk CHECK ((qty >= (0)::numeric))
);

CREATE TABLE app_purchasing.supplier (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    record_name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    version bigint DEFAULT 1 NOT NULL,
    deleted_at timestamp with time zone,
    supplier_name text NOT NULL,
    tax_id text,
    email text,
    phone text,
    website text,
    address text,
    payment_terms_days bigint,
    active boolean,
    CONSTRAINT supplier_payment_terms_days_chk CHECK (((payment_terms_days >= 0) AND (payment_terms_days <= 365))),
    CONSTRAINT supplier_supplier_name_chk CHECK ((char_length(supplier_name) <= 140)),
    CONSTRAINT supplier_tax_id_chk CHECK ((char_length(tax_id) <= 20))
);

CREATE TABLE sd_core.audit (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    user_id uuid,
    app text NOT NULL,
    object text NOT NULL,
    record_id uuid NOT NULL,
    action text NOT NULL,
    changes jsonb DEFAULT '{}'::jsonb NOT NULL,
    at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    transition text,
    CONSTRAINT audit_action_check CHECK ((action = ANY (ARRAY['insert'::text, 'update'::text, 'delete'::text, 'transition'::text])))
);

CREATE TABLE sd_core.job_runs (
    id uuid NOT NULL,
    app text NOT NULL,
    name text NOT NULL,
    tenant_id uuid,
    started_at timestamp with time zone NOT NULL,
    duration_ms integer NOT NULL,
    status text NOT NULL,
    attempts integer NOT NULL,
    error text,
    CONSTRAINT job_runs_status_check CHECK ((status = ANY (ARRAY['ok'::text, 'failed'::text])))
);

CREATE TABLE sd_core.jobs (
    app text NOT NULL,
    name text NOT NULL,
    cron text NOT NULL,
    next_run_at timestamp with time zone NOT NULL,
    lease_owner text,
    lease_until timestamp with time zone,
    last_run_at timestamp with time zone
);

CREATE TABLE sd_core.memberships (
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    roles text[] DEFAULT '{}'::text[] NOT NULL
);

CREATE TABLE sd_core.notifications (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    app text NOT NULL,
    object text NOT NULL,
    record_id uuid,
    title text NOT NULL,
    link text,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    read_at timestamp with time zone
);

CREATE TABLE sd_core.outbox (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    channel text NOT NULL,
    recipient text NOT NULL,
    subject text NOT NULL,
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    sent_at timestamp with time zone
);

CREATE TABLE sd_core.saved_filters (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    app text NOT NULL,
    object text NOT NULL,
    name text NOT NULL,
    query text NOT NULL,
    shared boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE sd_core.tenants (
    id uuid NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE sd_core.tokens (
    id uuid NOT NULL,
    token_hash text NOT NULL,
    kind text NOT NULL,
    user_id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    roles text[],
    name text,
    expires_at timestamp with time zone,
    revoked_at timestamp with time zone,
    last_used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tokens_kind_check CHECK ((kind = ANY (ARRAY['session'::text, 'api_key'::text])))
);

CREATE TABLE sd_core.users (
    id uuid NOT NULL,
    email text NOT NULL,
    full_name text,
    password_hash text,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE sd_meta.schema_snapshot (
    schema_name text NOT NULL,
    snapshot jsonb NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE sd_meta.series (
    tenant_id uuid NOT NULL,
    key text NOT NULL,
    value bigint NOT NULL
);

INSERT INTO app_purchasing.item VALUES ('01a28a4f-8576-7000-89eb-3c99fe539064', '01a28a4f-2779-7000-a6ab-ecedb6d17b7a', '01a28a4f-8576-7000-89eb-3c99fe539064', '2026-12-18 17:59:57.04692+00', '01a28a4f-2980-7000-85b1-cc25c800adcd', '2026-12-18 17:59:57.089392+00', '01a28a4f-2980-7000-85b1-cc25c800adcd', 3, NULL, 'BOLT-10', 'Bolt M10', 'pcs', NULL, 2.0000, NULL, NULL, true);

INSERT INTO app_purchasing.purchase_order VALUES ('01a28a4f-8580-7000-9c1f-1d42413a3cc8', '01a28a4f-2779-7000-a6ab-ecedb6d17b7a', 'PO-2026-00001', '2026-12-18 17:59:57.056833+00', '01a28a4f-2980-7000-85b1-cc25c800adcd', '2026-12-18 17:59:57.077981+00', '01a28a4f-2980-7000-85b1-cc25c800adcd', 2, NULL, '01a28a4f-5138-7000-9a71-46a08f428a95', NULL, '2026-12-01', NULL, 'pending_approval', 125.0000, 25.0000, 150.0000, NULL, NULL, NULL);
INSERT INTO app_purchasing.purchase_order VALUES ('01a28a4f-85a1-7000-b2a0-91b41b284b89', '01a28a4f-2779-7000-a6ab-ecedb6d17b7a', 'PO-2026-00002', '2026-12-18 17:59:57.089392+00', '01a28a4f-2980-7000-85b1-cc25c800adcd', '2026-12-18 17:59:57.089392+00', '01a28a4f-2980-7000-85b1-cc25c800adcd', 1, NULL, '01a28a4f-5138-7000-9a71-46a08f428a95', NULL, '2026-12-02', NULL, 'draft', 6.0000, 1.2000, 7.2000, NULL, NULL, NULL);

INSERT INTO app_purchasing.purchase_order__lines VALUES ('01a28a4f-8586-7000-8ca6-8128cf68c733', '01a28a4f-2779-7000-a6ab-ecedb6d17b7a', '01a28a4f-8580-7000-9c1f-1d42413a3cc8', 0, '01a28a4f-8576-7000-89eb-3c99fe539064', 100.000, 1.2500, 20.00, 125.0000);
INSERT INTO app_purchasing.purchase_order__lines VALUES ('01a28a4f-85a3-7000-ac5e-0edcb00e2b3c', '01a28a4f-2779-7000-a6ab-ecedb6d17b7a', '01a28a4f-85a1-7000-b2a0-91b41b284b89', 0, '01a28a4f-8576-7000-89eb-3c99fe539064', 3.000, 2.0000, 20.00, 6.0000);

INSERT INTO app_purchasing.supplier VALUES ('01a28a4f-5138-7000-9a71-46a08f428a95', '01a28a4f-2779-7000-a6ab-ecedb6d17b7a', 'SUP-00001', '2026-12-18 17:59:43.673169+00', '01a28a4f-2980-7000-85b1-cc25c800adcd', '2026-12-18 17:59:43.673169+00', '01a28a4f-2980-7000-85b1-cc25c800adcd', 1, NULL, 'Old Supplier', 'TX-1', NULL, NULL, NULL, NULL, 45, true);

INSERT INTO sd_core.audit VALUES ('01a28a4f-513d-7000-97a0-873fda0d283c', '01a28a4f-2779-7000-a6ab-ecedb6d17b7a', '01a28a4f-2980-7000-85b1-cc25c800adcd', 'purchasing', 'supplier', '01a28a4f-5138-7000-9a71-46a08f428a95', 'insert', '{"active": [null, true], "tax_id": [null, "TX-1"], "supplier_name": [null, "Old Supplier"], "payment_terms_days": [null, 45]}', '2026-12-18 17:59:43.677574+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a28a4f-8579-7000-935b-37152ef96d7d', '01a28a4f-2779-7000-a6ab-ecedb6d17b7a', '01a28a4f-2980-7000-85b1-cc25c800adcd', 'purchasing', 'item', '01a28a4f-8576-7000-89eb-3c99fe539064', 'insert', '{"unit": [null, "pcs"], "active": [null, true], "item_code": [null, "BOLT-10"], "item_name": [null, "Bolt M10"]}', '2026-12-18 17:59:57.049285+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a28a4f-8588-7000-98d3-f381cd3c0b2c', '01a28a4f-2779-7000-a6ab-ecedb6d17b7a', '01a28a4f-2980-7000-85b1-cc25c800adcd', 'purchasing', 'purchase_order', '01a28a4f-8580-7000-9c1f-1d42413a3cc8', 'insert', '{"lines": [0, 1], "status": [null, "draft"], "subtotal": [null, "125.0000"], "supplier": [null, "01a28a4f-5138-7000-9a71-46a08f428a95"], "tax_total": [null, "25.0000"], "order_date": [null, "2026-12-01"], "grand_total": [null, "150.0000"]}', '2026-12-18 17:59:57.06523+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a28a4f-858c-7000-9490-c520914f71fc', '01a28a4f-2779-7000-a6ab-ecedb6d17b7a', '01a28a4f-2980-7000-85b1-cc25c800adcd', 'purchasing', 'item', '01a28a4f-8576-7000-89eb-3c99fe539064', 'update', '{"last_price": [null, "1.2500"]}', '2026-12-18 17:59:57.068267+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a28a4f-8599-7000-86dd-474d7da9a963', '01a28a4f-2779-7000-a6ab-ecedb6d17b7a', '01a28a4f-2980-7000-85b1-cc25c800adcd', 'purchasing', 'purchase_order', '01a28a4f-8580-7000-9c1f-1d42413a3cc8', 'transition', '{"status": ["draft", "pending_approval"]}', '2026-12-18 17:59:57.081609+00', 'submit');
INSERT INTO sd_core.audit VALUES ('01a28a4f-85a5-7000-b148-9b1ee4138b49', '01a28a4f-2779-7000-a6ab-ecedb6d17b7a', '01a28a4f-2980-7000-85b1-cc25c800adcd', 'purchasing', 'purchase_order', '01a28a4f-85a1-7000-b2a0-91b41b284b89', 'insert', '{"lines": [0, 1], "status": [null, "draft"], "subtotal": [null, "6.0000"], "supplier": [null, "01a28a4f-5138-7000-9a71-46a08f428a95"], "tax_total": [null, "1.2000"], "order_date": [null, "2026-12-02"], "grand_total": [null, "7.2000"]}', '2026-12-18 17:59:57.093533+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a28a4f-85a7-7000-81a5-96960bb0b619', '01a28a4f-2779-7000-a6ab-ecedb6d17b7a', '01a28a4f-2980-7000-85b1-cc25c800adcd', 'purchasing', 'item', '01a28a4f-8576-7000-89eb-3c99fe539064', 'update', '{"last_price": ["1.2500", "2.0000"]}', '2026-12-18 17:59:57.095535+00', NULL);

INSERT INTO sd_core.memberships VALUES ('01a28a4f-2779-7000-a6ab-ecedb6d17b7a', '01a28a4f-2980-7000-85b1-cc25c800adcd', '{buyer,approver,requester}');

INSERT INTO sd_core.tenants VALUES ('01a28a4f-2779-7000-a6ab-ecedb6d17b7a', 'Old Co', '2026-12-18 17:59:32.98625+00');

INSERT INTO sd_core.tokens VALUES ('01a28a4f-512c-7000-be3c-aa90675f107c', 'c21519f1e0531b4269c8bb01dbd01de7b7c875ec34a3f5c49345c976a14c8992', 'session', '01a28a4f-2980-7000-85b1-cc25c800adcd', '01a28a4f-2779-7000-a6ab-ecedb6d17b7a', NULL, NULL, '2027-01-01 17:59:43.66+00', NULL, '2026-12-18 17:59:43.671266+00', '2026-12-18 17:59:43.661169+00');
INSERT INTO sd_core.tokens VALUES ('01a28a4f-6746-7000-ac9b-e354914b93dd', 'c07d726dbd25a6506b1715a940c420a0abedb41398e89b8885a57301f146e7ea', 'session', '01a28a4f-2980-7000-85b1-cc25c800adcd', '01a28a4f-2779-7000-a6ab-ecedb6d17b7a', NULL, NULL, '2027-01-01 17:59:49.318+00', NULL, '2026-12-18 17:59:49.360976+00', '2026-12-18 17:59:49.318733+00');
INSERT INTO sd_core.tokens VALUES ('01a28a4f-70e7-7000-850e-a7c1ddcb94d3', '327d13f450877a17e92593d02f6c8ff0dc1de9e99c54206bedf2937114c2a6ba', 'session', '01a28a4f-2980-7000-85b1-cc25c800adcd', '01a28a4f-2779-7000-a6ab-ecedb6d17b7a', NULL, NULL, '2027-01-01 17:59:51.783+00', NULL, '2026-12-18 17:59:51.791186+00', '2026-12-18 17:59:51.783884+00');
INSERT INTO sd_core.tokens VALUES ('01a28a4f-856d-7000-b69a-5a275289ac6e', '2e7293b4ead1c9f029fb7c27612895758d842179d5e3ec66238e2255b4319b1a', 'session', '01a28a4f-2980-7000-85b1-cc25c800adcd', '01a28a4f-2779-7000-a6ab-ecedb6d17b7a', NULL, NULL, '2027-01-01 17:59:57.037+00', NULL, '2026-12-18 17:59:57.088715+00', '2026-12-18 17:59:57.037903+00');

INSERT INTO sd_core.users VALUES ('01a28a4f-2980-7000-85b1-cc25c800adcd', 'old@example.test', 'Old User', 'scrypt$16384$8$1$iesXpdIH+yh5ZGajQv4hHg==$J9XetC3/huCCHOvMUa4d/P3UD1GRBv0iM7uHQcH1wNU=', true, '2026-12-18 17:59:33.536929+00');

INSERT INTO sd_meta.schema_snapshot VALUES ('app_purchasing', '{"schema": "app_purchasing", "tables": [{"name": "item", "object": "item", "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "record_name", "type": "text", "system": true, "nullable": false}, {"name": "created_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "created_by", "type": "uuid", "system": true, "nullable": true}, {"name": "updated_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "updated_by", "type": "uuid", "system": true, "nullable": true}, {"name": "version", "type": "int8", "system": true, "default": "1", "nullable": false}, {"name": "deleted_at", "type": "timestamptz", "system": true, "nullable": true}, {"name": "item_code", "type": "text", "check": {"expr": "char_length(\"item_code\") <= 40", "name": "item_item_code_chk"}, "system": false, "nullable": false}, {"name": "item_name", "type": "text", "check": {"expr": "char_length(\"item_name\") <= 140", "name": "item_item_name_chk"}, "system": false, "nullable": false}, {"name": "unit", "type": "text", "check": {"expr": "\"unit\" IN (''pcs'', ''kg'', ''m'', ''l'', ''h'')", "name": "item_unit_chk"}, "system": false, "nullable": false}, {"name": "default_supplier", "type": "uuid", "system": false, "nullable": true, "references": {"name": "item_default_supplier_fk", "table": "supplier", "onDelete": "restrict"}}, {"name": "last_price", "type": "numeric(18,4)", "check": {"expr": "\"last_price\" >= 0", "name": "item_last_price_chk"}, "system": false, "nullable": true}, {"name": "description", "type": "text", "system": false, "nullable": true}, {"name": "image", "type": "jsonb", "system": false, "nullable": true}, {"name": "active", "type": "boolean", "system": false, "nullable": true}], "indexes": [{"name": "item_record_name_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "record_name"]}, {"name": "item_item_code_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "item_code"]}, {"name": "item_item_name_idx", "unique": false, "columns": ["tenant_id", "item_name"]}, {"name": "item_default_supplier_idx", "unique": false, "columns": ["tenant_id", "default_supplier"]}], "primaryKey": "id"}, {"name": "purchase_order", "object": "purchase_order", "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "record_name", "type": "text", "system": true, "nullable": false}, {"name": "created_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "created_by", "type": "uuid", "system": true, "nullable": true}, {"name": "updated_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "updated_by", "type": "uuid", "system": true, "nullable": true}, {"name": "version", "type": "int8", "system": true, "default": "1", "nullable": false}, {"name": "deleted_at", "type": "timestamptz", "system": true, "nullable": true}, {"name": "supplier", "type": "uuid", "system": false, "nullable": false, "references": {"name": "purchase_order_supplier_fk", "table": "supplier", "onDelete": "restrict"}}, {"name": "request", "type": "uuid", "system": false, "nullable": true, "references": {"name": "purchase_order_request_fk", "table": "purchase_request", "onDelete": "restrict"}}, {"name": "order_date", "type": "date", "system": false, "nullable": false}, {"name": "delivery_date", "type": "date", "system": false, "nullable": true}, {"name": "status", "type": "text", "check": {"expr": "\"status\" IN (''draft'', ''pending_approval'', ''approved'', ''sent'', ''received'', ''cancelled'')", "name": "purchase_order_status_chk"}, "system": false, "nullable": true}, {"name": "subtotal", "type": "numeric(18,4)", "system": false, "computed": "sum(lines.amount)", "nullable": true}, {"name": "tax_total", "type": "numeric(18,4)", "system": false, "computed": "sum(lines.amount * lines.tax_rate / 100)", "nullable": true}, {"name": "grand_total", "type": "numeric(18,4)", "system": false, "computed": "subtotal + tax_total", "nullable": true}, {"name": "approved_by", "type": "uuid", "system": false, "nullable": true, "references": {"name": "purchase_order_approved_by_fk", "table": "users", "schema": "sd_core", "onDelete": "restrict"}}, {"name": "approved_at", "type": "timestamptz", "system": false, "nullable": true}, {"name": "notes", "type": "text", "system": false, "nullable": true}], "indexes": [{"name": "purchase_order_record_name_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "record_name"]}, {"name": "purchase_order_supplier_idx", "unique": false, "columns": ["tenant_id", "supplier"]}, {"name": "purchase_order_request_idx", "unique": false, "columns": ["tenant_id", "request"]}, {"name": "purchase_order_order_date_idx", "unique": false, "columns": ["tenant_id", "order_date"]}, {"name": "purchase_order_status_idx", "unique": false, "columns": ["tenant_id", "status"]}, {"name": "purchase_order_approved_by_idx", "unique": false, "columns": ["tenant_id", "approved_by"]}], "primaryKey": "id"}, {"name": "purchase_order__lines", "object": "purchase_order", "parent": {"field": "lines", "table": "purchase_order"}, "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "parent_id", "type": "uuid", "system": true, "nullable": false, "references": {"name": "purchase_order__lines_parent_id_fk", "table": "purchase_order", "onDelete": "cascade"}}, {"name": "idx", "type": "int4", "system": true, "nullable": false}, {"name": "item", "type": "uuid", "system": false, "nullable": false, "references": {"name": "purchase_order__lines_item_fk", "table": "item", "onDelete": "restrict"}}, {"name": "qty", "type": "numeric(18,3)", "check": {"expr": "\"qty\" >= 0", "name": "purchase_order__lines_qty_chk"}, "system": false, "nullable": false}, {"name": "price", "type": "numeric(18,4)", "check": {"expr": "\"price\" >= 0", "name": "purchase_order__lines_price_chk"}, "system": false, "nullable": false}, {"name": "tax_rate", "type": "numeric(5,2)", "check": {"expr": "\"tax_rate\" >= 0 AND \"tax_rate\" <= 100", "name": "purchase_order__lines_tax_rate_chk"}, "system": false, "nullable": true}, {"name": "amount", "type": "numeric(18,4)", "system": false, "computed": "qty * price", "nullable": true}], "indexes": [{"name": "purchase_order__lines_parent_id_idx", "unique": true, "columns": ["parent_id", "idx"]}, {"name": "purchase_order__lines_item_idx", "unique": false, "columns": ["tenant_id", "item"]}], "primaryKey": "id"}, {"name": "purchase_request", "object": "purchase_request", "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "record_name", "type": "text", "system": true, "nullable": false}, {"name": "created_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "created_by", "type": "uuid", "system": true, "nullable": true}, {"name": "updated_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "updated_by", "type": "uuid", "system": true, "nullable": true}, {"name": "version", "type": "int8", "system": true, "default": "1", "nullable": false}, {"name": "deleted_at", "type": "timestamptz", "system": true, "nullable": true}, {"name": "subject", "type": "text", "check": {"expr": "char_length(\"subject\") <= 140", "name": "purchase_request_subject_chk"}, "system": false, "nullable": false}, {"name": "request_date", "type": "date", "system": false, "nullable": false}, {"name": "needed_by", "type": "date", "system": false, "nullable": true}, {"name": "status", "type": "text", "check": {"expr": "\"status\" IN (''draft'', ''submitted'', ''approved'', ''rejected'', ''ordered'')", "name": "purchase_request_status_chk"}, "system": false, "nullable": true}, {"name": "reason", "type": "text", "system": false, "nullable": true}, {"name": "estimated_total", "type": "numeric(18,4)", "system": false, "computed": "sum(lines.qty * lines.estimated_price)", "nullable": true}, {"name": "attachments", "type": "jsonb", "system": false, "nullable": true}], "indexes": [{"name": "purchase_request_record_name_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "record_name"]}], "primaryKey": "id"}, {"name": "purchase_request__lines", "object": "purchase_request", "parent": {"field": "lines", "table": "purchase_request"}, "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "parent_id", "type": "uuid", "system": true, "nullable": false, "references": {"name": "purchase_request__lines_parent_id_fk", "table": "purchase_request", "onDelete": "cascade"}}, {"name": "idx", "type": "int4", "system": true, "nullable": false}, {"name": "item", "type": "uuid", "system": false, "nullable": false, "references": {"name": "purchase_request__lines_item_fk", "table": "item", "onDelete": "restrict"}}, {"name": "qty", "type": "numeric(18,3)", "check": {"expr": "\"qty\" >= 0", "name": "purchase_request__lines_qty_chk"}, "system": false, "nullable": false}, {"name": "estimated_price", "type": "numeric(18,4)", "check": {"expr": "\"estimated_price\" >= 0", "name": "purchase_request__lines_estimated_price_chk"}, "system": false, "nullable": true}, {"name": "note", "type": "text", "check": {"expr": "char_length(\"note\") <= 140", "name": "purchase_request__lines_note_chk"}, "system": false, "nullable": true}], "indexes": [{"name": "purchase_request__lines_parent_id_idx", "unique": true, "columns": ["parent_id", "idx"]}, {"name": "purchase_request__lines_item_idx", "unique": false, "columns": ["tenant_id", "item"]}], "primaryKey": "id"}, {"name": "supplier", "object": "supplier", "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "record_name", "type": "text", "system": true, "nullable": false}, {"name": "created_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "created_by", "type": "uuid", "system": true, "nullable": true}, {"name": "updated_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "updated_by", "type": "uuid", "system": true, "nullable": true}, {"name": "version", "type": "int8", "system": true, "default": "1", "nullable": false}, {"name": "deleted_at", "type": "timestamptz", "system": true, "nullable": true}, {"name": "supplier_name", "type": "text", "check": {"expr": "char_length(\"supplier_name\") <= 140", "name": "supplier_supplier_name_chk"}, "system": false, "nullable": false}, {"name": "tax_id", "type": "text", "check": {"expr": "char_length(\"tax_id\") <= 20", "name": "supplier_tax_id_chk"}, "system": false, "nullable": true}, {"name": "email", "type": "text", "system": false, "nullable": true}, {"name": "phone", "type": "text", "system": false, "nullable": true}, {"name": "website", "type": "text", "system": false, "nullable": true}, {"name": "address", "type": "text", "system": false, "nullable": true}, {"name": "payment_terms_days", "type": "int8", "check": {"expr": "\"payment_terms_days\" >= 0 AND \"payment_terms_days\" <= 365", "name": "supplier_payment_terms_days_chk"}, "system": false, "nullable": true}, {"name": "active", "type": "boolean", "system": false, "nullable": true}], "indexes": [{"name": "supplier_record_name_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "record_name"]}, {"name": "supplier_supplier_name_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "supplier_name"]}, {"name": "supplier_tax_id_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "tax_id"]}], "primaryKey": "id"}]}', '2026-12-18 17:59:32.396605+00');

INSERT INTO sd_meta.series VALUES ('01a28a4f-2779-7000-a6ab-ecedb6d17b7a', 'supplier:SUP-{#####}', 1);
INSERT INTO sd_meta.series VALUES ('01a28a4f-2779-7000-a6ab-ecedb6d17b7a', 'purchase_order:PO-2026-{#####}', 2);

ALTER TABLE ONLY app_purchasing.item
    ADD CONSTRAINT item_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app_purchasing.purchase_order__lines
    ADD CONSTRAINT purchase_order__lines_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app_purchasing.purchase_order
    ADD CONSTRAINT purchase_order_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app_purchasing.purchase_request__lines
    ADD CONSTRAINT purchase_request__lines_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app_purchasing.purchase_request
    ADD CONSTRAINT purchase_request_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app_purchasing.supplier
    ADD CONSTRAINT supplier_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.audit
    ADD CONSTRAINT audit_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.job_runs
    ADD CONSTRAINT job_runs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.jobs
    ADD CONSTRAINT jobs_pkey PRIMARY KEY (app, name);

ALTER TABLE ONLY sd_core.memberships
    ADD CONSTRAINT memberships_pkey PRIMARY KEY (tenant_id, user_id);

ALTER TABLE ONLY sd_core.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.outbox
    ADD CONSTRAINT outbox_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.saved_filters
    ADD CONSTRAINT saved_filters_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.tenants
    ADD CONSTRAINT tenants_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.tokens
    ADD CONSTRAINT tokens_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.tokens
    ADD CONSTRAINT tokens_token_hash_key UNIQUE (token_hash);

ALTER TABLE ONLY sd_core.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_meta.schema_snapshot
    ADD CONSTRAINT schema_snapshot_pkey PRIMARY KEY (schema_name);

ALTER TABLE ONLY sd_meta.series
    ADD CONSTRAINT series_pkey PRIMARY KEY (tenant_id, key);

CREATE INDEX item_default_supplier_idx ON app_purchasing.item USING btree (tenant_id, default_supplier);

CREATE UNIQUE INDEX item_item_code_uq ON app_purchasing.item USING btree (tenant_id, item_code) WHERE (deleted_at IS NULL);

CREATE INDEX item_item_name_idx ON app_purchasing.item USING btree (tenant_id, item_name);

CREATE UNIQUE INDEX item_record_name_uq ON app_purchasing.item USING btree (tenant_id, record_name) WHERE (deleted_at IS NULL);

CREATE INDEX purchase_order__lines_item_idx ON app_purchasing.purchase_order__lines USING btree (tenant_id, item);

CREATE UNIQUE INDEX purchase_order__lines_parent_id_idx ON app_purchasing.purchase_order__lines USING btree (parent_id, idx);

CREATE INDEX purchase_order_approved_by_idx ON app_purchasing.purchase_order USING btree (tenant_id, approved_by);

CREATE INDEX purchase_order_order_date_idx ON app_purchasing.purchase_order USING btree (tenant_id, order_date);

CREATE UNIQUE INDEX purchase_order_record_name_uq ON app_purchasing.purchase_order USING btree (tenant_id, record_name) WHERE (deleted_at IS NULL);

CREATE INDEX purchase_order_request_idx ON app_purchasing.purchase_order USING btree (tenant_id, request);

CREATE INDEX purchase_order_status_idx ON app_purchasing.purchase_order USING btree (tenant_id, status);

CREATE INDEX purchase_order_supplier_idx ON app_purchasing.purchase_order USING btree (tenant_id, supplier);

CREATE INDEX purchase_request__lines_item_idx ON app_purchasing.purchase_request__lines USING btree (tenant_id, item);

CREATE UNIQUE INDEX purchase_request__lines_parent_id_idx ON app_purchasing.purchase_request__lines USING btree (parent_id, idx);

CREATE UNIQUE INDEX purchase_request_record_name_uq ON app_purchasing.purchase_request USING btree (tenant_id, record_name) WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX supplier_record_name_uq ON app_purchasing.supplier USING btree (tenant_id, record_name) WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX supplier_supplier_name_uq ON app_purchasing.supplier USING btree (tenant_id, supplier_name) WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX supplier_tax_id_uq ON app_purchasing.supplier USING btree (tenant_id, tax_id) WHERE (deleted_at IS NULL);

CREATE INDEX audit_record_idx ON sd_core.audit USING btree (tenant_id, app, object, record_id, at);

CREATE INDEX job_runs_idx ON sd_core.job_runs USING btree (app, name, started_at);

CREATE INDEX notifications_user_idx ON sd_core.notifications USING btree (tenant_id, user_id, created_at);

CREATE UNIQUE INDEX saved_filters_name_uq ON sd_core.saved_filters USING btree (tenant_id, user_id, app, object, lower(name));

CREATE UNIQUE INDEX users_email_uq ON sd_core.users USING btree (lower(email));

ALTER TABLE ONLY app_purchasing.item
    ADD CONSTRAINT item_default_supplier_fk FOREIGN KEY (default_supplier) REFERENCES app_purchasing.supplier(id) ON DELETE RESTRICT;

ALTER TABLE ONLY app_purchasing.purchase_order__lines
    ADD CONSTRAINT purchase_order__lines_item_fk FOREIGN KEY (item) REFERENCES app_purchasing.item(id) ON DELETE RESTRICT;

ALTER TABLE ONLY app_purchasing.purchase_order__lines
    ADD CONSTRAINT purchase_order__lines_parent_id_fk FOREIGN KEY (parent_id) REFERENCES app_purchasing.purchase_order(id) ON DELETE CASCADE;

ALTER TABLE ONLY app_purchasing.purchase_order
    ADD CONSTRAINT purchase_order_approved_by_fk FOREIGN KEY (approved_by) REFERENCES sd_core.users(id) ON DELETE RESTRICT;

ALTER TABLE ONLY app_purchasing.purchase_order
    ADD CONSTRAINT purchase_order_request_fk FOREIGN KEY (request) REFERENCES app_purchasing.purchase_request(id) ON DELETE RESTRICT;

ALTER TABLE ONLY app_purchasing.purchase_order
    ADD CONSTRAINT purchase_order_supplier_fk FOREIGN KEY (supplier) REFERENCES app_purchasing.supplier(id) ON DELETE RESTRICT;

ALTER TABLE ONLY app_purchasing.purchase_request__lines
    ADD CONSTRAINT purchase_request__lines_item_fk FOREIGN KEY (item) REFERENCES app_purchasing.item(id) ON DELETE RESTRICT;

ALTER TABLE ONLY app_purchasing.purchase_request__lines
    ADD CONSTRAINT purchase_request__lines_parent_id_fk FOREIGN KEY (parent_id) REFERENCES app_purchasing.purchase_request(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.memberships
    ADD CONSTRAINT memberships_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.memberships
    ADD CONSTRAINT memberships_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.notifications
    ADD CONSTRAINT notifications_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.outbox
    ADD CONSTRAINT outbox_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.saved_filters
    ADD CONSTRAINT saved_filters_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.saved_filters
    ADD CONSTRAINT saved_filters_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.tokens
    ADD CONSTRAINT tokens_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.tokens
    ADD CONSTRAINT tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

