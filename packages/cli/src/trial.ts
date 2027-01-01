// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Something tried on a database and taken back (faz-39/04): who would hear what, in their language,
 * and which records would change. `--at` says what time it is meanwhile.
 */
import {
  COPY_OF,
  createNotifier,
  createRecordService,
  emailRuleKey,
  nameOf,
  PLATFORM_SCHEMA_VERSION,
  platformSchemaVersion,
  sendReminders,
  sql,
  uuidv7,
  writeDueEmails,
  type Db,
  type Notifier,
  type TitleWords,
  type Changes,
} from '@specdesk/core';
import { dayStart, fromWallClock, zonedIso, type Field, type SpecModel } from '@specdesk/spec';
import { emailText, oneLine } from './email-text.js';
import { emailWriter } from './emails.js';
import { noticeWords } from './notice-words.js';

/** `2026-10-05T07:00` on the clock of the app, or with an offset; a day alone is its noon. */
export function parseAt(text: string, zone?: string): Date | undefined {
  const m = /^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d(?::\d\d)?)(Z|[+-]\d\d:\d\d)?)?$/.exec(text);
  if (!m) return undefined;
  const [, day, time = '12:00', offset] = m;
  const wall = new Date(`${day}T${time}${offset ?? 'Z'}`);
  // 2026-02-30 is not a day, though the clock takes it.
  if (Number.isNaN(wall.getTime()) || dayStart(day!).toISOString().slice(0, 10) !== day)
    return undefined;
  return offset ? wall : fromWallClock(wall, zone);
}

/** A time as `--at` takes it. */
export const saidAt = (at: Date, zone?: string): string =>
  `${zonedIso(at, zone).slice(0, 16)} (${zone ?? 'UTC'})`;

/** A trial writes nothing for good, so it does not bring the platform's own tables up to date. */
export async function platformFits(db: Db): Promise<string | undefined> {
  const found = await platformSchemaVersion(db);
  return found === PLATFORM_SCHEMA_VERSION
    ? undefined
    : `platform schema is ${found}, not ${PLATFORM_SCHEMA_VERSION}: db apply first`;
}

class Undo extends Error {}

/** `parts[2] Bread: grams 80 -> 90`: by the names of the files, as the other lines. */
function rowLines(
  field: string,
  rows: NonNullable<Changes[string][2]>,
  table: Field | undefined,
  short: Short,
): string[] {
  const typeOf = (k: string) => table?.fields?.find((f) => f.name === k);
  const values = (r: Record<string, unknown>) =>
    Object.entries(r)
      .map(([k, v]) => `${k} ${short(v, typeOf(k))}`)
      .join(', ');
  if (!rows.length) return [`${field}: rows in another order`];
  return rows.map((l) => {
    if ('more' in l) return `${field}: ${l.more} more`;
    const at = `${field}[${l.n}]`;
    if (!l.was) return `${at} added: ${values(l.is ?? {})}`;
    if (!l.is) return `${at} removed: ${values(l.was)}`;
    const { was, is } = l;
    // What did not change says which row it is.
    const same = (k: string) => JSON.stringify(was[k]) === JSON.stringify(is[k]);
    const keys = Object.keys(is);
    const who = keys.filter(same).map((k) => ` ${short(is[k], typeOf(k))}`);
    return `${at}${who.join('')}: ${keys
      .filter((k) => !same(k))
      .map((k) => `${k} ${short(was[k], typeOf(k))} -> ${short(is[k], typeOf(k))}`)
      .join(', ')}`;
  });
}
type Short = (v: unknown, f: Field | undefined) => string;
/** Values of changes as people know them; `names`: the records and users links lead to, by id. */
const shortWith =
  (names: ReadonlyMap<string, string>): Short =>
  (v, f) => {
    if (v === null || v === undefined || v === '') return '-';
    const type = f?.type;
    if (type === 'link' && typeof v === 'string') return names.get(v) ?? v;
    let s = oneLine(typeof v === 'string' ? v : JSON.stringify(v));
    // An amount is kept with four decimals: `9.0000` reads as `9.00`, a quantity `41.000` as `41`.
    if (type === 'money') s = s.replace(/^(-?\d+\.\d\d)00$/, '$1');
    if (type === 'decimal') s = s.replace(/^(-?\d+)(?:\.0+|(\.\d*?[1-9])0+)$/, '$1$2');
    return s.length > 80 ? `${s.slice(0, 77)}...` : s;
  };

/** What the links in these changes lead to: a number or title for a record, the email of a user. */
async function linkNames(
  tx: Db,
  model: SpecModel,
  changed: readonly { tenant_id: string; object: string; changes: Changes }[],
): Promise<Map<string, string>> {
  const ids = new Map<string, Set<string>>();
  const add = (tenant: string, f: Field | undefined, v: unknown) => {
    if (f?.type !== 'link' || typeof v !== 'string') return;
    const key = `${tenant} ${f.to!}`;
    ids.set(key, (ids.get(key) ?? new Set()).add(v));
  };
  for (const c of changed)
    for (const [name, [was, is, rows]] of Object.entries(c.changes)) {
      const f = model.objects.find((o) => o.name === c.object)?.fields.find((x) => x.name === name);
      add(c.tenant_id, f, was);
      add(c.tenant_id, f, is);
      for (const l of rows ?? [])
        if (!('more' in l))
          for (const row of [l.was, l.is])
            for (const [k, v] of Object.entries(row ?? {}))
              add(
                c.tenant_id,
                f?.fields?.find((x) => x.name === k),
                v,
              );
    }
  const out = new Map<string, string>();
  const records = createRecordService(tx, model);
  for (const [key, some] of ids) {
    const [tenantId, to] = key.split(' ') as [string, string];
    const def = model.objects.find((o) => o.name === to);
    const all = [...some];
    if (!def) {
      const users = await tx.query<{ id: string; email: string }>(
        sql`SELECT id, email FROM sd_core.users WHERE id = ANY(${all}::uuid[])`,
      );
      for (const u of users) out.set(u.id, oneLine(u.email));
      continue;
    }
    for (let i = 0; i < all.length; i += 500) {
      const where = [{ field: 'id', op: 'in' as const, value: all.slice(i, i + 500) }];
      const { rows } = await records.list({ tenantId }, to, { where, limit: 500 });
      for (const d of rows) out.set(d.id, oneLine(nameOf(def, d)));
    }
  }
  return out;
}

/** Runs `work` in a transaction that is taken back, and tells what it did. */
export async function trial<T>(
  db: Db,
  model: SpecModel,
  dir: string,
  work: (tx: Db, notifier: Notifier) => Promise<T>,
  publicUrl?: string,
): Promise<{ value: T; lines: string[] }> {
  let out: { value: T; lines: string[] } | undefined;
  for (let tries = 1; ; tries++)
    try {
      await once();
      return out!;
    } catch (e) {
      // Somebody wrote the same record or number meanwhile: once more, on what is there now.
      const code = (e as { code?: string }).code;
      if (code === '40001' && tries < TRIES) continue;
      if (code === '40001' || code === '55P03')
        throw new Error('somebody is changing the same records: try again in a moment', {
          cause: e,
        });
      throw e;
    }

  async function once(): Promise<void> {
    try {
      await db.transaction(async (tx) => {
        // What others write meanwhile is not seen, so all that is new is of `work`.
        await tx.query(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`);
        // People at work go first: it does not wait long for a record they are changing.
        await tx.query(sql`SET LOCAL lock_timeout = '5s'`);
        const tenants = await tx.query<{ id: string; name: string }>(
          sql`SELECT id, name FROM sd_core.tenants ORDER BY created_at, id`,
        );
        const mark = uuidv7();
        const on = await turnOn(tx, model, tenants);
        const value = await work(tx, createNotifier());
        const lines = await happened(tx, model, dir, mark, tenants, on, publicUrl);
        out = { value, lines };
        throw new Undo();
      });
    } catch (e) {
      if (!(e instanceof Undo)) throw e;
    }
  }
}
const TRIES = 3;

/** How many emails of one rule would be written at a look, were it on; nothing is kept. */
export async function emailsAt(
  db: Db,
  model: SpecModel,
  at: Date,
  of: { tenantId: string; object: string; rule: string },
): Promise<number> {
  // Only this rule: the other looks of the day are not its answer, and take time.
  const alone: SpecModel = {
    ...model,
    objects: model.objects.map((o) => {
      const def = { ...o };
      delete def.reminders;
      if (o.name === of.object) def.emails = o.emails?.filter((e) => e.name === of.rule) ?? [];
      else delete def.emails;
      return def;
    }),
  };
  const { value } = await trial(db, alone, '', async (tx) => {
    const mark = uuidv7();
    await sendReminders(tx, alone, at);
    const [n] = await tx.query<{ n: number }>(sql`SELECT count(*)::int AS n FROM sd_core.sendings
        WHERE tenant_id = ${of.tenantId} AND app = ${model.app.name} AND object = ${of.object}
          AND rule = ${of.rule} AND status = 'due' AND id > ${mark}`);
    await tx.query(
      sql`DELETE FROM sd_core.sendings WHERE app = ${model.app.name} AND id > ${mark}`,
    );
    return n!.n;
  });
  return value;
}

type Tenant = { id: string; name: string };

/** An email that is off can be tried too; returns the ones that are on without it. */
async function turnOn(tx: Db, model: SpecModel, tenants: readonly Tenant[]): Promise<Set<string>> {
  const on = new Set<string>();
  for (const def of model.objects)
    for (const e of def.emails ?? []) {
      const key = emailRuleKey(model, def.name, e);
      for (const t of tenants) {
        const [was] = await tx.query<{ rule: string }>(sql`SELECT rule FROM sd_core.email_rules
          WHERE tenant_id = ${t.id} AND app = ${model.app.name} AND object = ${def.name}
            AND name = ${e.name}`);
        if (was?.rule === key) on.add(`${t.id}/${def.name}/${e.name}`);
        else
          await tx.query(sql`INSERT INTO sd_core.email_rules (tenant_id, app, object, name, rule)
            VALUES (${t.id}, ${model.app.name}, ${def.name}, ${e.name}, ${key})
            ON CONFLICT (tenant_id, app, object, name) DO UPDATE SET rule = excluded.rule`);
      }
    }
  return on;
}

async function happened(
  tx: Db,
  model: SpecModel,
  dir: string,
  mark: string,
  tenants: readonly Tenant[],
  on: ReadonlySet<string>,
  publicUrl: string | undefined,
): Promise<string[]> {
  const lines: string[] = [];
  const of = (id: string) =>
    tenants.length > 1 ? `${oneLine(tenants.find((t) => t.id === id)?.name ?? id)}: ` : '';

  const changed = await tx.query<{
    tenant_id: string;
    object: string;
    record_id: string;
    action: string;
    transition: string | null;
    changes: Changes;
  }>(sql`SELECT tenant_id, object, record_id, action, transition, changes FROM sd_core.audit
    WHERE id > ${mark} AND app = ${model.app.name} ORDER BY id`);
  const records = createRecordService(tx, model);
  const short = shortWith(await linkNames(tx, model, changed));
  for (const c of changed) {
    if (!model.objects.some((o) => o.name === c.object)) continue;
    const doc = await records.get({ tenantId: c.tenant_id }, c.object, c.record_id);
    // Without a number of its own a record is known by its title, not by its id.
    const def = model.objects.find((o) => o.name === c.object)!;
    const name = oneLine(doc ? nameOf(def, doc) : c.record_id);
    lines.push(`${of(c.tenant_id)}${c.object} ${name} ${c.transition ?? c.action}`);
    const { fields } = def;
    for (const [field, [was, is, rows]] of Object.entries(c.changes)) {
      if (field === COPY_OF) continue;
      const f = fields.find((x) => x.name === field);
      if (rows) lines.push(...rowLines(field, rows, f, short).map((l) => `  ${l}`));
      else lines.push(`  ${field}: ${was === null ? '' : `${short(was, f)} -> `}${short(is, f)}`);
    }
  }

  const words = noticeWords(model);
  const notices = await tx.query<{
    tenant_id: string;
    email: string;
    lang: string | null;
    title: string;
    object: string;
    words: TitleWords | null;
  }>(sql`SELECT n.tenant_id, u.email, u.lang, n.title, n.object, n.words
    FROM sd_core.notifications n JOIN sd_core.users u ON u.id = n.user_id
    WHERE n.id > ${mark} AND n.app = ${model.app.name} ORDER BY n.id`);
  for (const n of notices) {
    const said = words.say(
      { title: n.title, object: n.object, ...(n.words ? { words: n.words } : {}) },
      n.lang ?? words.lang ?? 'en',
    );
    lines.push(`${of(n.tenant_id)}notice to ${n.email}: ${oneLine(said)}`);
  }

  const due = await tx.query<{ id: string; tenant_id: string; object: string; rule: string }>(
    sql`SELECT id, tenant_id, object, rule FROM sd_core.sendings
      WHERE status = 'due' AND id > ${mark} AND app = ${model.app.name} ORDER BY id`,
  );
  if (due.length)
    await writeDueEmails(tx, model, emailWriter(model, dir, publicUrl), {
      perHour: 1_000_000,
      after: mark,
    });
  let emails = 0;
  for (const d of due) {
    const [mail] = await tx.query<Parameters<typeof emailText>[0]>(sql`SELECT o.id, o.tenant_id,
        o.channel, o.recipient, o.subject, o.body, o.html, o.file_name, o.link, o.lang, o.status,
        o.attempts, o.next_attempt_at, o.last_error, o.response, o.created_at, o.sent_at
      FROM sd_core.sendings s JOIN sd_core.outbox o ON o.id = s.outbox_id WHERE s.id = ${d.id}`);
    const [left] = await tx.query(sql`SELECT 1 FROM sd_core.sendings WHERE id = ${d.id}`);
    const off = on.has(`${d.tenant_id}/${d.object}/${d.rule}`)
      ? ''
      : ' (off now: an admin turns it on)';
    const name = `${of(d.tenant_id)}email ${d.object}.${d.rule}${off}`;
    if (!mail) {
      lines.push(`${name}: ${left ? 'cannot be written' : 'the record has no address'}`);
      continue;
    }
    emails++;
    const text = emailText(mail, publicUrl)
      .split('\n')
      .filter((l) => !l.startsWith('Status: '));
    lines.push(name, ...text.map((l) => (l ? `  ${l}` : '')));
  }
  lines.push(
    `tried, nothing kept or sent: ${notices.length} notice(s), ${emails} email(s)` +
      (changed.length ? `, ${changed.length} change(s)` : ''),
  );
  return lines;
}
