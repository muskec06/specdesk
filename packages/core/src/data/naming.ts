// SPDX-License-Identifier: AGPL-3.0-or-later
import { wallClock, type ObjectDef } from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { ValidationError } from './validate.js';

/** Next value of a counter; atomic and held until the transaction ends. */
export type NextValue = (key: string) => Promise<number>;

const TOKEN = /\{([^{}]*)\}/g;
const COUNTER = /^#{1,10}$/;

function datePart(token: string, now: Date): string | undefined {
  const y = String(now.getUTCFullYear());
  switch (token) {
    case 'YYYY':
      return y;
    case 'YY':
      return y.slice(-2);
    case 'MM':
      return String(now.getUTCMonth() + 1).padStart(2, '0');
    case 'DD':
      return String(now.getUTCDate()).padStart(2, '0');
    default:
      return undefined;
  }
}

/**
 * Renders a naming pattern such as "PO-{YYYY}-{#####}".
 * Dates are those of the app's time zone (else UTC); `{field}` takes the field value; the counter key is the pattern with
 * every other token filled in, so "{YYYY}" restarts the counter each year.
 */
export async function renderName(
  object: ObjectDef,
  pattern: string,
  values: Record<string, unknown>,
  now: Date,
  next: NextValue,
): Promise<string> {
  const day = wallClock(now, object.timezone);
  const missing: string[] = [];
  const fill = (withCounter: string | undefined): string =>
    pattern.replace(TOKEN, (_m, token: string) => {
      if (COUNTER.test(token))
        return withCounter === undefined ? `{${token}}` : withCounter.padStart(token.length, '0');
      const d = datePart(token, day);
      if (d !== undefined) return d;
      const v = values[token];
      if (v === undefined || v === null || v === '') {
        missing.push(token);
        return '';
      }
      return String(v);
    });
  const key = `${object.name}:${fill(undefined)}`;
  if (missing.length) {
    throw new ValidationError(
      missing.map((f) => ({
        target: `${object.name}.${f}`,
        code: 'DV001',
        message: `'${f}' is required to name the record (${pattern})`,
      })),
    );
  }
  const hasCounter = [...pattern.matchAll(TOKEN)].some((m) => COUNTER.test(m[1] ?? ''));
  return fill(hasCounter ? String(await next(key)) : undefined);
}

/** Counter in sd_meta.series per tenant and key. */
export function seriesCounter(tx: Db, tenantId: string): NextValue {
  return async (key) => {
    const [row] = await tx.query<{ value: number }>(sql`
      INSERT INTO sd_meta.series (tenant_id, key, value) VALUES (${tenantId}, ${key}, 1)
      ON CONFLICT (tenant_id, key) DO UPDATE SET value = sd_meta.series.value + 1
      RETURNING value`);
    return row!.value;
  };
}

/** The counter a name was made with: `PO-2026-0007` of `PO-{YYYY}-{####}`; undefined when none fits. */
export function countOf(
  object: Pick<ObjectDef, 'name' | 'naming'>,
  recordName: string,
): { key: string; value: number } | undefined {
  const parts = (object.naming ?? '').split(/(\{[^{}]*\})/);
  const at = parts.findIndex((p) => COUNTER.test(p.slice(1, -1)) && p.startsWith('{'));
  if (at < 0) return undefined;
  const DATE: Record<string, string> = { YYYY: '\\d{4}', YY: '\\d\\d', MM: '\\d\\d', DD: '\\d\\d' };
  const text = (list: string[]) =>
    list
      .map((p) =>
        p.startsWith('{')
          ? (DATE[p.slice(1, -1)] ?? (COUNTER.test(p.slice(1, -1)) ? '\\d+' : '[^]+?'))
          : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      )
      .join('');
  const m = new RegExp(`^(${text(parts.slice(0, at))})(\\d+)(${text(parts.slice(at + 1))})$`).exec(
    recordName,
  );
  if (!m) return undefined;
  return { key: `${object.name}:${m[1]}${parts[at]}${m[3]}`, value: Number(m[2]) };
}

/** Name of a corrected record (D-250): PO-7 -> PO-7-1 -> PO-7-2, the first that is not `taken`. */
export async function correctedName(
  old: Record<string, unknown>,
  taken: (name: string) => Promise<boolean>,
): Promise<string> {
  const name = String(old['record_name']);
  const m = typeof old['amends'] === 'string' ? /^(.+)-(\d+)$/.exec(name) : null;
  const base = m?.[1] ?? name;
  for (let n = Number(m?.[2] ?? 0) + 1; ; n++)
    if (!(await taken(`${base}-${n}`))) return `${base}-${n}`;
}

/** record_name of a new record: from `naming`, else the id (title_field is display only). */
export function recordName(
  tx: Db,
  tenantId: string,
  object: ObjectDef,
  values: Record<string, unknown>,
  id: string,
  now: Date,
): Promise<string> {
  if (object.naming === undefined) return Promise.resolve(id);
  return renderName(object, object.naming, values, now, seriesCounter(tx, tenantId));
}
