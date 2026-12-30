// SPDX-License-Identifier: AGPL-3.0-or-later
import { access, type I18nText, type ObjectDef, type SpecModel } from '@specdesk/spec';
import type { Db } from '../db/types.js';
import type { Notification } from '../notify/inbox.js';
import { HISTORY_NOTICE } from './history-check.js';
import { plainTitle, titleRefs, titleWords, type TitleWords } from '../notify/title.js';
import { withinLimits } from './permissions.js';
import { memberView, recordTitle, userName } from './record-access.js';
import { createRecordService, type Ctx, type RecordService } from './records.js';
import { isUuid } from './uuid.js';

/** The title of a notice rule about a record as `userId` may read it (D-370). */
export async function ruleTitle(
  tx: Db,
  model: SpecModel,
  ctx: Ctx,
  def: ObjectDef,
  doc: Record<string, unknown>,
  text: I18nText,
  userId = '',
): Promise<{ title: string; words: TitleWords }> {
  const linked: Record<string, string> = {};
  for (const name of titleRefs(text)) {
    const f = def.fields.find((x) => x.name === name);
    const id = doc[name];
    if (f?.type !== 'link' || typeof id !== 'string') continue;
    const target = model.objects.find((o) => o.name === f.to);
    if (f.to === 'user') linked[name] = (await userName(tx, id)) ?? '';
    else if (target) {
      const seen = await memberView(tx, model, ctx, target, id, { id: userId });
      if (seen) linked[name] = recordTitle(target, seen.doc, id);
    }
  }
  const words = titleWords(text, doc, def, linked);
  return { title: plainTitle(words, def, model.app.languages?.[0]), words };
}

/** The linked records these notices name that the caller may still open: `<object> <id>`. */
async function openLinks(
  records: RecordService,
  model: SpecModel,
  ctx: Ctx,
  rows: readonly Notification[],
): Promise<Set<string>> {
  const ids = new Map<string, Set<string>>();
  for (const n of rows)
    for (const name of Object.keys(n.words?.linked ?? {})) {
      const to = linkOf(model, n, name);
      const id = n.words!.values[name];
      if (to && to !== 'user' && isUuid(id)) ids.set(to, (ids.get(to) ?? new Set()).add(id));
    }
  const open = new Set<string>();
  for (const [name, wanted] of ids) {
    const def = model.objects.find((o) => o.name === name);
    if (!def || !withinLimits(ctx, name, 'read') || access(def, ctx.roles, 'read') === 'none')
      continue;
    const found = await records.list(ctx, name, {
      where: [{ field: 'id', op: 'in', value: [...wanted] }],
      limit: wanted.size,
    });
    for (const d of found.rows) open.add(`${name} ${d.id}`);
  }
  return open;
}

const linkOf = (model: SpecModel, n: Notification, field: string): string | undefined =>
  model.objects.find((o) => o.name === n.object)?.fields.find((f) => f.name === field)?.to;

/**
 * Without the values of fields the caller may not read by now, and without the titles of linked
 * records they can no longer open, or that are gone.
 */
function readableWords(
  n: Notification,
  model: SpecModel,
  ctx: Ctx,
  links: ReadonlySet<string>,
): Notification {
  const def = model.objects.find((o) => o.name === n.object);
  if (!n.words || !def) return n;
  const closed = def.fields.filter(
    (f) =>
      f.read &&
      ctx.roles &&
      Object.hasOwn(n.words!.values, f.name) &&
      !f.read.some((r) => ctx.roles!.includes(r)),
  );
  const linked = Object.entries(n.words.linked ?? {});
  const seen = linked.filter(([name]) => {
    if (closed.some((f) => f.name === name)) return false;
    const to = linkOf(model, n, name);
    return to === 'user' || links.has(`${to} ${String(n.words!.values[name])}`);
  });
  if (!closed.length && seen.length === linked.length) return n;
  const values = { ...n.words.values };
  for (const f of closed) values[f.name] = null;
  const words: TitleWords = { text: n.words.text, values };
  if (seen.length) words.linked = Object.fromEntries(seen);
  return { ...n, words, title: plainTitle(words, def, model.app.languages?.[0]) };
}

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
  const links = await openLinks(records, model, ctx, [...open]);
  return rows.map((n) =>
    n.app !== model.app.name
      ? n
      : open.has(n)
        ? readableWords(n, model, ctx, links)
        : { ...n, title: '', words: null },
  );
}
