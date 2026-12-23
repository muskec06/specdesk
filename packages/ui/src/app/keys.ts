// SPDX-License-Identifier: AGPL-3.0-or-later

/** Whether a key press belongs to a text field or dialog rather than the page. */
export function typing(e: globalThis.KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  if (!el || e.ctrlKey || e.metaKey || e.altKey) return true;
  if (el.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return true;
  return document.querySelector('[role="dialog"]') !== null;
}
