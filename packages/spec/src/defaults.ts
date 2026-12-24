// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Field } from './model.js';
import { localDate } from './zone.js';

/** Default value of a field at `now` (`today` on the calendar of `zone`, else UTC), or undefined. */
export function defaultValue(f: Field, now: Date, zone?: string): unknown {
  if (f.default === undefined) return undefined;
  if (f.type === 'date' && f.default === 'today') return localDate(now, zone);
  if (f.type === 'datetime' && f.default === 'now') return now.toISOString();
  return f.default;
}
