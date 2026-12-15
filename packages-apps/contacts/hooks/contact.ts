// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hooks of the contacts package (D-125). Plain TypeScript with erasable syntax only:
 * the server imports this file as is.
 */

/** before_save: emails are stored trimmed and in lower case, so they compare equal. */
export function normalize_email(_ctx: unknown, doc: Record<string, unknown>): void {
  if (typeof doc['email'] === 'string') doc['email'] = doc['email'].trim().toLowerCase();
}
