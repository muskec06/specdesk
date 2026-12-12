// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Field } from './model.js';

/** Default value of a field at `now` (UTC dates), or undefined. */
export function defaultValue(f: Field, now: Date): unknown {
  if (f.default === undefined) return undefined;
  if (f.type === 'date' && f.default === 'today') return now.toISOString().slice(0, 10);
  if (f.type === 'datetime' && f.default === 'now') return now.toISOString();
  return f.default;
}
