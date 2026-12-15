// SPDX-License-Identifier: AGPL-3.0-or-later
/** before_save: emails are stored in lower case. */
export function normalize_email(_ctx: unknown, doc: Record<string, unknown>): void {
  if (typeof doc['email'] === 'string') doc['email'] = doc['email'].toLowerCase();
}
