// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Search across the app (faz-16/02): `q=` on every object the caller may read, a few hits
 * per object, objects with the best title match first.
 */
import { modelFor, searchFields, type SpecModel } from '@specdesk/spec';
import { checkLimits, demand } from './permissions.js';
import { parseQuery, type QueryIssue } from './query.js';
import { recordTitle } from './record-access.js';
import type { Ctx, RecordService } from './records.js';

export interface SearchHit {
  id: string;
  title: string;
  record_name: string;
  /** The first non-title search field holding a word, when the title holds none. */
  match?: { field: string; text: string };
}

export interface SearchGroup {
  object: string;
  /** All matching records the caller may read; `hits` holds the first few. */
  total: number;
  hits: SearchHit[];
}

export const SEARCH_LIMIT = { default: 5, max: 20 } as const;
const MATCH_TEXT = 80;
/** A search field's value as text; the options of a multiselect as `a, b`. */
const textOf = (v: unknown): string => (Array.isArray(v) ? v.join(', ') : String(v ?? ''));

/**
 * Searches every readable object that has search fields; objects without a hit are left
 * out. Groups are ordered by their best hit (title starts with the words, contains them,
 * other), then by spec order.
 */
export async function searchApp(
  records: RecordService,
  model: SpecModel,
  ctx: Ctx,
  q: string,
  limit: number = SEARCH_LIMIT.default,
): Promise<SearchGroup[] | QueryIssue[]> {
  const words = q.trim();
  if (!words) return [];
  const n = Math.min(Math.max(1, Math.trunc(limit)), SEARCH_LIMIT.max);
  const readable = modelFor(model, ctx.roles).objects.filter((def) => {
    if (!searchFields(def).length) return false;
    try {
      checkLimits(ctx, def.name, 'read');
      demand(def, ctx.roles, 'read');
      return true;
    } catch {
      return false;
    }
  });
  const issues: QueryIssue[] = [];
  const found = await Promise.all(
    readable.map(async (def, order) => {
      const query = parseQuery(def, { q: words, limit: String(n) }, ctx);
      if (Array.isArray(query)) {
        issues.push(...query);
        return undefined;
      }
      const { rows, total } = await records.list(ctx, def.name, query);
      if (!total) return undefined;
      const fields = searchFields(def);
      const low = words.toLowerCase();
      const parts = low.split(/\s+/);
      const hits = rows.map((d): SearchHit => {
        // Without a title field, the first search field names the record (not its id).
        const first = fields[0] === 'record_name' ? undefined : d[fields[0]!];
        const title =
          def.title_field || first === undefined || first === null || first === ''
            ? recordTitle(def, d, d.id)
            : String(first);
        const hit: SearchHit = { id: d.id, title, record_name: d.record_name };
        const t = title.toLowerCase();
        if (!parts.some((w) => t.includes(w))) {
          const f = fields.find((x) => parts.some((w) => textOf(d[x]).toLowerCase().includes(w)));
          if (f) hit.match = { field: f, text: textOf(d[f]).slice(0, MATCH_TEXT) };
        }
        return hit;
      });
      // The same rank as the list's order: the first search field of the top row.
      const top = String(rows[0]![fields[0]!] ?? '').toLowerCase();
      const rank = top.startsWith(low) ? 0 : top.includes(low) ? 1 : 2;
      return { group: { object: def.name, total, hits }, rank, order };
    }),
  );
  if (issues.length) return issues.slice(0, 1);
  return found
    .filter((x) => x !== undefined)
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .map((x) => x.group);
}
