// SPDX-License-Identifier: AGPL-3.0-or-later
import type { FileRef, HookRecord, HookRow } from '@specdesk/core';

/**
 * What the records of this app hold. Written by `specdesk types`; do not edit.
 * Decimals and money are text ("12.50"), dates too; links are ids.
 */
export interface Objects {
  contact: Contact;
  item: Item;
  purchase_order: PurchaseOrder;
  purchase_request: PurchaseRequest;
  supplier: Supplier;
}

export interface Contact extends HookRecord {
  full_name: string;
  job_title: string | null;
  email: string | null;
  phone: string | null;
  active: boolean | null;
  supplier: string | null;
}

export interface Item extends HookRecord {
  item_code: string;
  item_name: string;
  unit: "pcs" | "kg" | "m" | "l" | "h";
  default_supplier: string | null;
  last_price: string | null;
  description: string | null;
  image: FileRef | null;
  active: boolean | null;
}

export interface PurchaseOrder extends HookRecord<"submit" | "approve" | "send_back" | "send" | "receive" | "cancel"> {
  readonly amends: string | null;
  readonly replaced_by: string | null;
  supplier: string;
  request: string | null;
  order_date: string;
  delivery_date: string | null;
  status: "draft" | "pending_approval" | "approved" | "sent" | "received" | "cancelled" | null;
  lines: PurchaseOrderLines[];
  readonly subtotal: string | null;
  readonly tax_total: string | null;
  readonly grand_total: string | null;
  approved_by: string | null;
  approved_at: string | null;
  notes: string | null;
}

export interface PurchaseOrderLines extends HookRow {
  item: string;
  qty: string;
  price: string;
  tax_rate: string | null;
  readonly amount: string | null;
}

export interface PurchaseRequest extends HookRecord<"submit" | "approve" | "reject" | "order"> {
  subject: string;
  request_date: string;
  needed_by: string | null;
  status: "draft" | "submitted" | "approved" | "rejected" | "ordered" | null;
  reason: string | null;
  lines: PurchaseRequestLines[];
  readonly estimated_total: string | null;
  attachments: FileRef[] | null;
}

export interface PurchaseRequestLines extends HookRow {
  item: string;
  qty: string;
  estimated_price: string | null;
  note: string | null;
}

export interface Supplier extends HookRecord {
  supplier_name: string;
  tax_id: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  address: string | null;
  payment_terms_days: number | null;
  active: boolean | null;
}
