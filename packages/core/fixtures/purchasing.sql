CREATE SCHEMA IF NOT EXISTS "app_purchasing";

CREATE TABLE "app_purchasing"."contact" (
  "id" uuid NOT NULL,
  "tenant_id" uuid NOT NULL,
  "record_name" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "created_by" uuid,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "updated_by" uuid,
  "version" int8 NOT NULL DEFAULT 1,
  "deleted_at" timestamptz,
  "full_name" text NOT NULL CONSTRAINT "contact_full_name_chk" CHECK (char_length("full_name") <= 140),
  "job_title" text CONSTRAINT "contact_job_title_chk" CHECK (char_length("job_title") <= 140),
  "email" text,
  "phone" text,
  "active" boolean,
  "supplier" uuid,
  CONSTRAINT "contact_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "app_purchasing"."item" (
  "id" uuid NOT NULL,
  "tenant_id" uuid NOT NULL,
  "record_name" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "created_by" uuid,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "updated_by" uuid,
  "version" int8 NOT NULL DEFAULT 1,
  "deleted_at" timestamptz,
  "item_code" text NOT NULL CONSTRAINT "item_item_code_chk" CHECK (char_length("item_code") <= 40),
  "item_name" text NOT NULL CONSTRAINT "item_item_name_chk" CHECK (char_length("item_name") <= 140),
  "unit" text NOT NULL CONSTRAINT "item_unit_chk" CHECK ("unit" IN ('pcs', 'kg', 'm', 'l', 'h')),
  "default_supplier" uuid,
  "last_price" numeric(18,4) CONSTRAINT "item_last_price_chk" CHECK ("last_price" >= 0),
  "description" text,
  "image" jsonb,
  "active" boolean,
  CONSTRAINT "item_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "app_purchasing"."purchase_order" (
  "id" uuid NOT NULL,
  "tenant_id" uuid NOT NULL,
  "record_name" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "created_by" uuid,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "updated_by" uuid,
  "version" int8 NOT NULL DEFAULT 1,
  "deleted_at" timestamptz,
  "amends" uuid,
  "replaced_by" uuid,
  "supplier" uuid NOT NULL,
  "request" uuid,
  "order_date" date NOT NULL,
  "delivery_date" date,
  "status" text CONSTRAINT "purchase_order_status_chk" CHECK ("status" IN ('draft', 'pending_approval', 'approved', 'sent', 'received', 'cancelled')),
  "subtotal" numeric(18,4),
  "tax_total" numeric(18,4),
  "grand_total" numeric(18,4),
  "approved_by" uuid,
  "approved_at" timestamptz,
  "notes" text,
  CONSTRAINT "purchase_order_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "app_purchasing"."purchase_order__lines" (
  "id" uuid NOT NULL,
  "tenant_id" uuid NOT NULL,
  "parent_id" uuid NOT NULL,
  "idx" int4 NOT NULL,
  "item" uuid NOT NULL,
  "qty" numeric(18,3) NOT NULL CONSTRAINT "purchase_order__lines_qty_chk" CHECK ("qty" >= 0),
  "price" numeric(18,4) NOT NULL CONSTRAINT "purchase_order__lines_price_chk" CHECK ("price" >= 0),
  "tax_rate" numeric(5,2) CONSTRAINT "purchase_order__lines_tax_rate_chk" CHECK ("tax_rate" >= 0 AND "tax_rate" <= 100),
  "amount" numeric(18,4),
  CONSTRAINT "purchase_order__lines_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "app_purchasing"."purchase_request" (
  "id" uuid NOT NULL,
  "tenant_id" uuid NOT NULL,
  "record_name" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "created_by" uuid,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "updated_by" uuid,
  "version" int8 NOT NULL DEFAULT 1,
  "deleted_at" timestamptz,
  "subject" text NOT NULL CONSTRAINT "purchase_request_subject_chk" CHECK (char_length("subject") <= 140),
  "request_date" date NOT NULL,
  "needed_by" date,
  "status" text CONSTRAINT "purchase_request_status_chk" CHECK ("status" IN ('draft', 'submitted', 'approved', 'rejected', 'ordered')),
  "reason" text,
  "estimated_total" numeric(18,4),
  "attachments" jsonb,
  CONSTRAINT "purchase_request_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "app_purchasing"."purchase_request__lines" (
  "id" uuid NOT NULL,
  "tenant_id" uuid NOT NULL,
  "parent_id" uuid NOT NULL,
  "idx" int4 NOT NULL,
  "item" uuid NOT NULL,
  "qty" numeric(18,3) NOT NULL CONSTRAINT "purchase_request__lines_qty_chk" CHECK ("qty" >= 0),
  "estimated_price" numeric(18,4) CONSTRAINT "purchase_request__lines_estimated_price_chk" CHECK ("estimated_price" >= 0),
  "note" text CONSTRAINT "purchase_request__lines_note_chk" CHECK (char_length("note") <= 140),
  CONSTRAINT "purchase_request__lines_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "app_purchasing"."supplier" (
  "id" uuid NOT NULL,
  "tenant_id" uuid NOT NULL,
  "record_name" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "created_by" uuid,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "updated_by" uuid,
  "version" int8 NOT NULL DEFAULT 1,
  "deleted_at" timestamptz,
  "supplier_name" text NOT NULL CONSTRAINT "supplier_supplier_name_chk" CHECK (char_length("supplier_name") <= 140),
  "tax_id" text CONSTRAINT "supplier_tax_id_chk" CHECK (char_length("tax_id") <= 20),
  "email" text,
  "phone" text,
  "website" text,
  "address" text,
  "payment_terms_days" int8 CONSTRAINT "supplier_payment_terms_days_chk" CHECK ("payment_terms_days" >= 0 AND "payment_terms_days" <= 365),
  "active" boolean,
  CONSTRAINT "supplier_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "app_purchasing"."contact" ADD CONSTRAINT "contact_supplier_fk" FOREIGN KEY ("supplier") REFERENCES "app_purchasing"."supplier" ("id") ON DELETE RESTRICT;

ALTER TABLE "app_purchasing"."item" ADD CONSTRAINT "item_default_supplier_fk" FOREIGN KEY ("default_supplier") REFERENCES "app_purchasing"."supplier" ("id") ON DELETE RESTRICT;

ALTER TABLE "app_purchasing"."purchase_order" ADD CONSTRAINT "purchase_order_supplier_fk" FOREIGN KEY ("supplier") REFERENCES "app_purchasing"."supplier" ("id") ON DELETE RESTRICT;

ALTER TABLE "app_purchasing"."purchase_order" ADD CONSTRAINT "purchase_order_request_fk" FOREIGN KEY ("request") REFERENCES "app_purchasing"."purchase_request" ("id") ON DELETE RESTRICT;

ALTER TABLE "app_purchasing"."purchase_order" ADD CONSTRAINT "purchase_order_approved_by_fk" FOREIGN KEY ("approved_by") REFERENCES "sd_core"."users" ("id") ON DELETE RESTRICT;

ALTER TABLE "app_purchasing"."purchase_order__lines" ADD CONSTRAINT "purchase_order__lines_parent_id_fk" FOREIGN KEY ("parent_id") REFERENCES "app_purchasing"."purchase_order" ("id") ON DELETE CASCADE;

ALTER TABLE "app_purchasing"."purchase_order__lines" ADD CONSTRAINT "purchase_order__lines_item_fk" FOREIGN KEY ("item") REFERENCES "app_purchasing"."item" ("id") ON DELETE RESTRICT;

ALTER TABLE "app_purchasing"."purchase_request__lines" ADD CONSTRAINT "purchase_request__lines_parent_id_fk" FOREIGN KEY ("parent_id") REFERENCES "app_purchasing"."purchase_request" ("id") ON DELETE CASCADE;

ALTER TABLE "app_purchasing"."purchase_request__lines" ADD CONSTRAINT "purchase_request__lines_item_fk" FOREIGN KEY ("item") REFERENCES "app_purchasing"."item" ("id") ON DELETE RESTRICT;

CREATE UNIQUE INDEX "contact_record_name_uq" ON "app_purchasing"."contact" ("tenant_id", "record_name") WHERE deleted_at IS NULL;

CREATE INDEX "contact_newest_idx" ON "app_purchasing"."contact" ("tenant_id", "created_at", "id") WHERE deleted_at IS NULL;

CREATE INDEX "contact_full_name_idx" ON "app_purchasing"."contact" ("tenant_id", "full_name");

CREATE INDEX "contact_supplier_idx" ON "app_purchasing"."contact" ("tenant_id", "supplier");

CREATE UNIQUE INDEX "item_record_name_uq" ON "app_purchasing"."item" ("tenant_id", "record_name") WHERE deleted_at IS NULL;

CREATE INDEX "item_newest_idx" ON "app_purchasing"."item" ("tenant_id", "created_at", "id") WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX "item_item_code_uq" ON "app_purchasing"."item" ("tenant_id", "item_code") WHERE deleted_at IS NULL;

CREATE INDEX "item_item_name_idx" ON "app_purchasing"."item" ("tenant_id", "item_name");

CREATE INDEX "item_default_supplier_idx" ON "app_purchasing"."item" ("tenant_id", "default_supplier");

CREATE UNIQUE INDEX "purchase_order_record_name_uq" ON "app_purchasing"."purchase_order" ("tenant_id", "record_name") WHERE deleted_at IS NULL;

CREATE INDEX "purchase_order_newest_idx" ON "app_purchasing"."purchase_order" ("tenant_id", "created_at", "id") WHERE deleted_at IS NULL;

CREATE INDEX "purchase_order_supplier_idx" ON "app_purchasing"."purchase_order" ("tenant_id", "supplier");

CREATE INDEX "purchase_order_request_idx" ON "app_purchasing"."purchase_order" ("tenant_id", "request");

CREATE INDEX "purchase_order_order_date_idx" ON "app_purchasing"."purchase_order" ("tenant_id", "order_date");

CREATE INDEX "purchase_order_status_idx" ON "app_purchasing"."purchase_order" ("tenant_id", "status");

CREATE INDEX "purchase_order_approved_by_idx" ON "app_purchasing"."purchase_order" ("tenant_id", "approved_by");

CREATE UNIQUE INDEX "purchase_order__lines_parent_id_idx" ON "app_purchasing"."purchase_order__lines" ("parent_id", "idx");

CREATE INDEX "purchase_order__lines_item_idx" ON "app_purchasing"."purchase_order__lines" ("tenant_id", "item");

CREATE UNIQUE INDEX "purchase_request_record_name_uq" ON "app_purchasing"."purchase_request" ("tenant_id", "record_name") WHERE deleted_at IS NULL;

CREATE INDEX "purchase_request_newest_idx" ON "app_purchasing"."purchase_request" ("tenant_id", "created_at", "id") WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX "purchase_request__lines_parent_id_idx" ON "app_purchasing"."purchase_request__lines" ("parent_id", "idx");

CREATE INDEX "purchase_request__lines_item_idx" ON "app_purchasing"."purchase_request__lines" ("tenant_id", "item");

CREATE UNIQUE INDEX "supplier_record_name_uq" ON "app_purchasing"."supplier" ("tenant_id", "record_name") WHERE deleted_at IS NULL;

CREATE INDEX "supplier_newest_idx" ON "app_purchasing"."supplier" ("tenant_id", "created_at", "id") WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX "supplier_supplier_name_uq" ON "app_purchasing"."supplier" ("tenant_id", "supplier_name") WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX "supplier_tax_id_uq" ON "app_purchasing"."supplier" ("tenant_id", "tax_id") WHERE deleted_at IS NULL;
