// SPDX-License-Identifier: AGPL-3.0-or-later
/** How long the records of an object are kept (faz-26/04, D-270): `keep` in the object file. */
import { z } from 'zod';

export const KEEP_UNITS = ['days', 'months', 'years'] as const;
export const KEEP_FOR = /^([1-9]\d{0,4}) (day|month|year)s?$/;

export const keepSchema = z.strictObject({
  /** A date or datetime field, or created_at; its days are those of the app's clock. */
  after: z.string(),
  /** `90 days`, `18 months`, `10 years`. */
  for: z.string().regex(KEEP_FOR),
  then: z.enum(['erase', 'delete']),
  /** Which records, as in a row rule: `status=closed`. */
  where: z.string().optional(),
});

export interface Keep {
  after: string;
  for: string;
  then: 'erase' | 'delete';
  where?: string;
}

/**
 * The newest date whose record has had its time on `today` (both YYYY-MM-DD). A month without
 * the day counts to its end, so nothing goes a day too early.
 */
export function keepCutoff(k: Pick<Keep, 'for'>, today: string): string {
  const [, n = '', unit = ''] = KEEP_FOR.exec(k.for) ?? [];
  const d = new Date(`${today}T00:00:00Z`);
  if (unit === 'day') d.setUTCDate(d.getUTCDate() - Number(n));
  else {
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - Number(n) * (unit === 'year' ? 12 : 1));
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
  }
  // Before year 0 there is nothing to keep.
  return d.getUTCFullYear() < 1 ? '0001-01-01' : d.toISOString().slice(0, 10);
}
