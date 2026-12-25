-- SPDX-License-Identifier: AGPL-3.0-or-later
-- A database written by specdesk 0.2.0 for examples/purchasing (scripts/release-fixture.mjs).


CREATE SCHEMA app_purchasing;

CREATE SCHEMA sd_core;

CREATE SCHEMA sd_meta;

CREATE TABLE app_purchasing.contact (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    record_name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    version bigint DEFAULT 1 NOT NULL,
    deleted_at timestamp with time zone,
    full_name text NOT NULL,
    job_title text,
    email text,
    phone text,
    active boolean,
    supplier uuid,
    CONSTRAINT contact_full_name_chk CHECK ((char_length(full_name) <= 140)),
    CONSTRAINT contact_job_title_chk CHECK ((char_length(job_title) <= 140))
);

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

CREATE TABLE sd_core.login_failures (
    key text NOT NULL,
    at bigint NOT NULL
);

CREATE TABLE sd_core.memberships (
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    roles text[] DEFAULT '{}'::text[] NOT NULL
);

CREATE TABLE sd_core.meta (
    key text NOT NULL,
    value text NOT NULL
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
    sent_at timestamp with time zone,
    link text,
    lang text,
    status text DEFAULT 'queued'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_attempt_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    last_error text,
    response text
);

CREATE TABLE sd_core.rate_windows (
    key text NOT NULL,
    window_start bigint NOT NULL,
    count integer NOT NULL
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
    use_count bigint DEFAULT 0 NOT NULL,
    objects jsonb,
    rate_limit integer,
    CONSTRAINT tokens_kind_check CHECK ((kind = ANY (ARRAY['session'::text, 'api_key'::text])))
);

CREATE TABLE sd_core.users (
    id uuid NOT NULL,
    email text NOT NULL,
    full_name text,
    password_hash text,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    lang text,
    integration boolean DEFAULT false NOT NULL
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

INSERT INTO app_purchasing.item VALUES ('01a2ac4f-fbf3-7000-aa65-6679c6b19f02', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-fbf3-7000-aa65-6679c6b19f02', '2026-12-25 08:27:32.723304+00', '01a2ac4f-eca0-7000-81f1-18233688068a', '2026-12-25 08:27:32.869043+00', '01a2ac4f-eca0-7000-81f1-18233688068a', 6, NULL, 'BOLT-8', 'Bolt M8 "zinc"', 'pcs', '01a2ac4f-fbe9-7000-8bad-6935c6b0bbaa', 1.2500, NULL, '{"id": "01a2ac4f-fc04-7000-99d5-85b356a896b4", "name": "bolt.png", "size": 70, "type": "image/png"}', true);
INSERT INTO app_purchasing.item VALUES ('01a2ac4f-fbfe-7000-968d-4fba3a6ce200', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-fbfe-7000-968d-4fba3a6ce200', '2026-12-25 08:27:32.734379+00', '01a2ac4f-eca0-7000-81f1-18233688068a', '2026-12-25 08:27:32.869043+00', '01a2ac4f-eca0-7000-81f1-18233688068a', 5, NULL, 'NUT-8', 'Nut M8, 100 pcs'' box', 'pcs', '01a2ac4f-fbe9-7000-8bad-6935c6b0bbaa', 2.2500, NULL, NULL, true);

INSERT INTO app_purchasing.purchase_order VALUES ('01a2ac4f-fc1a-7000-9093-47f3a9aba3ce', '01a2ac4f-ec9e-7000-9824-412117f560dc', 'PO-2026-00001', '2026-12-25 08:27:32.762622+00', '01a2ac4f-eca0-7000-81f1-18233688068a', '2026-12-25 08:27:32.823701+00', '01a2ac4f-eca0-7000-81f1-18233688068a', 5, NULL, '01a2ac4f-fbe9-7000-8bad-6935c6b0bbaa', NULL, '2026-12-25', '2030-01-31', 'received', 64.5000, 12.9000, 77.4000, '01a2ac4f-f053-7000-b157-d64b5a7edcba', '2026-12-25 08:27:32.801+00', NULL);
INSERT INTO app_purchasing.purchase_order VALUES ('01a2ac4f-fc5d-7000-adac-33ed6611729e', '01a2ac4f-ec9e-7000-9824-412117f560dc', 'PO-2026-00002', '2026-12-25 08:27:32.82939+00', '01a2ac4f-eca0-7000-81f1-18233688068a', '2026-12-25 08:27:32.848766+00', '01a2ac4f-eca0-7000-81f1-18233688068a', 2, NULL, '01a2ac4f-fbe9-7000-8bad-6935c6b0bbaa', NULL, '2026-12-25', '2030-01-31', 'pending_approval', 203.7600, 40.7500, 244.5100, NULL, NULL, NULL);
INSERT INTO app_purchasing.purchase_order VALUES ('01a2ac4f-fc78-7000-b54a-da22e57a432b', '01a2ac4f-ec9e-7000-9824-412117f560dc', 'PO-2026-00003', '2026-12-25 08:27:32.856975+00', '01a2ac4f-eca0-7000-81f1-18233688068a', '2026-12-25 08:27:32.856975+00', '01a2ac4f-eca0-7000-81f1-18233688068a', 1, NULL, '01a2ac4f-fbe9-7000-8bad-6935c6b0bbaa', NULL, '2026-12-25', '2030-01-31', 'draft', 15.5000, 3.1000, 18.6000, NULL, NULL, NULL);
INSERT INTO app_purchasing.purchase_order VALUES ('01a2ac4f-fc84-7000-8e27-e45026e3eda1', '01a2ac4f-ec9e-7000-9824-412117f560dc', 'PO-2026-00004', '2026-12-25 08:27:32.869043+00', '01a2ac4f-eca0-7000-81f1-18233688068a', '2026-12-25 08:27:32.888845+00', '01a2ac4f-eca0-7000-81f1-18233688068a', 2, '2026-12-25 08:27:32.888845+00', '01a2ac4f-fbe9-7000-8bad-6935c6b0bbaa', NULL, '2026-12-25', '2030-01-31', 'draft', 3.5000, 0.7000, 4.2000, NULL, NULL, NULL);

INSERT INTO app_purchasing.purchase_order__lines VALUES ('01a2ac4f-fc21-7000-9b18-036a65441bd7', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-fc1a-7000-9093-47f3a9aba3ce', 0, '01a2ac4f-fbf3-7000-aa65-6679c6b19f02', 3.000, 10.2500, 20.00, 30.7500);
INSERT INTO app_purchasing.purchase_order__lines VALUES ('01a2ac4f-fc21-7001-8d1a-6fc38f127765', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-fc1a-7000-9093-47f3a9aba3ce', 1, '01a2ac4f-fbfe-7000-968d-4fba3a6ce200', 3.000, 11.2500, 20.00, 33.7500);
INSERT INTO app_purchasing.purchase_order__lines VALUES ('01a2ac4f-fc5f-7000-b821-c1f1857ed573', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-fc5d-7000-adac-33ed6611729e', 0, '01a2ac4f-fbf3-7000-aa65-6679c6b19f02', 2.500, 40.2500, 20.00, 100.6300);
INSERT INTO app_purchasing.purchase_order__lines VALUES ('01a2ac4f-fc60-7000-9e26-5287e1f82ad7', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-fc5d-7000-adac-33ed6611729e', 1, '01a2ac4f-fbfe-7000-968d-4fba3a6ce200', 2.500, 41.2500, 20.00, 103.1300);
INSERT INTO app_purchasing.purchase_order__lines VALUES ('01a2ac4f-fc7a-7000-aa98-802f442ec0af', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-fc78-7000-b54a-da22e57a432b', 0, '01a2ac4f-fbf3-7000-aa65-6679c6b19f02', 1.000, 7.2500, 20.00, 7.2500);
INSERT INTO app_purchasing.purchase_order__lines VALUES ('01a2ac4f-fc7b-7000-80bb-967749435ab5', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-fc78-7000-b54a-da22e57a432b', 1, '01a2ac4f-fbfe-7000-968d-4fba3a6ce200', 1.000, 8.2500, 20.00, 8.2500);
INSERT INTO app_purchasing.purchase_order__lines VALUES ('01a2ac4f-fc86-7000-8e65-3e0b43c77a2b', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-fc84-7000-8e27-e45026e3eda1', 0, '01a2ac4f-fbf3-7000-aa65-6679c6b19f02', 1.000, 1.2500, 20.00, 1.2500);
INSERT INTO app_purchasing.purchase_order__lines VALUES ('01a2ac4f-fc87-7000-9be7-d87926c9117a', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-fc84-7000-8e27-e45026e3eda1', 1, '01a2ac4f-fbfe-7000-968d-4fba3a6ce200', 1.000, 2.2500, 20.00, 2.2500);

INSERT INTO app_purchasing.purchase_request VALUES ('01a2ac4f-fc0d-7000-99c7-35ac93d89c45', '01a2ac4f-ec9e-7000-9824-412117f560dc', 'PR-2026-00001', '2026-12-25 08:27:32.749283+00', '01a2ac4f-eca0-7000-81f1-18233688068a', '2026-12-25 08:27:32.749283+00', '01a2ac4f-eca0-7000-81f1-18233688068a', 1, NULL, 'Bolts for the workshop', '2026-12-25', NULL, 'draft', NULL, 0.0000, NULL);

INSERT INTO app_purchasing.purchase_request__lines VALUES ('01a2ac4f-fc12-7000-b1ca-f0b84f719769', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-fc0d-7000-99c7-35ac93d89c45', 0, '01a2ac4f-fbf3-7000-aa65-6679c6b19f02', 10.000, NULL, 'soon');

INSERT INTO app_purchasing.supplier VALUES ('01a2ac4f-fbe9-7000-8bad-6935c6b0bbaa', '01a2ac4f-ec9e-7000-9824-412117f560dc', 'SUP-00001', '2026-12-25 08:27:32.713481+00', '01a2ac4f-eca0-7000-81f1-18233688068a', '2026-12-25 08:27:32.713481+00', '01a2ac4f-eca0-7000-81f1-18233688068a', 1, NULL, 'Müller & Söhne GmbH', NULL, 'info@mueller.test', NULL, NULL, 'Hafenstraße 1
20457 Hamburg', 30, true);

INSERT INTO sd_core.audit VALUES ('01a2ac4f-fbed-7000-b610-7c2da0946f45', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'supplier', '01a2ac4f-fbe9-7000-8bad-6935c6b0bbaa', 'insert', '{"email": [null, "info@mueller.test"], "active": [null, true], "address": [null, "Hafenstraße 1\n20457 Hamburg"], "supplier_name": [null, "Müller & Söhne GmbH"], "payment_terms_days": [null, 30]}', '2026-12-25 08:27:32.718238+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fbf8-7000-9fb1-0149873f9ac5', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'item', '01a2ac4f-fbf3-7000-aa65-6679c6b19f02', 'insert', '{"unit": [null, "pcs"], "active": [null, true], "item_code": [null, "BOLT-8"], "item_name": [null, "Bolt M8 \"zinc\""], "default_supplier": [null, "01a2ac4f-fbe9-7000-8bad-6935c6b0bbaa"]}', '2026-12-25 08:27:32.728777+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fbff-7000-adfd-5c7a967ca7dc', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'item', '01a2ac4f-fbfe-7000-968d-4fba3a6ce200', 'insert', '{"unit": [null, "pcs"], "active": [null, true], "item_code": [null, "NUT-8"], "item_name": [null, "Nut M8, 100 pcs'' box"], "default_supplier": [null, "01a2ac4f-fbe9-7000-8bad-6935c6b0bbaa"]}', '2026-12-25 08:27:32.735678+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc07-7000-a48e-5a17cd14061f', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'item', '01a2ac4f-fbf3-7000-aa65-6679c6b19f02', 'update', '{"image": [null, {"id": "01a2ac4f-fc04-7000-99d5-85b356a896b4", "name": "bolt.png", "size": 70, "type": "image/png"}]}', '2026-12-25 08:27:32.743893+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc15-7000-8630-aaad3d1853ec', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'purchase_request', '01a2ac4f-fc0d-7000-99c7-35ac93d89c45', 'insert', '{"lines": [0, 1], "status": [null, "draft"], "subject": [null, "Bolts for the workshop"], "request_date": [null, "2026-12-25"], "estimated_total": [null, "0.0000"]}', '2026-12-25 08:27:32.758059+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc23-7000-84f7-ea352985387e', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'purchase_order', '01a2ac4f-fc1a-7000-9093-47f3a9aba3ce', 'insert', '{"lines": [0, 2], "status": [null, "draft"], "subtotal": [null, "64.5000"], "supplier": [null, "01a2ac4f-fbe9-7000-8bad-6935c6b0bbaa"], "tax_total": [null, "12.9000"], "order_date": [null, "2026-12-25"], "grand_total": [null, "77.4000"], "delivery_date": [null, "2030-01-31"]}', '2026-12-25 08:27:32.771371+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc28-7000-93c0-e0b3f609da0a', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'item', '01a2ac4f-fbf3-7000-aa65-6679c6b19f02', 'update', '{"last_price": [null, "10.2500"]}', '2026-12-25 08:27:32.776664+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc29-7000-a56b-f82b049212f0', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'item', '01a2ac4f-fbfe-7000-968d-4fba3a6ce200', 'update', '{"last_price": [null, "11.2500"]}', '2026-12-25 08:27:32.778096+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc38-7000-99df-a7265a10e46f', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'purchase_order', '01a2ac4f-fc1a-7000-9093-47f3a9aba3ce', 'transition', '{"status": ["draft", "pending_approval"]}', '2026-12-25 08:27:32.792887+00', 'submit');
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc44-7000-98f7-d8eac6fad6aa', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-f053-7000-b157-d64b5a7edcba', 'purchasing', 'purchase_order', '01a2ac4f-fc1a-7000-9093-47f3a9aba3ce', 'transition', '{"status": ["pending_approval", "approved"], "approved_at": [null, "2026-12-25T08:27:32.801Z"], "approved_by": [null, "01a2ac4f-f053-7000-b157-d64b5a7edcba"]}', '2026-12-25 08:27:32.804545+00', 'approve');
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc4f-7000-9e29-a1479eca0c9b', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'purchase_order', '01a2ac4f-fc1a-7000-9093-47f3a9aba3ce', 'transition', '{"status": ["approved", "sent"]}', '2026-12-25 08:27:32.815421+00', 'send');
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc59-7000-83b9-638edf223a8e', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'purchase_order', '01a2ac4f-fc1a-7000-9093-47f3a9aba3ce', 'transition', '{"status": ["sent", "received"]}', '2026-12-25 08:27:32.82571+00', 'receive');
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc61-7000-9f8e-4d9a112c6496', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'purchase_order', '01a2ac4f-fc5d-7000-adac-33ed6611729e', 'insert', '{"lines": [0, 2], "status": [null, "draft"], "subtotal": [null, "203.7600"], "supplier": [null, "01a2ac4f-fbe9-7000-8bad-6935c6b0bbaa"], "tax_total": [null, "40.7500"], "order_date": [null, "2026-12-25"], "grand_total": [null, "244.5100"], "delivery_date": [null, "2030-01-31"]}', '2026-12-25 08:27:32.833504+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc63-7000-b4c7-adff5c29b6db', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'item', '01a2ac4f-fbf3-7000-aa65-6679c6b19f02', 'update', '{"last_price": ["10.2500", "40.2500"]}', '2026-12-25 08:27:32.835732+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc69-7000-9898-669003fd6559', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'item', '01a2ac4f-fbfe-7000-968d-4fba3a6ce200', 'update', '{"last_price": ["11.2500", "41.2500"]}', '2026-12-25 08:27:32.841669+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc72-7000-885c-c1849c89caf2', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'purchase_order', '01a2ac4f-fc5d-7000-adac-33ed6611729e', 'transition', '{"status": ["draft", "pending_approval"]}', '2026-12-25 08:27:32.850592+00', 'submit');
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc7c-7000-a615-b0886d161fc3', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'purchase_order', '01a2ac4f-fc78-7000-b54a-da22e57a432b', 'insert', '{"lines": [0, 2], "status": [null, "draft"], "subtotal": [null, "15.5000"], "supplier": [null, "01a2ac4f-fbe9-7000-8bad-6935c6b0bbaa"], "tax_total": [null, "3.1000"], "order_date": [null, "2026-12-25"], "grand_total": [null, "18.6000"], "delivery_date": [null, "2030-01-31"]}', '2026-12-25 08:27:32.860211+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc7d-7000-a759-4a37cf416d5c', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'item', '01a2ac4f-fbf3-7000-aa65-6679c6b19f02', 'update', '{"last_price": ["40.2500", "7.2500"]}', '2026-12-25 08:27:32.861751+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc7e-7000-b344-1e7bade1416d', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'item', '01a2ac4f-fbfe-7000-968d-4fba3a6ce200', 'update', '{"last_price": ["41.2500", "8.2500"]}', '2026-12-25 08:27:32.863116+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc88-7000-9e5d-de09df522eae', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'purchase_order', '01a2ac4f-fc84-7000-8e27-e45026e3eda1', 'insert', '{"lines": [0, 2], "status": [null, "draft"], "subtotal": [null, "3.5000"], "supplier": [null, "01a2ac4f-fbe9-7000-8bad-6935c6b0bbaa"], "tax_total": [null, "0.7000"], "order_date": [null, "2026-12-25"], "grand_total": [null, "4.2000"], "delivery_date": [null, "2030-01-31"]}', '2026-12-25 08:27:32.872549+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc8b-7000-9fef-93f7a1db1330', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'item', '01a2ac4f-fbf3-7000-aa65-6679c6b19f02', 'update', '{"last_price": ["7.2500", "1.2500"]}', '2026-12-25 08:27:32.8761+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc8d-7000-86bf-5063b0c55ecd', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'item', '01a2ac4f-fbfe-7000-968d-4fba3a6ce200', 'update', '{"last_price": ["8.2500", "2.2500"]}', '2026-12-25 08:27:32.878012+00', NULL);
INSERT INTO sd_core.audit VALUES ('01a2ac4f-fc99-7000-8bfe-4cdbdc6141e8', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'purchase_order', '01a2ac4f-fc84-7000-8e27-e45026e3eda1', 'delete', '{}', '2026-12-25 08:27:32.889611+00', NULL);

INSERT INTO sd_core.memberships VALUES ('01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', '{requester,buyer,approver,admin}');
INSERT INTO sd_core.memberships VALUES ('01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-f053-7000-b157-d64b5a7edcba', '{approver}');
INSERT INTO sd_core.memberships VALUES ('01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-f6f2-7000-8f17-160354ba19b1', '{buyer}');

INSERT INTO sd_core.meta VALUES ('platform_schema', '7');

INSERT INTO sd_core.notifications VALUES ('01a2ac4f-fc3a-7000-af44-3e88c10c4376', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-f053-7000-b157-d64b5a7edcba', 'purchasing', 'purchase_order', '01a2ac4f-fc1a-7000-9093-47f3a9aba3ce', 'PO-2026-00001 (77.40) needs approval', '/purchase_order/01a2ac4f-fc1a-7000-9093-47f3a9aba3ce', '2026-12-25 08:27:32.794843+00', NULL);
INSERT INTO sd_core.notifications VALUES ('01a2ac4f-fc45-7000-9320-db57d2bbbcb3', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'purchase_order', '01a2ac4f-fc1a-7000-9093-47f3a9aba3ce', 'PO-2026-00001 was approved', '/purchase_order/01a2ac4f-fc1a-7000-9093-47f3a9aba3ce', '2026-12-25 08:27:32.805813+00', NULL);
INSERT INTO sd_core.notifications VALUES ('01a2ac4f-fc73-7000-9bfe-9ce00100017b', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-f053-7000-b157-d64b5a7edcba', 'purchasing', 'purchase_order', '01a2ac4f-fc5d-7000-adac-33ed6611729e', 'PO-2026-00002 (244.51) needs approval', '/purchase_order/01a2ac4f-fc5d-7000-adac-33ed6611729e', '2026-12-25 08:27:32.851787+00', NULL);

INSERT INTO sd_core.saved_filters VALUES ('01a2ac4f-fc9d-7000-912d-4b9698273b05', '01a2ac4f-ec9e-7000-9824-412117f560dc', '01a2ac4f-eca0-7000-81f1-18233688068a', 'purchasing', 'purchase_order', 'Big ones', 'grand_total%5Bgte%5D=100&sort=-grand_total', true, '2026-12-25 08:27:32.893672+00', '2026-12-25 08:27:32.893672+00');

INSERT INTO sd_core.tenants VALUES ('01a2ac4f-ec9e-7000-9824-412117f560dc', 'Old Ltd', '2026-12-25 08:27:28.799202+00');

INSERT INTO sd_core.tokens VALUES ('01a2ac4f-f705-7000-91da-56593ce9d5ca', '714df1b589397c6c7ca6d5fbd583cb2eff18c3b6b1ed93ef08e7760d18171289', 'api_key', '01a2ac4f-f6f2-7000-8f17-160354ba19b1', '01a2ac4f-ec9e-7000-9824-412117f560dc', '{buyer}', 'shop', NULL, NULL, NULL, '2026-12-25 08:27:31.462057+00', 0, '{"read": ["supplier"]}', NULL);
INSERT INTO sd_core.tokens VALUES ('01a2ac4f-fbe1-7000-bdb4-698696b26115', 'b12bc888144497229339ed6f281c3c07a42ce040d87ea2edba5c002772f9c15e', 'session', '01a2ac4f-f053-7000-b157-d64b5a7edcba', '01a2ac4f-ec9e-7000-9824-412117f560dc', NULL, NULL, '2027-01-08 08:27:32.705+00', NULL, '2026-12-25 08:27:32.80094+00', '2026-12-25 08:27:32.705963+00', 2, NULL, NULL);
INSERT INTO sd_core.tokens VALUES ('01a2ac4f-fb8f-7000-8008-957f5766e918', '8b59f1fc8927e18ae7d4064615bf0d94da682ebd97078b0bd8282c4796345048', 'session', '01a2ac4f-eca0-7000-81f1-18233688068a', '01a2ac4f-ec9e-7000-9824-412117f560dc', NULL, NULL, '2027-01-08 08:27:32.623+00', NULL, '2026-12-25 08:27:32.899585+00', '2026-12-25 08:27:32.624077+00', 21, NULL, NULL);
INSERT INTO sd_core.tokens VALUES ('01a2ac4f-fca4-7000-91a7-27cc4eb869fa', '5b0b75f51f213bd4963bee7452021cb7bac58f29b40a299c0a696931d10e11d1', 'api_key', '01a2ac4f-eca0-7000-81f1-18233688068a', '01a2ac4f-ec9e-7000-9824-412117f560dc', '{requester,buyer,approver,admin}', 'script', NULL, NULL, NULL, '2026-12-25 08:27:32.9008+00', 0, NULL, NULL);

INSERT INTO sd_core.users VALUES ('01a2ac4f-f053-7000-b157-d64b5a7edcba', 'ann@example.test', 'Ann Approver', 'scrypt$16384$8$1$FyoPt0iU3GIatAD5A3wzXg==$QoTzuaeZsvSlDLfN4G1/JOSFGIa7IzuD36bsYbsTWk4=', true, '2026-12-25 08:27:29.806715+00', NULL, false);
INSERT INTO sd_core.users VALUES ('01a2ac4f-f6f2-7000-8f17-160354ba19b1', 'shop@01a2ac4f.integration.invalid', 'shop', NULL, true, '2026-12-25 08:27:31.443959+00', NULL, true);
INSERT INTO sd_core.users VALUES ('01a2ac4f-eca0-7000-81f1-18233688068a', 'old@example.test', NULL, 'scrypt$16384$8$1$aZTQ4/PbWb+LsoLYhFYsxg==$P4lTsMMDCCbz7Hmc8FK4GA8+ODfmrPH3AYpJ2Afb2+Q=', true, '2026-12-25 08:27:28.854213+00', 'tr', false);

INSERT INTO sd_meta.schema_snapshot VALUES ('app_purchasing', '{"schema": "app_purchasing", "tables": [{"name": "contact", "object": "contact", "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "record_name", "type": "text", "system": true, "nullable": false}, {"name": "created_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "created_by", "type": "uuid", "system": true, "nullable": true}, {"name": "updated_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "updated_by", "type": "uuid", "system": true, "nullable": true}, {"name": "version", "type": "int8", "system": true, "default": "1", "nullable": false}, {"name": "deleted_at", "type": "timestamptz", "system": true, "nullable": true}, {"name": "full_name", "type": "text", "check": {"expr": "char_length(\"full_name\") <= 140", "name": "contact_full_name_chk"}, "system": false, "nullable": false}, {"name": "job_title", "type": "text", "check": {"expr": "char_length(\"job_title\") <= 140", "name": "contact_job_title_chk"}, "system": false, "nullable": true}, {"name": "email", "type": "text", "system": false, "nullable": true}, {"name": "phone", "type": "text", "system": false, "nullable": true}, {"name": "active", "type": "boolean", "system": false, "nullable": true}, {"name": "supplier", "type": "uuid", "system": false, "nullable": true, "references": {"name": "contact_supplier_fk", "table": "supplier", "onDelete": "restrict"}}], "indexes": [{"name": "contact_record_name_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "record_name"]}, {"name": "contact_full_name_idx", "unique": false, "columns": ["tenant_id", "full_name"]}, {"name": "contact_supplier_idx", "unique": false, "columns": ["tenant_id", "supplier"]}], "primaryKey": "id"}, {"name": "item", "object": "item", "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "record_name", "type": "text", "system": true, "nullable": false}, {"name": "created_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "created_by", "type": "uuid", "system": true, "nullable": true}, {"name": "updated_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "updated_by", "type": "uuid", "system": true, "nullable": true}, {"name": "version", "type": "int8", "system": true, "default": "1", "nullable": false}, {"name": "deleted_at", "type": "timestamptz", "system": true, "nullable": true}, {"name": "item_code", "type": "text", "check": {"expr": "char_length(\"item_code\") <= 40", "name": "item_item_code_chk"}, "system": false, "nullable": false}, {"name": "item_name", "type": "text", "check": {"expr": "char_length(\"item_name\") <= 140", "name": "item_item_name_chk"}, "system": false, "nullable": false}, {"name": "unit", "type": "text", "check": {"expr": "\"unit\" IN (''pcs'', ''kg'', ''m'', ''l'', ''h'')", "name": "item_unit_chk"}, "system": false, "nullable": false}, {"name": "default_supplier", "type": "uuid", "system": false, "nullable": true, "references": {"name": "item_default_supplier_fk", "table": "supplier", "onDelete": "restrict"}}, {"name": "last_price", "type": "numeric(18,4)", "check": {"expr": "\"last_price\" >= 0", "name": "item_last_price_chk"}, "system": false, "nullable": true}, {"name": "description", "type": "text", "system": false, "nullable": true}, {"name": "image", "type": "jsonb", "system": false, "nullable": true}, {"name": "active", "type": "boolean", "system": false, "nullable": true}], "indexes": [{"name": "item_record_name_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "record_name"]}, {"name": "item_item_code_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "item_code"]}, {"name": "item_item_name_idx", "unique": false, "columns": ["tenant_id", "item_name"]}, {"name": "item_default_supplier_idx", "unique": false, "columns": ["tenant_id", "default_supplier"]}], "primaryKey": "id"}, {"name": "purchase_order", "object": "purchase_order", "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "record_name", "type": "text", "system": true, "nullable": false}, {"name": "created_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "created_by", "type": "uuid", "system": true, "nullable": true}, {"name": "updated_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "updated_by", "type": "uuid", "system": true, "nullable": true}, {"name": "version", "type": "int8", "system": true, "default": "1", "nullable": false}, {"name": "deleted_at", "type": "timestamptz", "system": true, "nullable": true}, {"name": "supplier", "type": "uuid", "system": false, "nullable": false, "references": {"name": "purchase_order_supplier_fk", "table": "supplier", "onDelete": "restrict"}}, {"name": "request", "type": "uuid", "system": false, "nullable": true, "references": {"name": "purchase_order_request_fk", "table": "purchase_request", "onDelete": "restrict"}}, {"name": "order_date", "type": "date", "system": false, "nullable": false}, {"name": "delivery_date", "type": "date", "system": false, "nullable": true}, {"name": "status", "type": "text", "check": {"expr": "\"status\" IN (''draft'', ''pending_approval'', ''approved'', ''sent'', ''received'', ''cancelled'')", "name": "purchase_order_status_chk"}, "system": false, "nullable": true}, {"name": "subtotal", "type": "numeric(18,4)", "system": false, "computed": "sum(lines.amount)", "nullable": true}, {"name": "tax_total", "type": "numeric(18,4)", "system": false, "computed": "sum(lines.amount * lines.tax_rate / 100)", "nullable": true}, {"name": "grand_total", "type": "numeric(18,4)", "system": false, "computed": "subtotal + tax_total", "nullable": true}, {"name": "approved_by", "type": "uuid", "system": false, "nullable": true, "references": {"name": "purchase_order_approved_by_fk", "table": "users", "schema": "sd_core", "onDelete": "restrict"}}, {"name": "approved_at", "type": "timestamptz", "system": false, "nullable": true}, {"name": "notes", "type": "text", "system": false, "nullable": true}], "indexes": [{"name": "purchase_order_record_name_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "record_name"]}, {"name": "purchase_order_supplier_idx", "unique": false, "columns": ["tenant_id", "supplier"]}, {"name": "purchase_order_request_idx", "unique": false, "columns": ["tenant_id", "request"]}, {"name": "purchase_order_order_date_idx", "unique": false, "columns": ["tenant_id", "order_date"]}, {"name": "purchase_order_status_idx", "unique": false, "columns": ["tenant_id", "status"]}, {"name": "purchase_order_approved_by_idx", "unique": false, "columns": ["tenant_id", "approved_by"]}], "primaryKey": "id"}, {"name": "purchase_order__lines", "object": "purchase_order", "parent": {"field": "lines", "table": "purchase_order"}, "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "parent_id", "type": "uuid", "system": true, "nullable": false, "references": {"name": "purchase_order__lines_parent_id_fk", "table": "purchase_order", "onDelete": "cascade"}}, {"name": "idx", "type": "int4", "system": true, "nullable": false}, {"name": "item", "type": "uuid", "system": false, "nullable": false, "references": {"name": "purchase_order__lines_item_fk", "table": "item", "onDelete": "restrict"}}, {"name": "qty", "type": "numeric(18,3)", "check": {"expr": "\"qty\" >= 0", "name": "purchase_order__lines_qty_chk"}, "system": false, "nullable": false}, {"name": "price", "type": "numeric(18,4)", "check": {"expr": "\"price\" >= 0", "name": "purchase_order__lines_price_chk"}, "system": false, "nullable": false}, {"name": "tax_rate", "type": "numeric(5,2)", "check": {"expr": "\"tax_rate\" >= 0 AND \"tax_rate\" <= 100", "name": "purchase_order__lines_tax_rate_chk"}, "system": false, "nullable": true}, {"name": "amount", "type": "numeric(18,4)", "system": false, "computed": "qty * price", "nullable": true}], "indexes": [{"name": "purchase_order__lines_parent_id_idx", "unique": true, "columns": ["parent_id", "idx"]}, {"name": "purchase_order__lines_item_idx", "unique": false, "columns": ["tenant_id", "item"]}], "primaryKey": "id"}, {"name": "purchase_request", "object": "purchase_request", "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "record_name", "type": "text", "system": true, "nullable": false}, {"name": "created_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "created_by", "type": "uuid", "system": true, "nullable": true}, {"name": "updated_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "updated_by", "type": "uuid", "system": true, "nullable": true}, {"name": "version", "type": "int8", "system": true, "default": "1", "nullable": false}, {"name": "deleted_at", "type": "timestamptz", "system": true, "nullable": true}, {"name": "subject", "type": "text", "check": {"expr": "char_length(\"subject\") <= 140", "name": "purchase_request_subject_chk"}, "system": false, "nullable": false}, {"name": "request_date", "type": "date", "system": false, "nullable": false}, {"name": "needed_by", "type": "date", "system": false, "nullable": true}, {"name": "status", "type": "text", "check": {"expr": "\"status\" IN (''draft'', ''submitted'', ''approved'', ''rejected'', ''ordered'')", "name": "purchase_request_status_chk"}, "system": false, "nullable": true}, {"name": "reason", "type": "text", "system": false, "nullable": true}, {"name": "estimated_total", "type": "numeric(18,4)", "system": false, "computed": "sum(lines.qty * lines.estimated_price)", "nullable": true}, {"name": "attachments", "type": "jsonb", "system": false, "nullable": true}], "indexes": [{"name": "purchase_request_record_name_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "record_name"]}], "primaryKey": "id"}, {"name": "purchase_request__lines", "object": "purchase_request", "parent": {"field": "lines", "table": "purchase_request"}, "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "parent_id", "type": "uuid", "system": true, "nullable": false, "references": {"name": "purchase_request__lines_parent_id_fk", "table": "purchase_request", "onDelete": "cascade"}}, {"name": "idx", "type": "int4", "system": true, "nullable": false}, {"name": "item", "type": "uuid", "system": false, "nullable": false, "references": {"name": "purchase_request__lines_item_fk", "table": "item", "onDelete": "restrict"}}, {"name": "qty", "type": "numeric(18,3)", "check": {"expr": "\"qty\" >= 0", "name": "purchase_request__lines_qty_chk"}, "system": false, "nullable": false}, {"name": "estimated_price", "type": "numeric(18,4)", "check": {"expr": "\"estimated_price\" >= 0", "name": "purchase_request__lines_estimated_price_chk"}, "system": false, "nullable": true}, {"name": "note", "type": "text", "check": {"expr": "char_length(\"note\") <= 140", "name": "purchase_request__lines_note_chk"}, "system": false, "nullable": true}], "indexes": [{"name": "purchase_request__lines_parent_id_idx", "unique": true, "columns": ["parent_id", "idx"]}, {"name": "purchase_request__lines_item_idx", "unique": false, "columns": ["tenant_id", "item"]}], "primaryKey": "id"}, {"name": "supplier", "object": "supplier", "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "record_name", "type": "text", "system": true, "nullable": false}, {"name": "created_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "created_by", "type": "uuid", "system": true, "nullable": true}, {"name": "updated_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "updated_by", "type": "uuid", "system": true, "nullable": true}, {"name": "version", "type": "int8", "system": true, "default": "1", "nullable": false}, {"name": "deleted_at", "type": "timestamptz", "system": true, "nullable": true}, {"name": "supplier_name", "type": "text", "check": {"expr": "char_length(\"supplier_name\") <= 140", "name": "supplier_supplier_name_chk"}, "system": false, "nullable": false}, {"name": "tax_id", "type": "text", "check": {"expr": "char_length(\"tax_id\") <= 20", "name": "supplier_tax_id_chk"}, "system": false, "nullable": true}, {"name": "email", "type": "text", "system": false, "nullable": true}, {"name": "phone", "type": "text", "system": false, "nullable": true}, {"name": "website", "type": "text", "system": false, "nullable": true}, {"name": "address", "type": "text", "system": false, "nullable": true}, {"name": "payment_terms_days", "type": "int8", "check": {"expr": "\"payment_terms_days\" >= 0 AND \"payment_terms_days\" <= 365", "name": "supplier_payment_terms_days_chk"}, "system": false, "nullable": true}, {"name": "active", "type": "boolean", "system": false, "nullable": true}], "indexes": [{"name": "supplier_record_name_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "record_name"]}, {"name": "supplier_supplier_name_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "supplier_name"]}, {"name": "supplier_tax_id_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "tax_id"]}], "primaryKey": "id"}]}', '2026-12-25 08:27:27.742407+00');

INSERT INTO sd_meta.series VALUES ('01a2ac4f-ec9e-7000-9824-412117f560dc', 'supplier:SUP-{#####}', 1);
INSERT INTO sd_meta.series VALUES ('01a2ac4f-ec9e-7000-9824-412117f560dc', 'purchase_request:PR-2026-{#####}', 1);
INSERT INTO sd_meta.series VALUES ('01a2ac4f-ec9e-7000-9824-412117f560dc', 'purchase_order:PO-2026-{#####}', 4);

ALTER TABLE ONLY app_purchasing.contact
    ADD CONSTRAINT contact_pkey PRIMARY KEY (id);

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

ALTER TABLE ONLY sd_core.meta
    ADD CONSTRAINT meta_pkey PRIMARY KEY (key);

ALTER TABLE ONLY sd_core.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.outbox
    ADD CONSTRAINT outbox_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.rate_windows
    ADD CONSTRAINT rate_windows_pkey PRIMARY KEY (key, window_start);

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

CREATE INDEX contact_full_name_idx ON app_purchasing.contact USING btree (tenant_id, full_name);

CREATE UNIQUE INDEX contact_record_name_uq ON app_purchasing.contact USING btree (tenant_id, record_name) WHERE (deleted_at IS NULL);

CREATE INDEX contact_supplier_idx ON app_purchasing.contact USING btree (tenant_id, supplier);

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

CREATE INDEX login_failures_idx ON sd_core.login_failures USING btree (key, at);

CREATE INDEX notifications_user_idx ON sd_core.notifications USING btree (tenant_id, user_id, created_at);

CREATE INDEX outbox_due_idx ON sd_core.outbox USING btree (status, next_attempt_at);

CREATE UNIQUE INDEX saved_filters_name_uq ON sd_core.saved_filters USING btree (tenant_id, user_id, app, object, lower(name));

CREATE UNIQUE INDEX users_email_uq ON sd_core.users USING btree (lower(email));

ALTER TABLE ONLY app_purchasing.contact
    ADD CONSTRAINT contact_supplier_fk FOREIGN KEY (supplier) REFERENCES app_purchasing.supplier(id) ON DELETE RESTRICT;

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

