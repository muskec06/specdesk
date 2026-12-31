// SPDX-License-Identifier: AGPL-3.0-or-later
/** Lists people saved keep finding what they found when an option gets another name (D-392). */
import type { SpecModel } from '@specdesk/spec';
import { ident, sql } from '../db/sql.js';
import type { Db } from '../db/types.js';

/** Where the platform keeps a query of a list or a report, beside the object it is of. */
export const SAVED_QUERIES = ['saved_filters', 'report_mails', 'calendar_feeds'] as const;

/** Whether `path`, from `object` on and over links, ends at the field `at`. */
function endsAt(model: SpecModel, object: string, path: string, at: string): boolean {
  let on = object;
  const parts = path.split('.');
  for (const link of parts.slice(0, -1)) {
    const f = model.objects.find((o) => o.name === on)?.fields.find((x) => x.name === link);
    if (f?.type !== 'link' || !f.to) return false;
    on = f.to;
  }
  return `${on}.${parts.at(-1)!}` === at;
}

export async function moveSaved(
  tx: Db,
  model: SpecModel,
  object: string,
  field: string,
  moves: readonly { from: string; value: unknown }[],
): Promise<void> {
  const to = new Map(
    moves
      .filter((m) => m.from)
      .map((m) => [m.from, (Array.isArray(m.value) ? m.value : [m.value]).map(String)]),
  );
  if (!to.size) return;
  for (const t of SAVED_QUERIES)
    for (const r of await tx.query<{ id: string; object: string; query: string }>(sql`
      SELECT id, object, query FROM ${ident('sd_core', t)}
      WHERE app = ${model.app.name} AND query <> ''`)) {
      const was = [...new URLSearchParams(r.query)];
      const next = was.map(([key, value]): [string, string] => {
        const m = /^([a-z][a-z0-9_.]*)(?:\[([a-z]*)\])?$/.exec(key);
        if (!m || !endsAt(model, r.object, m[1]!, `${object}.${field}`)) return [key, value];
        // Only a list has room for two that one became; elsewhere the first stands for it.
        const names = value.split(',').flatMap((v) => to.get(v) ?? [v]);
        return [
          key,
          value.includes(',') || m[2] === 'in' || m[2] === 'has'
            ? [...new Set(names)].join(',')
            : names[0]!,
        ];
      });
      if (next.some(([, v], i) => v !== was[i]![1]))
        await tx.query(sql`UPDATE ${ident('sd_core', t)}
          SET query = ${new URLSearchParams(next).toString()} WHERE id = ${r.id}`);
    }
}
