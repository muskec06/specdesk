// SPDX-License-Identifier: AGPL-3.0-or-later
/** Joins class names, skipping falsy parts. */
export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}
