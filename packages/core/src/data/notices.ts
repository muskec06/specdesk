// SPDX-License-Identifier: AGPL-3.0-or-later
import { access, type SpecModel } from '@specdesk/spec';
import type { Db } from '../db/types.js';
import type { Notification } from '../notify/inbox.js';
import { HISTORY_NOTICE } from './history-check.js';
import { withinLimits } from './permissions.js';
import { createRecordService, type Ctx } from './records.js';

/**
 * Notifications as the caller may see them now (faz-21/03b): the title of a record they can no
 * longer open, or a key of theirs never could, is empty. The rows stay, so that the count of
 * unread ones fits. Notices of other apps in the database are left as they are.
 */
export async function readableNotices(
  db: Db,
  model: SpecModel,
  ctx: Ctx,
  rows: readonly Notification[],
): Promise<Notification[]> {
  const records = createRecordService(db, model);
  const own = rows.filter((n) => n.app === model.app.name);
  // Of the platform itself, to its admins: no record's.
  const open = new Set(own.filter((n) => n.object === HISTORY_NOTICE));
  for (const name of new Set(own.map((n) => n.object))) {
    const def = model.objects.find((o) => o.name === name);
    // Of a live value without a record: for who may read that value.
    const signal = def ? undefined : model.app.signals?.find((s) => s.name === name && !s.of);
    if (signal) {
      if (
        withinLimits(ctx, name, 'read') &&
        (!ctx.roles || signal.read.some((r) => ctx.roles!.includes(r)))
      )
        for (const n of own) if (n.object === name) open.add(n);
      continue;
    }
    if (!def || !withinLimits(ctx, name, 'read') || access(def, ctx.roles, 'read') === 'none')
      continue;
    const here = own.filter((n) => n.object === name);
    const ids = [...new Set(here.flatMap((n) => n.record_id ?? []))];
    const found = ids.length
      ? await records.list(ctx, name, {
          where: [{ field: 'id', op: 'in', value: ids }],
          limit: ids.length,
        })
      : { rows: [] };
    const seen = new Set<string>(found.rows.map((d) => d.id));
    for (const n of here) if (n.record_id === null || seen.has(n.record_id)) open.add(n);
  }
  return rows.map((n) => (n.app !== model.app.name || open.has(n) ? n : { ...n, title: '' }));
}
