-- SPDX-License-Identifier: AGPL-3.0-or-later
-- A database written by specdesk 0.3.0 for examples/purchasing (scripts/release-fixture.mjs).
-- As pg_dump has it: a function may come before the table it names.
SET check_function_bodies = false;


CREATE SCHEMA app_purchasing;

CREATE SCHEMA sd_core;

CREATE SCHEMA sd_meta;

CREATE FUNCTION sd_core.audit_append(entry jsonb) RETURNS void
    LANGUAGE plpgsql
    AS $$
DECLARE
  a sd_core.audit := jsonb_populate_record(NULL::sd_core.audit, entry);
BEGIN
  a.at := clock_timestamp();
  a.hash := encode(sha256(convert_to(jsonb_build_array(a.id, a.tenant_id, a.app, a.object, a.record_id,
    to_char(a.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), a.user_id, a.action,
    a.transition, a.behalf_of, a.proposal_id, a.import_id, a.changes)::text, 'UTF8')), 'hex');
  INSERT INTO sd_core.audit_heads AS h (tenant_id, app, object, record_id, entries, hash)
    VALUES (a.tenant_id, a.app, a.object, a.record_id, 1, a.hash)
    ON CONFLICT (tenant_id, app, object, record_id) DO UPDATE
      SET entries = h.entries + 1, hash = encode(sha256(convert_to(h.hash || EXCLUDED.hash, 'UTF8')), 'hex')
    RETURNING h.entries, h.hash INTO a.seq, a.hash;
  INSERT INTO sd_core.audit SELECT a.*;
END $$;

CREATE FUNCTION sd_core.audit_next(before text, entry text) RETURNS text
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    AS $$ SELECT encode(sha256(convert_to(before || entry, 'UTF8')), 'hex') $$;

CREATE AGGREGATE sd_core.audit_chain(text) (
    SFUNC = sd_core.audit_next,
    STYPE = text
);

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
    amends uuid,
    replaced_by uuid,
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

CREATE TABLE sd_core.approvals (
    tenant_id uuid NOT NULL,
    app text NOT NULL,
    object text NOT NULL,
    record_id uuid NOT NULL,
    transition text NOT NULL,
    user_id uuid NOT NULL,
    roles jsonb NOT NULL,
    version integer NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    behalf_of uuid
);

CREATE TABLE sd_core.assignments (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    app text NOT NULL,
    object text NOT NULL,
    record_id uuid NOT NULL,
    user_id uuid NOT NULL,
    assigned_by uuid,
    due_date date,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    done_at timestamp with time zone,
    done_by uuid,
    removed_at timestamp with time zone,
    reminded_at timestamp with time zone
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
    proposal_id uuid,
    behalf_of uuid,
    import_id uuid,
    seq integer,
    hash text,
    CONSTRAINT audit_action_check CHECK ((action = ANY (ARRAY['insert'::text, 'update'::text, 'delete'::text, 'restore'::text, 'transition'::text, 'amend'::text, 'approval'::text, 'erase'::text])))
);

CREATE TABLE sd_core.audit_heads (
    tenant_id uuid NOT NULL,
    app text NOT NULL,
    object text NOT NULL,
    record_id uuid NOT NULL,
    entries integer NOT NULL,
    hash text NOT NULL
);

CREATE TABLE sd_core.calendar_feeds (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    app text NOT NULL,
    object text NOT NULL,
    view text NOT NULL,
    query text NOT NULL,
    key_hash text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_read_at timestamp with time zone
);

CREATE TABLE sd_core.comments (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    app text NOT NULL,
    object text NOT NULL,
    record_id uuid NOT NULL,
    author_id uuid,
    body text NOT NULL,
    mentions uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    edited_at timestamp with time zone,
    deleted_at timestamp with time zone
);

CREATE TABLE sd_core.email_rules (
    tenant_id uuid NOT NULL,
    app text NOT NULL,
    object text NOT NULL,
    name text NOT NULL,
    rule text NOT NULL,
    user_id uuid,
    at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

CREATE TABLE sd_core.history_checks (
    tenant_id uuid NOT NULL,
    app text NOT NULL,
    checked_at timestamp with time zone NOT NULL,
    records integer NOT NULL,
    misfits integer NOT NULL,
    found jsonb NOT NULL
);

CREATE TABLE sd_core.imports (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    user_id uuid,
    app text NOT NULL,
    object text NOT NULL,
    file text NOT NULL,
    inserted integer DEFAULT 0 NOT NULL,
    updated integer DEFAULT 0 NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    undone_at timestamp with time zone,
    undone_by uuid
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

CREATE TABLE sd_core.keeping (
    tenant_id uuid NOT NULL,
    app text NOT NULL,
    object text NOT NULL,
    rule text NOT NULL,
    user_id uuid,
    at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

CREATE TABLE sd_core.list_defaults (
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    app text NOT NULL,
    object text NOT NULL,
    filter_id uuid NOT NULL
);

CREATE TABLE sd_core.login_failures (
    key text NOT NULL,
    at bigint NOT NULL
);

CREATE TABLE sd_core.memberships (
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    roles text[] DEFAULT '{}'::text[] NOT NULL,
    active boolean DEFAULT true NOT NULL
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
    read_at timestamp with time zone,
    words jsonb
);

CREATE TABLE sd_core.old_names (
    app text NOT NULL,
    object text NOT NULL,
    field text NOT NULL,
    name text NOT NULL,
    label jsonb NOT NULL
);

CREATE TABLE sd_core.organisations (
    tenant_id uuid NOT NULL,
    address text,
    tax_no text,
    phone text,
    email text,
    website text,
    logo bytea,
    logo_type text,
    logo_tag text,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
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
    response text,
    html text,
    file bytea,
    file_name text,
    reply_to text
);

CREATE TABLE sd_core.password_links (
    id uuid NOT NULL,
    token_hash text NOT NULL,
    kind text NOT NULL,
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    created_by uuid,
    shown boolean NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    revoked_at timestamp with time zone,
    CONSTRAINT password_links_kind_check CHECK ((kind = ANY (ARRAY['invite'::text, 'reset'::text])))
);

CREATE TABLE sd_core.proposals (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    app text NOT NULL,
    object text NOT NULL,
    record_id uuid,
    operation text NOT NULL,
    transition text,
    base_version integer,
    "values" jsonb DEFAULT '{}'::jsonb NOT NULL,
    reason text NOT NULL,
    proposed_by uuid,
    status text DEFAULT 'open'::text NOT NULL,
    decided_by uuid,
    decided_at timestamp with time zone,
    note text,
    result_id uuid,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT proposals_operation_check CHECK ((operation = ANY (ARRAY['insert'::text, 'update'::text, 'transition'::text, 'comment'::text, 'amend'::text, 'send'::text]))),
    CONSTRAINT proposals_status_check CHECK ((status = ANY (ARRAY['open'::text, 'approved'::text, 'rejected'::text])))
);

CREATE TABLE sd_core.rate_windows (
    key text NOT NULL,
    window_start bigint NOT NULL,
    count integer NOT NULL
);

CREATE TABLE sd_core.recovery_codes (
    user_id uuid NOT NULL,
    code_hash text NOT NULL,
    used_at timestamp with time zone
);

CREATE TABLE sd_core.reminders (
    tenant_id uuid NOT NULL,
    app text NOT NULL,
    object text NOT NULL,
    record_id uuid NOT NULL,
    name text NOT NULL,
    for_date date NOT NULL
);

CREATE TABLE sd_core.renames (
    app text NOT NULL,
    object text NOT NULL,
    field text NOT NULL,
    was text NOT NULL,
    at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

CREATE TABLE sd_core.repeats (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    app text NOT NULL,
    object text NOT NULL,
    record_id uuid NOT NULL,
    every text NOT NULL,
    step integer DEFAULT 1 NOT NULL,
    starts_on date NOT NULL,
    ends_on date,
    skip text[] DEFAULT '{}'::text[] NOT NULL,
    next_on date NOT NULL,
    last_id uuid,
    problem text,
    CONSTRAINT repeats_every_check CHECK ((every = ANY (ARRAY['day'::text, 'week'::text, 'month'::text, 'year'::text]))),
    CONSTRAINT repeats_step_check CHECK (((step >= 1) AND (step <= 99)))
);

CREATE TABLE sd_core.report_mails (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    app text NOT NULL,
    object text NOT NULL,
    view text NOT NULL,
    query text NOT NULL,
    every text NOT NULL,
    skip_empty boolean DEFAULT false NOT NULL,
    next_run_at timestamp with time zone NOT NULL,
    last_sent_at timestamp with time zone,
    problem text,
    attach boolean DEFAULT false NOT NULL,
    format text DEFAULT 'xlsx'::text NOT NULL,
    CONSTRAINT report_mails_every_check CHECK ((every = ANY (ARRAY['day'::text, 'week'::text, 'month'::text]))),
    CONSTRAINT report_mails_format_check CHECK ((format = ANY (ARRAY['xlsx'::text, 'pdf'::text])))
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
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    columns jsonb,
    density text
);

CREATE TABLE sd_core.second_steps (
    user_id uuid NOT NULL,
    secret text NOT NULL,
    confirmed_at timestamp with time zone,
    last_step bigint DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);

CREATE TABLE sd_core.sendings (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    user_id uuid,
    app text NOT NULL,
    object text NOT NULL,
    record_id uuid NOT NULL,
    view text NOT NULL,
    recipients text[] NOT NULL,
    subject text NOT NULL,
    body text NOT NULL,
    file_name text NOT NULL,
    outbox_id uuid,
    status text DEFAULT 'queued'::text NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    rule text,
    written_at timestamp with time zone,
    CONSTRAINT sendings_status_check CHECK ((status = ANY (ARRAY['due'::text, 'queued'::text, 'sent'::text, 'failed'::text])))
);

CREATE TABLE sd_core.sign_ins (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    tenant_id uuid,
    kind text NOT NULL,
    device text,
    browser text,
    mailed boolean DEFAULT false NOT NULL,
    at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT sign_ins_kind_check CHECK ((kind = ANY (ARRAY['in'::text, 'password'::text, 'code'::text])))
);

CREATE TABLE sd_core.signal_alerts (
    tenant_id uuid NOT NULL,
    app text NOT NULL,
    signal text NOT NULL,
    alert text NOT NULL,
    key text NOT NULL,
    since timestamp with time zone NOT NULL,
    over_at timestamp with time zone
);

CREATE TABLE sd_core.signal_key_silence (
    tenant_id uuid NOT NULL,
    app text NOT NULL,
    signal text NOT NULL,
    key text NOT NULL,
    muted_until timestamp with time zone NOT NULL,
    muted_by uuid
);

CREATE TABLE sd_core.signal_notices (
    tenant_id uuid NOT NULL,
    app text NOT NULL,
    signal text NOT NULL,
    alert text NOT NULL,
    told timestamp with time zone[] NOT NULL,
    last_at timestamp with time zone NOT NULL
);

CREATE TABLE sd_core.signal_silence (
    tenant_id uuid NOT NULL,
    app text NOT NULL,
    object text NOT NULL,
    record_id uuid NOT NULL,
    muted_until timestamp with time zone NOT NULL,
    muted_by uuid
);

CREATE TABLE sd_core.stand_ins (
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    stand_in_id uuid NOT NULL,
    from_date date NOT NULL,
    to_date date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE sd_core.take_outs (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    app text NOT NULL,
    status text NOT NULL,
    asked_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    alive_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    expires_at timestamp with time zone,
    bytes bigint,
    files integer,
    missing integer,
    ticket_hash text,
    ticket_until timestamp with time zone,
    CONSTRAINT take_outs_status_check CHECK ((status = ANY (ARRAY['running'::text, 'ready'::text, 'failed'::text])))
);

CREATE TABLE sd_core.tenants (
    id uuid NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    second_step text[] DEFAULT '{}'::text[] NOT NULL,
    sign_in_mail boolean DEFAULT true NOT NULL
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
    agent boolean DEFAULT false NOT NULL,
    sso boolean DEFAULT false NOT NULL,
    device text,
    confirmed_at timestamp with time zone,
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

CREATE TABLE sd_core.watches (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    app text NOT NULL,
    object text NOT NULL,
    view text NOT NULL,
    measure text NOT NULL,
    key text NOT NULL,
    tone text,
    value text NOT NULL,
    warning_since timestamp with time zone,
    danger_since timestamp with time zone,
    opened_at timestamp with time zone,
    closed_at timestamp with time zone,
    muted_until timestamp with time zone,
    muted_by uuid,
    CONSTRAINT watches_tone_check CHECK ((tone = ANY (ARRAY['warning'::text, 'danger'::text])))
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

INSERT INTO app_purchasing.item VALUES ('01a2d0ad-87b2-7000-ac49-2348b036c5c5', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-87b2-7000-ac49-2348b036c5c5', '2027-01-01 09:56:03.121947+00', '01a2d0ad-75e1-7000-8735-12d28e3ec735', '2027-01-01 09:56:03.365333+00', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 6, NULL, 'BOLT-8', 'Bolt M8 "zinc"', 'pcs', '01a2d0ad-87a0-7000-94cf-2911b76c467e', 1.2500, NULL, '{"id": "01a2d0ad-87c7-7000-899c-09995711eaa8", "name": "bolt.png", "size": 70, "type": "image/png"}', true);
INSERT INTO app_purchasing.item VALUES ('01a2d0ad-87bd-7000-b624-3f77e7c648ef', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-87bd-7000-b624-3f77e7c648ef', '2027-01-01 09:56:03.133393+00', '01a2d0ad-75e1-7000-8735-12d28e3ec735', '2027-01-01 09:56:03.365333+00', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 5, NULL, 'NUT-8', 'Nut M8, 100 pcs'' box', 'pcs', '01a2d0ad-87a0-7000-94cf-2911b76c467e', 2.2500, NULL, NULL, true);

INSERT INTO app_purchasing.purchase_order VALUES ('01a2d0ad-87ec-7000-a1cf-a5a1d52bddca', '01a2d0ad-75de-7000-8baf-99006f55fe29', 'PO-2027-00001', '2027-01-01 09:56:03.180108+00', '01a2d0ad-75e1-7000-8735-12d28e3ec735', '2027-01-01 09:56:03.281415+00', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 5, NULL, NULL, NULL, '01a2d0ad-87a0-7000-94cf-2911b76c467e', NULL, '2027-01-01', '2030-01-31', 'received', 64.5000, 12.9000, 77.4000, '01a2d0ad-79c5-7000-b5e0-d3223a29f0ab', '2027-01-01 09:56:03.237+00', NULL);
INSERT INTO app_purchasing.purchase_order VALUES ('01a2d0ad-8866-7000-ae65-3168e1a2f10c', '01a2d0ad-75de-7000-8baf-99006f55fe29', 'PO-2027-00002', '2027-01-01 09:56:03.302557+00', '01a2d0ad-75e1-7000-8735-12d28e3ec735', '2027-01-01 09:56:03.330554+00', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 2, NULL, NULL, NULL, '01a2d0ad-87a0-7000-94cf-2911b76c467e', NULL, '2027-01-01', '2030-01-31', 'pending_approval', 203.7600, 40.7500, 244.5100, NULL, NULL, NULL);
INSERT INTO app_purchasing.purchase_order VALUES ('01a2d0ad-888d-7000-a7b5-37484645beeb', '01a2d0ad-75de-7000-8baf-99006f55fe29', 'PO-2027-00003', '2027-01-01 09:56:03.341895+00', '01a2d0ad-75e1-7000-8735-12d28e3ec735', '2027-01-01 09:56:03.341895+00', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 1, NULL, NULL, NULL, '01a2d0ad-87a0-7000-94cf-2911b76c467e', NULL, '2027-01-01', '2030-01-31', 'draft', 15.5000, 3.1000, 18.6000, NULL, NULL, NULL);
INSERT INTO app_purchasing.purchase_order VALUES ('01a2d0ad-88a5-7000-8579-75a7f83efc54', '01a2d0ad-75de-7000-8baf-99006f55fe29', 'PO-2027-00004', '2027-01-01 09:56:03.365333+00', '01a2d0ad-75e1-7000-8735-12d28e3ec735', '2027-01-01 09:56:03.386308+00', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 2, '2027-01-01 09:56:03.386308+00', NULL, NULL, '01a2d0ad-87a0-7000-94cf-2911b76c467e', NULL, '2027-01-01', '2030-01-31', 'draft', 3.5000, 0.7000, 4.2000, NULL, NULL, NULL);

INSERT INTO app_purchasing.purchase_order__lines VALUES ('01a2d0ad-87f2-7000-9727-225ad77918f5', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-87ec-7000-a1cf-a5a1d52bddca', 0, '01a2d0ad-87b2-7000-ac49-2348b036c5c5', 3.000, 10.2500, 20.00, 30.7500);
INSERT INTO app_purchasing.purchase_order__lines VALUES ('01a2d0ad-87f2-7001-ad90-0edfa29ec697', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-87ec-7000-a1cf-a5a1d52bddca', 1, '01a2d0ad-87bd-7000-b624-3f77e7c648ef', 3.000, 11.2500, 20.00, 33.7500);
INSERT INTO app_purchasing.purchase_order__lines VALUES ('01a2d0ad-886b-7000-a71c-613bb7555316', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-8866-7000-ae65-3168e1a2f10c', 0, '01a2d0ad-87b2-7000-ac49-2348b036c5c5', 2.500, 40.2500, 20.00, 100.6300);
INSERT INTO app_purchasing.purchase_order__lines VALUES ('01a2d0ad-886b-7001-980c-ce43d4409e0c', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-8866-7000-ae65-3168e1a2f10c', 1, '01a2d0ad-87bd-7000-b624-3f77e7c648ef', 2.500, 41.2500, 20.00, 103.1300);
INSERT INTO app_purchasing.purchase_order__lines VALUES ('01a2d0ad-8890-7000-be69-9a15f08dbfb5', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-888d-7000-a7b5-37484645beeb', 0, '01a2d0ad-87b2-7000-ac49-2348b036c5c5', 1.000, 7.2500, 20.00, 7.2500);
INSERT INTO app_purchasing.purchase_order__lines VALUES ('01a2d0ad-8891-7000-88f9-97f07ee976dd', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-888d-7000-a7b5-37484645beeb', 1, '01a2d0ad-87bd-7000-b624-3f77e7c648ef', 1.000, 8.2500, 20.00, 8.2500);
INSERT INTO app_purchasing.purchase_order__lines VALUES ('01a2d0ad-88a8-7000-8407-3c332bae2653', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-88a5-7000-8579-75a7f83efc54', 0, '01a2d0ad-87b2-7000-ac49-2348b036c5c5', 1.000, 1.2500, 20.00, 1.2500);
INSERT INTO app_purchasing.purchase_order__lines VALUES ('01a2d0ad-88a8-7001-b547-15a0adf2633b', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-88a5-7000-8579-75a7f83efc54', 1, '01a2d0ad-87bd-7000-b624-3f77e7c648ef', 1.000, 2.2500, 20.00, 2.2500);

INSERT INTO app_purchasing.purchase_request VALUES ('01a2d0ad-87dd-7000-a379-f2dc5333f1dc', '01a2d0ad-75de-7000-8baf-99006f55fe29', 'PR-2027-00001', '2027-01-01 09:56:03.165433+00', '01a2d0ad-75e1-7000-8735-12d28e3ec735', '2027-01-01 09:56:03.165433+00', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 1, NULL, 'Bolts for the workshop', '2027-01-01', NULL, 'draft', NULL, 0.0000, NULL);

INSERT INTO app_purchasing.purchase_request__lines VALUES ('01a2d0ad-87e1-7000-b36f-5f26c4948ca3', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-87dd-7000-a379-f2dc5333f1dc', 0, '01a2d0ad-87b2-7000-ac49-2348b036c5c5', 10.000, NULL, 'soon');

INSERT INTO app_purchasing.supplier VALUES ('01a2d0ad-87a0-7000-94cf-2911b76c467e', '01a2d0ad-75de-7000-8baf-99006f55fe29', 'SUP-00001', '2027-01-01 09:56:03.10383+00', '01a2d0ad-75e1-7000-8735-12d28e3ec735', '2027-01-01 09:56:03.10383+00', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 1, NULL, 'Müller & Söhne GmbH', NULL, 'info@mueller.test', NULL, NULL, 'Hafenstraße 1
20457 Hamburg', 30, true);

INSERT INTO sd_core.audit VALUES ('01a2d0ad-87a6-7000-adf8-1d0cb78da57c', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'supplier', '01a2d0ad-87a0-7000-94cf-2911b76c467e', 'insert', '{"email": [null, "info@mueller.test"], "active": [null, true], "address": [null, "Hafenstraße 1\n20457 Hamburg"], "supplier_name": [null, "Müller & Söhne GmbH"], "payment_terms_days": [null, 30]}', '2027-01-01 09:56:03.111277+00', NULL, NULL, NULL, NULL, 1, '3ef3290740397c46334adc752374e7a7714341e73f031f6916270d80f622c082');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-87b4-7000-9070-31b73c9af67c', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'item', '01a2d0ad-87b2-7000-ac49-2348b036c5c5', 'insert', '{"unit": [null, "pcs"], "active": [null, true], "item_code": [null, "BOLT-8"], "item_name": [null, "Bolt M8 \"zinc\""], "default_supplier": [null, "01a2d0ad-87a0-7000-94cf-2911b76c467e"]}', '2027-01-01 09:56:03.125221+00', NULL, NULL, NULL, NULL, 1, '0dc8bbeb70594cf833fe4f9dd91e2e2d0c697e832334c2defd584b478d52d63c');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-87bf-7000-bb27-1058fa59a9de', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'item', '01a2d0ad-87bd-7000-b624-3f77e7c648ef', 'insert', '{"unit": [null, "pcs"], "active": [null, true], "item_code": [null, "NUT-8"], "item_name": [null, "Nut M8, 100 pcs'' box"], "default_supplier": [null, "01a2d0ad-87a0-7000-94cf-2911b76c467e"]}', '2027-01-01 09:56:03.135837+00', NULL, NULL, NULL, NULL, 1, '41aceb485ec26ef5a52547f9d23b9205b11d85b7cf97f62f7ed2c6d308bffd3e');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-87d4-7000-916d-986e8d447eae', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'item', '01a2d0ad-87b2-7000-ac49-2348b036c5c5', 'update', '{"image": [null, {"id": "01a2d0ad-87c7-7000-899c-09995711eaa8", "name": "bolt.png", "size": 70, "type": "image/png"}]}', '2027-01-01 09:56:03.156736+00', NULL, NULL, NULL, NULL, 2, 'bd700f0921a18b67be11c3364ab1355ec4d909ba742775d53a1bbe7a85c9a586');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-87e3-7000-923a-96692e2bef2d', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'purchase_request', '01a2d0ad-87dd-7000-a379-f2dc5333f1dc', 'insert', '{"lines": [0, 1], "status": [null, "draft"], "subject": [null, "Bolts for the workshop"], "request_date": [null, "2027-01-01"], "estimated_total": [null, "0.0000"]}', '2027-01-01 09:56:03.172037+00', NULL, NULL, NULL, NULL, 1, 'a8c06e8854c9a1c1744e8c476b157607f5245b1777268c2a9a48e50aa69c57f1');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-87f4-7000-8717-89f82c42b85d', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'purchase_order', '01a2d0ad-87ec-7000-a1cf-a5a1d52bddca', 'insert', '{"lines": [0, 2], "status": [null, "draft"], "subtotal": [null, "64.5000"], "supplier": [null, "01a2d0ad-87a0-7000-94cf-2911b76c467e"], "tax_total": [null, "12.9000"], "order_date": [null, "2027-01-01"], "grand_total": [null, "77.4000"], "delivery_date": [null, "2030-01-31"]}', '2027-01-01 09:56:03.188821+00', NULL, NULL, NULL, NULL, 1, '027e2a66872a6091f46698ae36aa5a139317ec3979fa62fcc841d4812bc10407');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-87f9-7000-8fe4-359ea3e1232b', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'item', '01a2d0ad-87b2-7000-ac49-2348b036c5c5', 'update', '{"last_price": [null, "10.2500"]}', '2027-01-01 09:56:03.193638+00', NULL, NULL, NULL, NULL, 3, 'f8034917d5e2bd226938fc0e1215412567cc777944bc8c0154cf30862b49d017');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-87ff-7000-b1eb-e90068a11621', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'item', '01a2d0ad-87bd-7000-b624-3f77e7c648ef', 'update', '{"last_price": [null, "11.2500"]}', '2027-01-01 09:56:03.199481+00', NULL, NULL, NULL, NULL, 2, 'cd43e1cdb24790550fd3a4da4412e386ced9384098f130e63a5457f5f7d7fa54');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-8813-7000-999a-9d06a99e74d5', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'purchase_order', '01a2d0ad-87ec-7000-a1cf-a5a1d52bddca', 'transition', '{"status": ["draft", "pending_approval"]}', '2027-01-01 09:56:03.220154+00', 'submit', NULL, NULL, NULL, 2, '17eb40adfe8acbf6f42f99a6656879d3fdaee247bdfd253f6ff10e2d8222e65e');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-882b-7000-a898-3ec654371ae8', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-79c5-7000-b5e0-d3223a29f0ab', 'purchasing', 'purchase_order', '01a2d0ad-87ec-7000-a1cf-a5a1d52bddca', 'transition', '{"status": ["pending_approval", "approved"], "approved_at": [null, "2027-01-01T09:56:03.237Z"], "approved_by": [null, "01a2d0ad-79c5-7000-b5e0-d3223a29f0ab"]}', '2027-01-01 09:56:03.243713+00', 'approve', NULL, NULL, NULL, 3, '41442c510bbe9089dcad4eb527c7f6e06b5be5fb87b4a4733c8296642575f8bc');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-8841-7000-afbf-ee88948bd8ad', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'purchase_order', '01a2d0ad-87ec-7000-a1cf-a5a1d52bddca', 'transition', '{"status": ["approved", "sent"]}', '2027-01-01 09:56:03.265741+00', 'send', NULL, NULL, NULL, 4, '25e13b80a09e9559d7f3034e1304857f4ab725181886c026231fa55ee5505a7d');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-8859-7000-81bb-e0ab8ccf6ec7', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'purchase_order', '01a2d0ad-87ec-7000-a1cf-a5a1d52bddca', 'transition', '{"status": ["sent", "received"]}', '2027-01-01 09:56:03.2906+00', 'receive', NULL, NULL, NULL, 5, 'ac5c8ba6b80e4572b4ef69ddddf1624b7f78fc44f665d4494cd588b1b9af0940');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-886d-7000-882d-34b7f90f7bfc', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'purchase_order', '01a2d0ad-8866-7000-ae65-3168e1a2f10c', 'insert', '{"lines": [0, 2], "status": [null, "draft"], "subtotal": [null, "203.7600"], "supplier": [null, "01a2d0ad-87a0-7000-94cf-2911b76c467e"], "tax_total": [null, "40.7500"], "order_date": [null, "2027-01-01"], "grand_total": [null, "244.5100"], "delivery_date": [null, "2030-01-31"]}', '2027-01-01 09:56:03.309231+00', NULL, NULL, NULL, NULL, 1, 'b814ceb2a87f7ad1633363146c83f41c72760c075e1d2d67c23d99ee2ca25542');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-8870-7000-807c-a2eafd38ef0d', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'item', '01a2d0ad-87b2-7000-ac49-2348b036c5c5', 'update', '{"last_price": ["10.2500", "40.2500"]}', '2027-01-01 09:56:03.312213+00', NULL, NULL, NULL, NULL, 4, '3ec12913a57c1f8f5289c0a4c312620fc51ca0339fc00a9d66734ba483c56583');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-8875-7000-b321-564cca31de72', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'item', '01a2d0ad-87bd-7000-b624-3f77e7c648ef', 'update', '{"last_price": ["11.2500", "41.2500"]}', '2027-01-01 09:56:03.317592+00', NULL, NULL, NULL, NULL, 3, 'c93d69703ce1cdfb1547e74bf8e7b9ca1c68f6ead15e99ade23bcd5870a69916');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-8885-7000-966b-72b78ff2566d', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'purchase_order', '01a2d0ad-8866-7000-ae65-3168e1a2f10c', 'transition', '{"status": ["draft", "pending_approval"]}', '2027-01-01 09:56:03.334035+00', 'submit', NULL, NULL, NULL, 2, '627964988a1dfe255831c3be6b53510a5c73fe569fbe029499ffa4bb4c3f20af');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-8892-7000-b02a-1a9a9d7f38fd', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'purchase_order', '01a2d0ad-888d-7000-a7b5-37484645beeb', 'insert', '{"lines": [0, 2], "status": [null, "draft"], "subtotal": [null, "15.5000"], "supplier": [null, "01a2d0ad-87a0-7000-94cf-2911b76c467e"], "tax_total": [null, "3.1000"], "order_date": [null, "2027-01-01"], "grand_total": [null, "18.6000"], "delivery_date": [null, "2030-01-31"]}', '2027-01-01 09:56:03.346357+00', NULL, NULL, NULL, NULL, 1, 'd36f99d3411cec409c799042f4a1a5c84a935c5aac7eb46bca087ad21bef30bd');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-8896-7000-ad97-0044611c278d', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'item', '01a2d0ad-87b2-7000-ac49-2348b036c5c5', 'update', '{"last_price": ["40.2500", "7.2500"]}', '2027-01-01 09:56:03.350792+00', NULL, NULL, NULL, NULL, 5, '5e2f892b166970ce6e6e1dd33408b842cdd78fe5095c77691548160d7e19c4b6');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-8899-7000-bce2-848f3dd9c4ad', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'item', '01a2d0ad-87bd-7000-b624-3f77e7c648ef', 'update', '{"last_price": ["41.2500", "8.2500"]}', '2027-01-01 09:56:03.353537+00', NULL, NULL, NULL, NULL, 4, '21a95c803d539ec44771dc8a95b851578746321c7540b31ed376c05fbfd7f0c3');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-88a9-7000-8fab-1400cb98be6d', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'purchase_order', '01a2d0ad-88a5-7000-8579-75a7f83efc54', 'insert', '{"lines": [0, 2], "status": [null, "draft"], "subtotal": [null, "3.5000"], "supplier": [null, "01a2d0ad-87a0-7000-94cf-2911b76c467e"], "tax_total": [null, "0.7000"], "order_date": [null, "2027-01-01"], "grand_total": [null, "4.2000"], "delivery_date": [null, "2030-01-31"]}', '2027-01-01 09:56:03.369963+00', NULL, NULL, NULL, NULL, 1, '0c20574edebeaea66b5679f7b1be8873881efe19af72955e533feb44fc40a760');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-88ac-7000-8fff-f9c524620cd6', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'item', '01a2d0ad-87b2-7000-ac49-2348b036c5c5', 'update', '{"last_price": ["7.2500", "1.2500"]}', '2027-01-01 09:56:03.373106+00', NULL, NULL, NULL, NULL, 6, '320b1cd5d49929cc4323342eaa28083f15e056799b881b28d3f2714dd005694b');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-88b3-7000-915e-5ae2c787fbdc', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'item', '01a2d0ad-87bd-7000-b624-3f77e7c648ef', 'update', '{"last_price": ["8.2500", "2.2500"]}', '2027-01-01 09:56:03.379633+00', NULL, NULL, NULL, NULL, 5, '660489271b7b79500916ec64f69227cbdd8acfda3538795c584b305129bb063f');
INSERT INTO sd_core.audit VALUES ('01a2d0ad-88bd-7000-99d1-5e150d4ee4b8', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'purchase_order', '01a2d0ad-88a5-7000-8579-75a7f83efc54', 'delete', '{}', '2027-01-01 09:56:03.390065+00', NULL, NULL, NULL, NULL, 2, '57e1caecf3fa19a529eb331f0e5a507934e6ae4530cddeef587460a3ea115397');

INSERT INTO sd_core.audit_heads VALUES ('01a2d0ad-75de-7000-8baf-99006f55fe29', 'purchasing', 'supplier', '01a2d0ad-87a0-7000-94cf-2911b76c467e', 1, '3ef3290740397c46334adc752374e7a7714341e73f031f6916270d80f622c082');
INSERT INTO sd_core.audit_heads VALUES ('01a2d0ad-75de-7000-8baf-99006f55fe29', 'purchasing', 'purchase_request', '01a2d0ad-87dd-7000-a379-f2dc5333f1dc', 1, 'a8c06e8854c9a1c1744e8c476b157607f5245b1777268c2a9a48e50aa69c57f1');
INSERT INTO sd_core.audit_heads VALUES ('01a2d0ad-75de-7000-8baf-99006f55fe29', 'purchasing', 'purchase_order', '01a2d0ad-87ec-7000-a1cf-a5a1d52bddca', 5, 'ac5c8ba6b80e4572b4ef69ddddf1624b7f78fc44f665d4494cd588b1b9af0940');
INSERT INTO sd_core.audit_heads VALUES ('01a2d0ad-75de-7000-8baf-99006f55fe29', 'purchasing', 'purchase_order', '01a2d0ad-8866-7000-ae65-3168e1a2f10c', 2, '627964988a1dfe255831c3be6b53510a5c73fe569fbe029499ffa4bb4c3f20af');
INSERT INTO sd_core.audit_heads VALUES ('01a2d0ad-75de-7000-8baf-99006f55fe29', 'purchasing', 'purchase_order', '01a2d0ad-888d-7000-a7b5-37484645beeb', 1, 'd36f99d3411cec409c799042f4a1a5c84a935c5aac7eb46bca087ad21bef30bd');
INSERT INTO sd_core.audit_heads VALUES ('01a2d0ad-75de-7000-8baf-99006f55fe29', 'purchasing', 'item', '01a2d0ad-87b2-7000-ac49-2348b036c5c5', 6, '320b1cd5d49929cc4323342eaa28083f15e056799b881b28d3f2714dd005694b');
INSERT INTO sd_core.audit_heads VALUES ('01a2d0ad-75de-7000-8baf-99006f55fe29', 'purchasing', 'item', '01a2d0ad-87bd-7000-b624-3f77e7c648ef', 5, '660489271b7b79500916ec64f69227cbdd8acfda3538795c584b305129bb063f');
INSERT INTO sd_core.audit_heads VALUES ('01a2d0ad-75de-7000-8baf-99006f55fe29', 'purchasing', 'purchase_order', '01a2d0ad-88a5-7000-8579-75a7f83efc54', 2, '57e1caecf3fa19a529eb331f0e5a507934e6ae4530cddeef587460a3ea115397');

INSERT INTO sd_core.memberships VALUES ('01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', '{requester,buyer,approver,admin}', true);
INSERT INTO sd_core.memberships VALUES ('01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-79c5-7000-b5e0-d3223a29f0ab', '{approver}', true);
INSERT INTO sd_core.memberships VALUES ('01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-8130-7000-a32b-9a211688f8d2', '{buyer}', true);

INSERT INTO sd_core.meta VALUES ('platform_schema', '42');

INSERT INTO sd_core.notifications VALUES ('01a2d0ad-8818-7000-8deb-1820be2d2304', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-79c5-7000-b5e0-d3223a29f0ab', 'purchasing', 'purchase_order', '01a2d0ad-87ec-7000-a1cf-a5a1d52bddca', 'PO-2027-00001 (77.40) needs approval', '/purchase_order/01a2d0ad-87ec-7000-a1cf-a5a1d52bddca', '2027-01-01 09:56:03.224553+00', NULL, '{"text": {"en": "{record_name} ({grand_total}) needs approval", "tr": "{record_name} ({grand_total}) onay bekliyor"}, "values": {"grand_total": "77.4000", "record_name": "PO-2027-00001"}}');
INSERT INTO sd_core.notifications VALUES ('01a2d0ad-882e-7000-8906-8d56b2b31668', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'purchase_order', '01a2d0ad-87ec-7000-a1cf-a5a1d52bddca', 'PO-2027-00001 was approved', '/purchase_order/01a2d0ad-87ec-7000-a1cf-a5a1d52bddca', '2027-01-01 09:56:03.246603+00', NULL, '{"text": {"en": "{record_name} was approved", "tr": "{record_name} onaylandı"}, "values": {"record_name": "PO-2027-00001"}}');
INSERT INTO sd_core.notifications VALUES ('01a2d0ad-8888-7000-93c0-5f3ababe895f', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-79c5-7000-b5e0-d3223a29f0ab', 'purchasing', 'purchase_order', '01a2d0ad-8866-7000-ae65-3168e1a2f10c', 'PO-2027-00002 (244.51) needs approval', '/purchase_order/01a2d0ad-8866-7000-ae65-3168e1a2f10c', '2027-01-01 09:56:03.336625+00', NULL, '{"text": {"en": "{record_name} ({grand_total}) needs approval", "tr": "{record_name} ({grand_total}) onay bekliyor"}, "values": {"grand_total": "244.5100", "record_name": "PO-2027-00002"}}');

INSERT INTO sd_core.old_names VALUES ('purchasing', 'item', 'unit', 'pcs', '{"en": "Pieces", "tr": "Adet"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'item', 'unit', 'kg', '{"en": "Kilogram", "tr": "Kilogram"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'item', 'unit', 'm', '{"en": "Metre", "tr": "Metre"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'item', 'unit', 'l', '{"en": "Litre", "tr": "Litre"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'item', 'unit', 'h', '{"en": "Hour", "tr": "Saat"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_order', '', 'submit', '{"en": "Submit for approval", "tr": "Onaya gönder"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_order', '', 'approve', '{"en": "Approve", "tr": "Onayla"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_order', '', 'send_back', '{"en": "Send back", "tr": "Geri gönder"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_order', '', 'send', '{"en": "Send to supplier", "tr": "Tedarikçiye gönder"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_order', '', 'receive', '{"en": "Mark received", "tr": "Teslim alındı"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_order', '', 'cancel', '{"en": "Cancel", "tr": "İptal et"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_order', 'status', 'draft', '{"en": "Draft", "tr": "Taslak"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_order', 'status', 'pending_approval', '{"en": "Pending approval", "tr": "Onay bekliyor"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_order', 'status', 'approved', '{"en": "Approved", "tr": "Onaylandı"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_order', 'status', 'sent', '{"en": "Sent to supplier", "tr": "Tedarikçiye gönderildi"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_order', 'status', 'received', '{"en": "Received", "tr": "Teslim alındı"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_order', 'status', 'cancelled', '{"en": "Cancelled", "tr": "İptal"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_request', '', 'submit', '{"en": "Submit", "tr": "Gönder"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_request', '', 'approve', '{"en": "Approve", "tr": "Onayla"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_request', '', 'reject', '{"en": "Reject", "tr": "Reddet"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_request', '', 'order', '{"en": "Mark ordered", "tr": "Siparişe dönüştü"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_request', 'status', 'draft', '{"en": "Draft", "tr": "Taslak"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_request', 'status', 'submitted', '{"en": "Submitted", "tr": "Gönderildi"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_request', 'status', 'approved', '{"en": "Approved", "tr": "Onaylandı"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_request', 'status', 'rejected', '{"en": "Rejected", "tr": "Reddedildi"}');
INSERT INTO sd_core.old_names VALUES ('purchasing', 'purchase_request', 'status', 'ordered', '{"en": "Ordered", "tr": "Siparişe dönüştü"}');

INSERT INTO sd_core.saved_filters VALUES ('01a2d0ad-88c9-7000-a1b5-8b04fd599fd4', '01a2d0ad-75de-7000-8baf-99006f55fe29', '01a2d0ad-75e1-7000-8735-12d28e3ec735', 'purchasing', 'purchase_order', 'Big ones', 'grand_total%5Bgte%5D=100&sort=-grand_total', true, '2027-01-01 09:56:03.401882+00', '2027-01-01 09:56:03.401882+00', NULL, NULL);

INSERT INTO sd_core.sign_ins VALUES ('01a2d0ad-874c-7000-a101-4375dc938932', '01a2d0ad-75e1-7000-8735-12d28e3ec735', '01a2d0ad-75de-7000-8baf-99006f55fe29', 'in', 'node', 'ea6d8b3acbbc95d5e51e6a5302ae3569a657f1dea800f41a33dff56c28dc5e57', false, '2027-01-01 09:56:03.020484+00');
INSERT INTO sd_core.sign_ins VALUES ('01a2d0ad-8795-7000-ab83-f8e3a9311ca9', '01a2d0ad-79c5-7000-b5e0-d3223a29f0ab', '01a2d0ad-75de-7000-8baf-99006f55fe29', 'in', 'node', '63f0c34bd99c6797fccfd44257ef3522f317833e15de176739e7b16968f80dd6', false, '2027-01-01 09:56:03.093752+00');

INSERT INTO sd_core.tenants VALUES ('01a2d0ad-75de-7000-8baf-99006f55fe29', 'Old Ltd', '2027-01-01 09:55:58.55949+00', '{}', true);

INSERT INTO sd_core.tokens VALUES ('01a2d0ad-8135-7000-8a56-55ff058130cb', 'ba67b8cd0afc571d39648e8a689b3ecc44b19de69e061f4b05c639e71f2af2bb', 'api_key', '01a2d0ad-8130-7000-a32b-9a211688f8d2', '01a2d0ad-75de-7000-8baf-99006f55fe29', '{buyer}', 'shop', NULL, NULL, NULL, '2027-01-01 09:56:01.462053+00', 0, '{"read": ["supplier"]}', NULL, false, false, NULL, NULL);
INSERT INTO sd_core.tokens VALUES ('01a2d0ad-8793-7000-87f9-a05ac34fefcb', '198e9aaf7532fbf54087a14429fd998a70adbaedb7b676c06da1c9c6ea94a663', 'session', '01a2d0ad-79c5-7000-b5e0-d3223a29f0ab', '01a2d0ad-75de-7000-8baf-99006f55fe29', NULL, NULL, '2027-01-15 09:56:03.091+00', NULL, '2027-01-01 09:56:03.236281+00', '2027-01-01 09:56:03.091408+00', 2, NULL, NULL, false, false, 'node', NULL);
INSERT INTO sd_core.tokens VALUES ('01a2d0ad-8746-7000-b33f-b6f688115be9', 'c7cd819553540ef1e9eea9178925b3efb2f1ead330c174cefdd594d6a02a9e7c', 'session', '01a2d0ad-75e1-7000-8735-12d28e3ec735', '01a2d0ad-75de-7000-8baf-99006f55fe29', NULL, NULL, '2027-01-15 09:56:03.015+00', NULL, '2027-01-01 09:56:03.416153+00', '2027-01-01 09:56:03.015724+00', 21, NULL, NULL, false, false, 'node', NULL);
INSERT INTO sd_core.tokens VALUES ('01a2d0ad-88dc-7000-95d3-e508fb859f26', '732996db56a27a85bb21a1e72240d26df50e4dda7abe1279bdd9b2c811863fc9', 'api_key', '01a2d0ad-75e1-7000-8735-12d28e3ec735', '01a2d0ad-75de-7000-8baf-99006f55fe29', '{requester,buyer,approver,admin}', 'script', NULL, NULL, NULL, '2027-01-01 09:56:03.420766+00', 0, NULL, NULL, false, false, NULL, NULL);

INSERT INTO sd_core.users VALUES ('01a2d0ad-79c5-7000-b5e0-d3223a29f0ab', 'ann@example.test', 'Ann Approver', 'scrypt$16384$8$1$koeAZyo1LzeZAt0+EOYpxg==$xSu9u5OiI4omJGAnO8DDwwUWaOpPC5ruVin21k46Omc=', true, '2027-01-01 09:55:59.599631+00', NULL, false);
INSERT INTO sd_core.users VALUES ('01a2d0ad-8130-7000-a32b-9a211688f8d2', 'shop@01a2d0ad.integration.invalid', 'shop', NULL, true, '2027-01-01 09:56:01.457632+00', NULL, true);
INSERT INTO sd_core.users VALUES ('01a2d0ad-75e1-7000-8735-12d28e3ec735', 'old@example.test', NULL, 'scrypt$16384$8$1$bGzyWRHftolByuUTRWuFHQ==$6VYi6ELIrRjMKmZmhfwquyLzZoQJM2ITDtsbie8o0Bs=', true, '2027-01-01 09:55:58.602467+00', 'tr', false);

INSERT INTO sd_meta.schema_snapshot VALUES ('app_purchasing', '{"schema": "app_purchasing", "tables": [{"name": "contact", "object": "contact", "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "record_name", "type": "text", "system": true, "nullable": false}, {"name": "created_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "created_by", "type": "uuid", "system": true, "nullable": true}, {"name": "updated_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "updated_by", "type": "uuid", "system": true, "nullable": true}, {"name": "version", "type": "int8", "system": true, "default": "1", "nullable": false}, {"name": "deleted_at", "type": "timestamptz", "system": true, "nullable": true}, {"name": "full_name", "type": "text", "check": {"expr": "char_length(\"full_name\") <= 140", "name": "contact_full_name_chk"}, "system": false, "nullable": false}, {"name": "job_title", "type": "text", "check": {"expr": "char_length(\"job_title\") <= 140", "name": "contact_job_title_chk"}, "system": false, "nullable": true}, {"name": "email", "type": "text", "system": false, "nullable": true}, {"name": "phone", "type": "text", "system": false, "nullable": true}, {"name": "active", "type": "boolean", "preset": "true", "system": false, "nullable": true}, {"name": "supplier", "type": "uuid", "system": false, "nullable": true, "references": {"name": "contact_supplier_fk", "table": "supplier", "onDelete": "restrict"}}], "indexes": [{"name": "contact_record_name_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "record_name"]}, {"name": "contact_newest_idx", "where": "deleted_at IS NULL", "unique": false, "columns": ["tenant_id", "created_at", "id"]}, {"name": "contact_full_name_idx", "unique": false, "columns": ["tenant_id", "full_name"]}, {"name": "contact_supplier_idx", "unique": false, "columns": ["tenant_id", "supplier"]}], "primaryKey": "id"}, {"name": "item", "object": "item", "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "record_name", "type": "text", "system": true, "nullable": false}, {"name": "created_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "created_by", "type": "uuid", "system": true, "nullable": true}, {"name": "updated_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "updated_by", "type": "uuid", "system": true, "nullable": true}, {"name": "version", "type": "int8", "system": true, "default": "1", "nullable": false}, {"name": "deleted_at", "type": "timestamptz", "system": true, "nullable": true}, {"name": "item_code", "type": "text", "check": {"expr": "char_length(\"item_code\") <= 40", "name": "item_item_code_chk"}, "system": false, "nullable": false}, {"name": "item_name", "type": "text", "check": {"expr": "char_length(\"item_name\") <= 140", "name": "item_item_name_chk"}, "system": false, "nullable": false}, {"name": "unit", "type": "text", "check": {"expr": "\"unit\" IN (''pcs'', ''kg'', ''m'', ''l'', ''h'')", "name": "item_unit_chk"}, "preset": "\"pcs\"", "system": false, "nullable": false}, {"name": "default_supplier", "type": "uuid", "system": false, "nullable": true, "references": {"name": "item_default_supplier_fk", "table": "supplier", "onDelete": "restrict"}}, {"name": "last_price", "type": "numeric(18,4)", "check": {"expr": "\"last_price\" >= 0", "name": "item_last_price_chk"}, "system": false, "nullable": true}, {"name": "description", "type": "text", "system": false, "nullable": true}, {"name": "image", "type": "jsonb", "system": false, "nullable": true}, {"name": "active", "type": "boolean", "preset": "true", "system": false, "nullable": true}], "indexes": [{"name": "item_record_name_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "record_name"]}, {"name": "item_newest_idx", "where": "deleted_at IS NULL", "unique": false, "columns": ["tenant_id", "created_at", "id"]}, {"name": "item_item_code_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "item_code"]}, {"name": "item_item_name_idx", "unique": false, "columns": ["tenant_id", "item_name"]}, {"name": "item_default_supplier_idx", "unique": false, "columns": ["tenant_id", "default_supplier"]}], "primaryKey": "id"}, {"name": "purchase_order", "object": "purchase_order", "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "record_name", "type": "text", "system": true, "nullable": false}, {"name": "created_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "created_by", "type": "uuid", "system": true, "nullable": true}, {"name": "updated_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "updated_by", "type": "uuid", "system": true, "nullable": true}, {"name": "version", "type": "int8", "system": true, "default": "1", "nullable": false}, {"name": "deleted_at", "type": "timestamptz", "system": true, "nullable": true}, {"name": "amends", "type": "uuid", "system": true, "nullable": true}, {"name": "replaced_by", "type": "uuid", "system": true, "nullable": true}, {"name": "supplier", "type": "uuid", "system": false, "nullable": false, "references": {"name": "purchase_order_supplier_fk", "table": "supplier", "onDelete": "restrict"}}, {"name": "request", "type": "uuid", "system": false, "nullable": true, "references": {"name": "purchase_order_request_fk", "table": "purchase_request", "onDelete": "restrict"}}, {"name": "order_date", "type": "date", "preset": "\"today\"", "system": false, "nullable": false}, {"name": "delivery_date", "type": "date", "system": false, "nullable": true}, {"name": "status", "type": "text", "check": {"expr": "\"status\" IN (''draft'', ''pending_approval'', ''approved'', ''sent'', ''received'', ''cancelled'')", "name": "purchase_order_status_chk"}, "preset": "\"draft\"", "system": false, "nullable": true}, {"name": "subtotal", "type": "numeric(18,4)", "system": false, "computed": "sum(lines.amount)", "nullable": true}, {"name": "tax_total", "type": "numeric(18,4)", "system": false, "computed": "sum(lines.amount * lines.tax_rate / 100)", "nullable": true}, {"name": "grand_total", "type": "numeric(18,4)", "system": false, "computed": "subtotal + tax_total", "nullable": true}, {"name": "approved_by", "type": "uuid", "system": false, "nullable": true, "references": {"name": "purchase_order_approved_by_fk", "table": "users", "schema": "sd_core", "onDelete": "restrict"}}, {"name": "approved_at", "type": "timestamptz", "system": false, "nullable": true}, {"name": "notes", "type": "text", "system": false, "nullable": true}], "indexes": [{"name": "purchase_order_record_name_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "record_name"]}, {"name": "purchase_order_newest_idx", "where": "deleted_at IS NULL", "unique": false, "columns": ["tenant_id", "created_at", "id"]}, {"name": "purchase_order_supplier_idx", "unique": false, "columns": ["tenant_id", "supplier"]}, {"name": "purchase_order_request_idx", "unique": false, "columns": ["tenant_id", "request"]}, {"name": "purchase_order_order_date_idx", "unique": false, "columns": ["tenant_id", "order_date"]}, {"name": "purchase_order_status_idx", "unique": false, "columns": ["tenant_id", "status"]}, {"name": "purchase_order_approved_by_idx", "unique": false, "columns": ["tenant_id", "approved_by"]}], "primaryKey": "id"}, {"name": "purchase_order__lines", "object": "purchase_order", "parent": {"field": "lines", "table": "purchase_order"}, "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "parent_id", "type": "uuid", "system": true, "nullable": false, "references": {"name": "purchase_order__lines_parent_id_fk", "table": "purchase_order", "onDelete": "cascade"}}, {"name": "idx", "type": "int4", "system": true, "nullable": false}, {"name": "item", "type": "uuid", "system": false, "nullable": false, "references": {"name": "purchase_order__lines_item_fk", "table": "item", "onDelete": "restrict"}}, {"name": "qty", "type": "numeric(18,3)", "check": {"expr": "\"qty\" >= 0", "name": "purchase_order__lines_qty_chk"}, "system": false, "nullable": false}, {"name": "price", "type": "numeric(18,4)", "check": {"expr": "\"price\" >= 0", "name": "purchase_order__lines_price_chk"}, "system": false, "nullable": false}, {"name": "tax_rate", "type": "numeric(5,2)", "check": {"expr": "\"tax_rate\" >= 0 AND \"tax_rate\" <= 100", "name": "purchase_order__lines_tax_rate_chk"}, "preset": "20", "system": false, "nullable": true}, {"name": "amount", "type": "numeric(18,4)", "system": false, "computed": "qty * price", "nullable": true}], "indexes": [{"name": "purchase_order__lines_parent_id_idx", "unique": true, "columns": ["parent_id", "idx"]}, {"name": "purchase_order__lines_item_idx", "unique": false, "columns": ["tenant_id", "item"]}], "primaryKey": "id"}, {"name": "purchase_request", "object": "purchase_request", "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "record_name", "type": "text", "system": true, "nullable": false}, {"name": "created_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "created_by", "type": "uuid", "system": true, "nullable": true}, {"name": "updated_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "updated_by", "type": "uuid", "system": true, "nullable": true}, {"name": "version", "type": "int8", "system": true, "default": "1", "nullable": false}, {"name": "deleted_at", "type": "timestamptz", "system": true, "nullable": true}, {"name": "subject", "type": "text", "check": {"expr": "char_length(\"subject\") <= 140", "name": "purchase_request_subject_chk"}, "system": false, "nullable": false}, {"name": "request_date", "type": "date", "preset": "\"today\"", "system": false, "nullable": false}, {"name": "needed_by", "type": "date", "system": false, "nullable": true}, {"name": "status", "type": "text", "check": {"expr": "\"status\" IN (''draft'', ''submitted'', ''approved'', ''rejected'', ''ordered'')", "name": "purchase_request_status_chk"}, "preset": "\"draft\"", "system": false, "nullable": true}, {"name": "reason", "type": "text", "system": false, "nullable": true}, {"name": "estimated_total", "type": "numeric(18,4)", "system": false, "computed": "sum(lines.qty * lines.estimated_price)", "nullable": true}, {"name": "attachments", "type": "jsonb", "system": false, "nullable": true}], "indexes": [{"name": "purchase_request_record_name_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "record_name"]}, {"name": "purchase_request_newest_idx", "where": "deleted_at IS NULL", "unique": false, "columns": ["tenant_id", "created_at", "id"]}], "primaryKey": "id"}, {"name": "purchase_request__lines", "object": "purchase_request", "parent": {"field": "lines", "table": "purchase_request"}, "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "parent_id", "type": "uuid", "system": true, "nullable": false, "references": {"name": "purchase_request__lines_parent_id_fk", "table": "purchase_request", "onDelete": "cascade"}}, {"name": "idx", "type": "int4", "system": true, "nullable": false}, {"name": "item", "type": "uuid", "system": false, "nullable": false, "references": {"name": "purchase_request__lines_item_fk", "table": "item", "onDelete": "restrict"}}, {"name": "qty", "type": "numeric(18,3)", "check": {"expr": "\"qty\" >= 0", "name": "purchase_request__lines_qty_chk"}, "system": false, "nullable": false}, {"name": "estimated_price", "type": "numeric(18,4)", "check": {"expr": "\"estimated_price\" >= 0", "name": "purchase_request__lines_estimated_price_chk"}, "system": false, "nullable": true}, {"name": "note", "type": "text", "check": {"expr": "char_length(\"note\") <= 140", "name": "purchase_request__lines_note_chk"}, "system": false, "nullable": true}], "indexes": [{"name": "purchase_request__lines_parent_id_idx", "unique": true, "columns": ["parent_id", "idx"]}, {"name": "purchase_request__lines_item_idx", "unique": false, "columns": ["tenant_id", "item"]}], "primaryKey": "id"}, {"name": "supplier", "object": "supplier", "columns": [{"name": "id", "type": "uuid", "system": true, "nullable": false}, {"name": "tenant_id", "type": "uuid", "system": true, "nullable": false}, {"name": "record_name", "type": "text", "system": true, "nullable": false}, {"name": "created_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "created_by", "type": "uuid", "system": true, "nullable": true}, {"name": "updated_at", "type": "timestamptz", "system": true, "default": "now()", "nullable": false}, {"name": "updated_by", "type": "uuid", "system": true, "nullable": true}, {"name": "version", "type": "int8", "system": true, "default": "1", "nullable": false}, {"name": "deleted_at", "type": "timestamptz", "system": true, "nullable": true}, {"name": "supplier_name", "type": "text", "check": {"expr": "char_length(\"supplier_name\") <= 140", "name": "supplier_supplier_name_chk"}, "system": false, "nullable": false}, {"name": "tax_id", "type": "text", "check": {"expr": "char_length(\"tax_id\") <= 20", "name": "supplier_tax_id_chk"}, "system": false, "nullable": true}, {"name": "email", "type": "text", "system": false, "nullable": true}, {"name": "phone", "type": "text", "system": false, "nullable": true}, {"name": "website", "type": "text", "system": false, "nullable": true}, {"name": "address", "type": "text", "system": false, "nullable": true}, {"name": "payment_terms_days", "type": "int8", "check": {"expr": "\"payment_terms_days\" >= 0 AND \"payment_terms_days\" <= 365", "name": "supplier_payment_terms_days_chk"}, "preset": "30", "system": false, "nullable": true}, {"name": "active", "type": "boolean", "preset": "true", "system": false, "nullable": true}], "indexes": [{"name": "supplier_record_name_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "record_name"]}, {"name": "supplier_newest_idx", "where": "deleted_at IS NULL", "unique": false, "columns": ["tenant_id", "created_at", "id"]}, {"name": "supplier_supplier_name_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "supplier_name"]}, {"name": "supplier_tax_id_uq", "where": "deleted_at IS NULL", "unique": true, "columns": ["tenant_id", "tax_id"]}], "primaryKey": "id"}]}', '2027-01-01 09:55:57.20593+00');

INSERT INTO sd_meta.series VALUES ('01a2d0ad-75de-7000-8baf-99006f55fe29', 'supplier:SUP-{#####}', 1);
INSERT INTO sd_meta.series VALUES ('01a2d0ad-75de-7000-8baf-99006f55fe29', 'purchase_request:PR-2027-{#####}', 1);
INSERT INTO sd_meta.series VALUES ('01a2d0ad-75de-7000-8baf-99006f55fe29', 'purchase_order:PO-2027-{#####}', 4);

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

ALTER TABLE ONLY sd_core.approvals
    ADD CONSTRAINT approvals_pkey PRIMARY KEY (tenant_id, app, object, record_id, transition, user_id);

ALTER TABLE ONLY sd_core.assignments
    ADD CONSTRAINT assignments_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.audit_heads
    ADD CONSTRAINT audit_heads_pkey PRIMARY KEY (tenant_id, app, object, record_id);

ALTER TABLE ONLY sd_core.audit
    ADD CONSTRAINT audit_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.calendar_feeds
    ADD CONSTRAINT calendar_feeds_key_hash_key UNIQUE (key_hash);

ALTER TABLE ONLY sd_core.calendar_feeds
    ADD CONSTRAINT calendar_feeds_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.comments
    ADD CONSTRAINT comments_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.email_rules
    ADD CONSTRAINT email_rules_pkey PRIMARY KEY (tenant_id, app, object, name);

ALTER TABLE ONLY sd_core.history_checks
    ADD CONSTRAINT history_checks_pkey PRIMARY KEY (tenant_id, app);

ALTER TABLE ONLY sd_core.imports
    ADD CONSTRAINT imports_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.job_runs
    ADD CONSTRAINT job_runs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.jobs
    ADD CONSTRAINT jobs_pkey PRIMARY KEY (app, name);

ALTER TABLE ONLY sd_core.keeping
    ADD CONSTRAINT keeping_pkey PRIMARY KEY (tenant_id, app, object);

ALTER TABLE ONLY sd_core.list_defaults
    ADD CONSTRAINT list_defaults_pkey PRIMARY KEY (tenant_id, user_id, app, object);

ALTER TABLE ONLY sd_core.memberships
    ADD CONSTRAINT memberships_pkey PRIMARY KEY (tenant_id, user_id);

ALTER TABLE ONLY sd_core.meta
    ADD CONSTRAINT meta_pkey PRIMARY KEY (key);

ALTER TABLE ONLY sd_core.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.old_names
    ADD CONSTRAINT old_names_pkey PRIMARY KEY (app, object, field, name);

ALTER TABLE ONLY sd_core.organisations
    ADD CONSTRAINT organisations_pkey PRIMARY KEY (tenant_id);

ALTER TABLE ONLY sd_core.outbox
    ADD CONSTRAINT outbox_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.password_links
    ADD CONSTRAINT password_links_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.password_links
    ADD CONSTRAINT password_links_token_hash_key UNIQUE (token_hash);

ALTER TABLE ONLY sd_core.proposals
    ADD CONSTRAINT proposals_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.rate_windows
    ADD CONSTRAINT rate_windows_pkey PRIMARY KEY (key, window_start);

ALTER TABLE ONLY sd_core.recovery_codes
    ADD CONSTRAINT recovery_codes_pkey PRIMARY KEY (user_id, code_hash);

ALTER TABLE ONLY sd_core.reminders
    ADD CONSTRAINT reminders_pkey PRIMARY KEY (tenant_id, app, object, record_id, name);

ALTER TABLE ONLY sd_core.renames
    ADD CONSTRAINT renames_pkey PRIMARY KEY (app, object, field, was);

ALTER TABLE ONLY sd_core.repeats
    ADD CONSTRAINT repeats_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.repeats
    ADD CONSTRAINT repeats_tenant_id_app_object_record_id_key UNIQUE (tenant_id, app, object, record_id);

ALTER TABLE ONLY sd_core.report_mails
    ADD CONSTRAINT report_mails_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.report_mails
    ADD CONSTRAINT report_mails_tenant_id_user_id_app_object_view_query_key UNIQUE (tenant_id, user_id, app, object, view, query);

ALTER TABLE ONLY sd_core.saved_filters
    ADD CONSTRAINT saved_filters_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.second_steps
    ADD CONSTRAINT second_steps_pkey PRIMARY KEY (user_id);

ALTER TABLE ONLY sd_core.sendings
    ADD CONSTRAINT sendings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.sign_ins
    ADD CONSTRAINT sign_ins_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.signal_alerts
    ADD CONSTRAINT signal_alerts_pkey PRIMARY KEY (tenant_id, app, signal, alert, key);

ALTER TABLE ONLY sd_core.signal_key_silence
    ADD CONSTRAINT signal_key_silence_pkey PRIMARY KEY (tenant_id, app, signal, key);

ALTER TABLE ONLY sd_core.signal_notices
    ADD CONSTRAINT signal_notices_pkey PRIMARY KEY (tenant_id, app, signal, alert);

ALTER TABLE ONLY sd_core.signal_silence
    ADD CONSTRAINT signal_silence_pkey PRIMARY KEY (tenant_id, app, object, record_id);

ALTER TABLE ONLY sd_core.stand_ins
    ADD CONSTRAINT stand_ins_pkey PRIMARY KEY (tenant_id, user_id);

ALTER TABLE ONLY sd_core.take_outs
    ADD CONSTRAINT take_outs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.tenants
    ADD CONSTRAINT tenants_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.tokens
    ADD CONSTRAINT tokens_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.tokens
    ADD CONSTRAINT tokens_token_hash_key UNIQUE (token_hash);

ALTER TABLE ONLY sd_core.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_core.watches
    ADD CONSTRAINT watches_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sd_meta.schema_snapshot
    ADD CONSTRAINT schema_snapshot_pkey PRIMARY KEY (schema_name);

ALTER TABLE ONLY sd_meta.series
    ADD CONSTRAINT series_pkey PRIMARY KEY (tenant_id, key);

CREATE INDEX contact_full_name_idx ON app_purchasing.contact USING btree (tenant_id, full_name);

CREATE INDEX contact_newest_idx ON app_purchasing.contact USING btree (tenant_id, created_at, id) WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX contact_record_name_uq ON app_purchasing.contact USING btree (tenant_id, record_name) WHERE (deleted_at IS NULL);

CREATE INDEX contact_supplier_idx ON app_purchasing.contact USING btree (tenant_id, supplier);

CREATE INDEX item_default_supplier_idx ON app_purchasing.item USING btree (tenant_id, default_supplier);

CREATE UNIQUE INDEX item_item_code_uq ON app_purchasing.item USING btree (tenant_id, item_code) WHERE (deleted_at IS NULL);

CREATE INDEX item_item_name_idx ON app_purchasing.item USING btree (tenant_id, item_name);

CREATE INDEX item_newest_idx ON app_purchasing.item USING btree (tenant_id, created_at, id) WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX item_record_name_uq ON app_purchasing.item USING btree (tenant_id, record_name) WHERE (deleted_at IS NULL);

CREATE INDEX purchase_order__lines_item_idx ON app_purchasing.purchase_order__lines USING btree (tenant_id, item);

CREATE UNIQUE INDEX purchase_order__lines_parent_id_idx ON app_purchasing.purchase_order__lines USING btree (parent_id, idx);

CREATE INDEX purchase_order_approved_by_idx ON app_purchasing.purchase_order USING btree (tenant_id, approved_by);

CREATE INDEX purchase_order_newest_idx ON app_purchasing.purchase_order USING btree (tenant_id, created_at, id) WHERE (deleted_at IS NULL);

CREATE INDEX purchase_order_order_date_idx ON app_purchasing.purchase_order USING btree (tenant_id, order_date);

CREATE UNIQUE INDEX purchase_order_record_name_uq ON app_purchasing.purchase_order USING btree (tenant_id, record_name) WHERE (deleted_at IS NULL);

CREATE INDEX purchase_order_request_idx ON app_purchasing.purchase_order USING btree (tenant_id, request);

CREATE INDEX purchase_order_status_idx ON app_purchasing.purchase_order USING btree (tenant_id, status);

CREATE INDEX purchase_order_supplier_idx ON app_purchasing.purchase_order USING btree (tenant_id, supplier);

CREATE INDEX purchase_request__lines_item_idx ON app_purchasing.purchase_request__lines USING btree (tenant_id, item);

CREATE UNIQUE INDEX purchase_request__lines_parent_id_idx ON app_purchasing.purchase_request__lines USING btree (parent_id, idx);

CREATE INDEX purchase_request_newest_idx ON app_purchasing.purchase_request USING btree (tenant_id, created_at, id) WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX purchase_request_record_name_uq ON app_purchasing.purchase_request USING btree (tenant_id, record_name) WHERE (deleted_at IS NULL);

CREATE INDEX supplier_newest_idx ON app_purchasing.supplier USING btree (tenant_id, created_at, id) WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX supplier_record_name_uq ON app_purchasing.supplier USING btree (tenant_id, record_name) WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX supplier_supplier_name_uq ON app_purchasing.supplier USING btree (tenant_id, supplier_name) WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX supplier_tax_id_uq ON app_purchasing.supplier USING btree (tenant_id, tax_id) WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX assignments_open_uq ON sd_core.assignments USING btree (tenant_id, app, object, record_id, user_id) WHERE ((done_at IS NULL) AND (removed_at IS NULL));

CREATE INDEX assignments_record_idx ON sd_core.assignments USING btree (tenant_id, app, object, record_id);

CREATE INDEX assignments_user_idx ON sd_core.assignments USING btree (tenant_id, app, object, user_id) WHERE ((done_at IS NULL) AND (removed_at IS NULL));

CREATE INDEX audit_import_idx ON sd_core.audit USING btree (import_id) WHERE (import_id IS NOT NULL);

CREATE INDEX audit_newest_idx ON sd_core.audit USING btree (tenant_id, app, object, at);

CREATE INDEX audit_record_idx ON sd_core.audit USING btree (tenant_id, app, object, record_id, at);

CREATE INDEX calendar_feeds_user_idx ON sd_core.calendar_feeds USING btree (tenant_id, user_id);

CREATE INDEX comments_record_idx ON sd_core.comments USING btree (tenant_id, app, object, record_id, created_at);

CREATE INDEX imports_object_idx ON sd_core.imports USING btree (tenant_id, app, object, at);

CREATE INDEX job_runs_idx ON sd_core.job_runs USING btree (app, name, started_at);

CREATE INDEX login_failures_idx ON sd_core.login_failures USING btree (key, at);

CREATE INDEX notifications_user_idx ON sd_core.notifications USING btree (tenant_id, user_id, created_at);

CREATE INDEX outbox_due_idx ON sd_core.outbox USING btree (status, next_attempt_at);

CREATE INDEX password_links_user_idx ON sd_core.password_links USING btree (user_id, created_at);

CREATE INDEX proposals_open_idx ON sd_core.proposals USING btree (tenant_id, app, status, created_at);

CREATE INDEX proposals_record_idx ON sd_core.proposals USING btree (tenant_id, app, object, record_id);

CREATE INDEX repeats_due_idx ON sd_core.repeats USING btree (app, next_on);

CREATE INDEX report_mails_due_idx ON sd_core.report_mails USING btree (app, next_run_at);

CREATE UNIQUE INDEX saved_filters_name_uq ON sd_core.saved_filters USING btree (tenant_id, user_id, app, object, lower(name));

CREATE INDEX sendings_due_idx ON sd_core.sendings USING btree (app, tenant_id, created_at) WHERE (status = 'due'::text);

CREATE INDEX sendings_record_idx ON sd_core.sendings USING btree (tenant_id, app, object, record_id);

CREATE INDEX sendings_user_idx ON sd_core.sendings USING btree (tenant_id, user_id, created_at);

CREATE INDEX sendings_written_idx ON sd_core.sendings USING btree (tenant_id, written_at) WHERE (rule IS NOT NULL);

CREATE INDEX sign_ins_user_idx ON sd_core.sign_ins USING btree (user_id, at);

CREATE INDEX stand_ins_by_idx ON sd_core.stand_ins USING btree (tenant_id, stand_in_id);

CREATE INDEX take_outs_tenant_idx ON sd_core.take_outs USING btree (tenant_id, user_id);

CREATE INDEX tokens_user_idx ON sd_core.tokens USING btree (user_id);

CREATE UNIQUE INDEX users_email_uq ON sd_core.users USING btree (lower(email));

CREATE UNIQUE INDEX watches_open_idx ON sd_core.watches USING btree (tenant_id, app, object, view, measure, key) WHERE (closed_at IS NULL);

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

ALTER TABLE ONLY sd_core.approvals
    ADD CONSTRAINT approvals_behalf_of_fkey FOREIGN KEY (behalf_of) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.approvals
    ADD CONSTRAINT approvals_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.approvals
    ADD CONSTRAINT approvals_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.assignments
    ADD CONSTRAINT assignments_assigned_by_fkey FOREIGN KEY (assigned_by) REFERENCES sd_core.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY sd_core.assignments
    ADD CONSTRAINT assignments_done_by_fkey FOREIGN KEY (done_by) REFERENCES sd_core.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY sd_core.assignments
    ADD CONSTRAINT assignments_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.assignments
    ADD CONSTRAINT assignments_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.calendar_feeds
    ADD CONSTRAINT calendar_feeds_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.calendar_feeds
    ADD CONSTRAINT calendar_feeds_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.comments
    ADD CONSTRAINT comments_author_id_fkey FOREIGN KEY (author_id) REFERENCES sd_core.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY sd_core.comments
    ADD CONSTRAINT comments_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.email_rules
    ADD CONSTRAINT email_rules_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.email_rules
    ADD CONSTRAINT email_rules_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY sd_core.history_checks
    ADD CONSTRAINT history_checks_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.keeping
    ADD CONSTRAINT keeping_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.keeping
    ADD CONSTRAINT keeping_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY sd_core.list_defaults
    ADD CONSTRAINT list_defaults_filter_id_fkey FOREIGN KEY (filter_id) REFERENCES sd_core.saved_filters(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.list_defaults
    ADD CONSTRAINT list_defaults_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.list_defaults
    ADD CONSTRAINT list_defaults_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.memberships
    ADD CONSTRAINT memberships_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.memberships
    ADD CONSTRAINT memberships_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.notifications
    ADD CONSTRAINT notifications_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.organisations
    ADD CONSTRAINT organisations_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.outbox
    ADD CONSTRAINT outbox_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.password_links
    ADD CONSTRAINT password_links_created_by_fkey FOREIGN KEY (created_by) REFERENCES sd_core.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY sd_core.password_links
    ADD CONSTRAINT password_links_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.password_links
    ADD CONSTRAINT password_links_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.proposals
    ADD CONSTRAINT proposals_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES sd_core.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY sd_core.proposals
    ADD CONSTRAINT proposals_proposed_by_fkey FOREIGN KEY (proposed_by) REFERENCES sd_core.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY sd_core.proposals
    ADD CONSTRAINT proposals_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.recovery_codes
    ADD CONSTRAINT recovery_codes_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.reminders
    ADD CONSTRAINT reminders_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.repeats
    ADD CONSTRAINT repeats_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.repeats
    ADD CONSTRAINT repeats_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.report_mails
    ADD CONSTRAINT report_mails_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.report_mails
    ADD CONSTRAINT report_mails_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.saved_filters
    ADD CONSTRAINT saved_filters_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.saved_filters
    ADD CONSTRAINT saved_filters_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.second_steps
    ADD CONSTRAINT second_steps_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.sendings
    ADD CONSTRAINT sendings_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.sendings
    ADD CONSTRAINT sendings_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.sign_ins
    ADD CONSTRAINT sign_ins_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.sign_ins
    ADD CONSTRAINT sign_ins_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.signal_alerts
    ADD CONSTRAINT signal_alerts_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.signal_key_silence
    ADD CONSTRAINT signal_key_silence_muted_by_fkey FOREIGN KEY (muted_by) REFERENCES sd_core.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY sd_core.signal_key_silence
    ADD CONSTRAINT signal_key_silence_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.signal_notices
    ADD CONSTRAINT signal_notices_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.signal_silence
    ADD CONSTRAINT signal_silence_muted_by_fkey FOREIGN KEY (muted_by) REFERENCES sd_core.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY sd_core.signal_silence
    ADD CONSTRAINT signal_silence_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.stand_ins
    ADD CONSTRAINT stand_ins_stand_in_id_fkey FOREIGN KEY (stand_in_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.stand_ins
    ADD CONSTRAINT stand_ins_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.stand_ins
    ADD CONSTRAINT stand_ins_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.take_outs
    ADD CONSTRAINT take_outs_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.take_outs
    ADD CONSTRAINT take_outs_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.tokens
    ADD CONSTRAINT tokens_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.tokens
    ADD CONSTRAINT tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES sd_core.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sd_core.watches
    ADD CONSTRAINT watches_muted_by_fkey FOREIGN KEY (muted_by) REFERENCES sd_core.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY sd_core.watches
    ADD CONSTRAINT watches_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES sd_core.tenants(id) ON DELETE CASCADE;

RESET check_function_bodies;
