// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Attachment rules shared by the checker, the server and the UI (browser-safe):
 * `accept` entries and `max_size` values of attachment fields, and the stored file value.
 */

/** Largest upload when a field sets no `max_size` (25 MB). */
export const DEFAULT_MAX_FILE_SIZE = 25 * 1024 * 1024;

const SIZE_RE = /^(\d+(?:\.\d+)?)\s*(B|KB|MB|GB)?$/i;
const UNITS: Record<string, number> = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 };

/** Bytes of a `max_size` value (`5MB`, `200 KB`, `1048576`); undefined when malformed. */
export function parseSize(v: string | number): number | undefined {
  if (typeof v === 'number') return Number.isInteger(v) && v > 0 ? v : undefined;
  const m = SIZE_RE.exec(v.trim());
  if (!m) return undefined;
  const bytes = Math.round(Number(m[1]) * UNITS[(m[2] ?? 'B').toUpperCase()]!);
  return bytes > 0 ? bytes : undefined;
}

/** Short human size: `512 B`, `1.5 KB`, `5 MB`. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  for (const u of ['KB', 'MB', 'GB'] as const) {
    const n = bytes / UNITS[u]!;
    if (n < 1024 || u === 'GB') return `${Number(n.toFixed(1))} ${u}`;
  }
  return `${bytes} B`;
}

/** An `accept` entry is a MIME type (`image/png`), a MIME family (`image/*`) or `.ext`. */
export function validAccept(entry: string): boolean {
  return /^\.[a-z0-9]+$/i.test(entry) || /^[a-z]+\/(\*|[a-z0-9.+-]+)$/i.test(entry);
}

/** Whether a file (name + MIME type) passes the field's `accept` list (empty = anything). */
export function acceptsFile(accept: readonly string[], name: string, type: string): boolean {
  if (accept.length === 0) return true;
  const ext = /\.[^.]+$/.exec(name)?.[0].toLowerCase();
  const mime = type.toLowerCase();
  return accept.some((a) => {
    const e = a.toLowerCase();
    if (e.startsWith('.')) return e === ext;
    if (e.endsWith('/*')) return mime.startsWith(e.slice(0, -1));
    return e === mime;
  });
}

/** The value an attachment field stores per file; the blob key is derived on the server. */
export interface FileRef {
  id: string;
  name: string;
  size: number;
  type: string;
}

/** Whether `v` has the shape of a stored file value. */
export function isFileRef(v: unknown): v is FileRef {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r['id'] === 'string' &&
    typeof r['name'] === 'string' &&
    typeof r['size'] === 'number' &&
    typeof r['type'] === 'string' &&
    Object.keys(r).length === 4
  );
}
