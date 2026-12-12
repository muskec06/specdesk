// SPDX-License-Identifier: AGPL-3.0-or-later
import { fileURLToPath } from 'node:url';
import type { Ctx, Doc, RecordService } from '@specdesk/core';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';

/** Root of the example app (app.yaml, objects/). */
export const APP_DIR = fileURLToPath(new URL('..', import.meta.url));

export async function loadPurchasing(): Promise<SpecModel> {
  const r = await loadSpecDir(APP_DIR);
  if (!r.model) throw new Error(`examples/purchasing has ${r.diagnostics.length} spec errors`);
  return r.model;
}

/** Small deterministic random generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SeedOptions {
  suppliers?: number;
  items?: number;
  requests?: number;
  orders?: number;
  /** Same seed → same data. */
  seed?: number;
}

export interface SeedResult {
  suppliers: Doc[];
  items: Doc[];
  requests: Doc[];
  orders: Doc[];
}

const WORDS = [
  'Steel',
  'Paper',
  'Cable',
  'Valve',
  'Bolt',
  'Paint',
  'Glove',
  'Filter',
  'Pump',
  'Tape',
];
const UNITS = ['pcs', 'kg', 'm', 'l'];

/** Fills one tenant with realistic purchasing data through the record service. */
export async function seed(
  svc: RecordService,
  ctx: Ctx,
  opts: SeedOptions = {},
): Promise<SeedResult> {
  const r = rng(opts.seed ?? 1);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)]!;
  const amount = (max: number) => (Math.round(r() * max * 100) / 100 + 0.01).toFixed(2);
  const day = (offset: number) =>
    new Date(Date.UTC(2026, 0, 1 + offset)).toISOString().slice(0, 10);
  const out: SeedResult = { suppliers: [], items: [], requests: [], orders: [] };

  for (let i = 1; i <= (opts.suppliers ?? 5); i++) {
    out.suppliers.push(
      await svc.insert(ctx, 'supplier', {
        supplier_name: `${pick(WORDS)} Supply ${i}`,
        email: `sales${i}@supplier${i}.example`,
        payment_terms_days: pick([0, 15, 30, 60]),
      }),
    );
  }
  for (let i = 1; i <= (opts.items ?? 20); i++) {
    out.items.push(
      await svc.insert(ctx, 'item', {
        item_code: `ITM-${String(i).padStart(4, '0')}`,
        item_name: `${pick(WORDS)} ${pick(WORDS).toLowerCase()} ${i}`,
        unit: pick(UNITS),
        default_supplier: pick(out.suppliers).id,
      }),
    );
  }
  const lines = (withPrice: boolean) =>
    Array.from({ length: 1 + Math.floor(r() * 4) }, () => ({
      item: pick(out.items).id,
      qty: (1 + Math.floor(r() * 50)).toString(),
      ...(withPrice ? { price: amount(500) } : { estimated_price: amount(500) }),
    }));
  for (let i = 0; i < (opts.requests ?? 10); i++) {
    out.requests.push(
      await svc.insert(ctx, 'purchase_request', {
        subject: `${pick(WORDS)} for site ${1 + (i % 3)}`,
        request_date: day(i),
        lines: lines(false),
      }),
    );
  }
  for (let i = 0; i < (opts.orders ?? 10); i++) {
    const req = out.requests.length && r() < 0.5 ? pick(out.requests) : undefined;
    out.orders.push(
      await svc.insert(ctx, 'purchase_order', {
        supplier: pick(out.suppliers).id,
        ...(req ? { request: req.id } : {}),
        order_date: day(i + 5),
        lines: lines(true),
      }),
    );
  }
  return out;
}
