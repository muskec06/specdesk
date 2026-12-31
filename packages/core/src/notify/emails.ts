// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Emails to people outside that go by themselves (faz-28/01, D-277). The writing transaction
 * notes that one is due (`sd_core.sendings` with a rule); a loop writes it from the record and
 * puts it into the outbox. Nothing is noted before an admin has turned the rule on; a rule that
 * changes stops until it is turned on again; so many an hour leave, the others wait.
 */
import { createHash } from 'node:crypto';
import {
  emailRefs,
  type EmailRule,
  type Field,
  type ObjectDef,
  type SpecModel,
} from '@specdesk/spec';
import { ident, sql, unsafeRaw } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { writeAudit } from '../data/audit.js';
import { rowCondition } from '../data/conditions.js';
import { uuidv7 } from '../data/uuid.js';
import { createOrganisations } from '../platform/organisation.js';
import { ADMIN_ROLE, PlatformError } from '../platform/service.js';
import type { PhysicalSchema } from '../schema/physical.js';
import { inAppChannel, membersWithRole } from './notify.js';
import { isAddress, messageHtml } from './sendings.js';

/** Emails of an organisation within an hour, unless the operator says another number. */
export const EMAILS_PER_HOUR = 100;
export const EMAILS_AUDIT = '_emails';
const ADMIN_PAGE = '/admin/emails';
/** One that could not be written for so long (no mail server) is not sent any more. */
const TOO_OLD = '3 days';
/**
 * Emails a visitor of a public form makes go: half of the hour at most, so that they never use up
 * what the others need, and a few a day to one address, which the visitor chooses.
 */
const VISITORS_SHARE = 0.5;
export const VISITOR_MAILS_PER_ADDRESS = 5;

/** An email as it leaves, written from the record. */
export interface WrittenEmail {
  to: string[];
  subject: string;
  text: string;
  lang: 'en' | 'tr';
  file?: { name: string; content: Uint8Array };
}

/** Writes the email of a rule for a record; undefined when the record is gone. */
export type WriteEmail = (
  db: Db,
  tenantId: string,
  object: string,
  id: string,
  rule: EmailRule,
) => Promise<WrittenEmail | undefined>;

/** What an admin turns on: all of the rule and the print that goes with it. */
export function emailRuleKey(
  model: SpecModel,
  object: string,
  e: EmailRule,
  as: (text: string) => string = (text) => text,
): string {
  const print =
    e.print === undefined
      ? null
      : model.views?.find((v) => v.object === object && v.type === 'print' && v.name === e.print);
  return createHash('sha256')
    .update(as(JSON.stringify([e, print])))
    .digest('hex')
    .slice(0, 32);
}

type State = 'on' | 'off' | 'changed';

async function stateOf(
  tx: Db,
  model: SpecModel,
  tenantId: string,
  object: string,
  e: EmailRule,
  lock = false,
): Promise<State> {
  const [row] = await tx.query<{ rule: string }>(sql`SELECT rule FROM sd_core.email_rules
    WHERE tenant_id = ${tenantId} AND app = ${model.app.name} AND object = ${object}
      AND name = ${e.name} ${unsafeRaw(lock ? 'FOR SHARE' : '')}`);
  if (!row) return 'off';
  return row.rule === emailRuleKey(model, object, e) ? 'on' : 'changed';
}

const NOTICES = {
  changed: {
    en: (what: string) =>
      `The email "${what}" stopped: the app changed it. Look at it and turn it on again.`,
    tr: (what: string) =>
      `"${what}" e-postası durdu: uygulamada değişti. Bakıp yeniden açmanız gerekiyor.`,
  },
  full: {
    en: (n: string) => `More than ${n} emails in an hour: the others wait. Is that right?`,
    tr: (n: string) => `Bir saatte ${n} e-postadan fazlası oldu: kalanlar bekliyor. Doğru mu?`,
  },
  late: {
    en: (n: string) => `${n} emails waited too long and were not sent.`,
    tr: (n: string) => `${n} e-posta çok beklediği için gönderilmedi.`,
  },
} as const;

/** Tells the admins, each in their language, once a day for the same thing. */
async function tellAdmins(
  tx: Db,
  app: string,
  tenantId: string,
  kind: keyof typeof NOTICES,
  what: string,
): Promise<void> {
  const link = `${ADMIN_PAGE}#${kind}${kind === 'changed' ? `-${what}` : ''}`;
  const told = async () =>
    (
      await tx.query(sql`SELECT 1 FROM sd_core.notifications
        WHERE tenant_id = ${tenantId} AND app = ${app} AND link = ${link}
          AND created_at > clock_timestamp() - interval '24 hours' LIMIT 1`)
    ).length > 0;
  if (await told()) return;
  // Two writes at once: the second one waits and sees the notice of the first.
  await tx.query(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`emails:${tenantId}:${link}`}, 0))`,
  );
  if (await told()) return;
  const ids = await membersWithRole(tx, tenantId, ADMIN_ROLE);
  const users = await tx.query<{ id: string; lang: string | null }>(
    sql`SELECT id, lang FROM sd_core.users WHERE id = ANY(${ids}::uuid[]) AND active`,
  );
  for (const u of users)
    await inAppChannel.deliver(tx, {
      tenantId,
      userIds: [u.id],
      app,
      object: EMAILS_AUDIT,
      title: NOTICES[kind][u.lang === 'tr' ? 'tr' : 'en'](what),
      link,
    });
}

/**
 * Notes the emails a write of a record calls for, inside its transaction: they go only if it
 * commits. `event` is `create` or the transition; a date rule names itself.
 */
export async function queueEmails(
  tx: Db,
  model: SpecModel,
  physical: PhysicalSchema,
  what: {
    tenantId: string;
    userId?: string | undefined;
    def: ObjectDef;
    recordId: string;
    now: Date;
  },
  event: string | { rule: EmailRule },
): Promise<number> {
  const { def, tenantId, recordId } = what;
  const rules =
    typeof event === 'string' ? (def.emails ?? []).filter((e) => e.on === event) : [event.rule];
  let n = 0;
  for (const e of rules) {
    const state = await stateOf(tx, model, tenantId, def.name, e);
    if (state === 'off') continue;
    if (e.where !== undefined) {
      const table = physical.tables.find((t) => t.name === def.name)!;
      const met = rowCondition(
        def,
        table,
        [{ where: e.where }],
        { now: what.now },
        (f) => sql`d.${ident(f)}`,
      );
      const [hit] = await tx.query(sql`SELECT 1 FROM ${ident(physical.schema, def.name)} d
        WHERE d.id = ${recordId} ${met ? sql`AND ${met}` : sql``}`);
      if (!hit) continue;
    }
    if (state === 'changed') {
      await tellAdmins(tx, model.app.name, tenantId, 'changed', `${def.name}.${e.name}`);
      continue;
    }
    await tx.query(sql`INSERT INTO sd_core.sendings (id, tenant_id, user_id, app, object,
        record_id, rule, view, recipients, subject, body, file_name, status)
      VALUES (${uuidv7()}, ${tenantId}, ${what.userId ?? null}, ${model.app.name}, ${def.name},
        ${recordId}, ${e.name}, ${e.print ?? ''}, '{}', '', '', '', 'due')`);
    n++;
  }
  return n;
}

export interface EmailRuleRow {
  object: string;
  rule: EmailRule;
  /** What an admin turns on: send it back with `on`, so nobody turns on what they did not see. */
  key: string;
  on: boolean;
  /** It was on, and the app changed since: off until it is turned on again. */
  changed: boolean;
  /** Fields it sends that some roles of the app may not read. */
  hidden: string[];
  /** In the last 30 days. */
  sent: number;
  failed: number;
  waiting: number;
}
export interface EmailRules {
  /** Whether a mail server is set up: without one nothing can be turned on. */
  mail: boolean;
  rules: EmailRuleRow[];
}

export function createEmailRules(db: Db, model: SpecModel, mail: boolean) {
  const app = model.app.name;
  const all = model.objects.flatMap((def) => (def.emails ?? []).map((e) => ({ def, e })));

  /** Fields of the rule and of its print that not everybody may read. */
  function hidden(def: ObjectDef, e: EmailRule): string[] {
    const v = model.views?.find(
      (x) => x.object === def.name && x.type === 'print' && x.name === e.print,
    );
    const names = [...e.to, ...emailRefs(e)];
    if (v?.type === 'print')
      names.push(
        ...v.header,
        ...v.sections.flatMap((s) => s.fields),
        ...v.tables.flatMap((t) => [t.field, ...t.columns.map((c) => `${t.field}.${c}`)]),
        ...v.totals,
      );
    /** Whether a field on the way, or the last one, is not for everybody. */
    const closed = (name: string, fields: readonly Field[] = def.fields): boolean => {
      const [first, ...rest] = name.split('.');
      const f = fields.find((x) => x.name === first);
      if (!f) return false;
      if (f.read) return true;
      if (!rest.length) return false;
      const inner =
        f.type === 'table' ? f.fields : model.objects.find((o) => o.name === f.to)?.fields;
      return closed(rest.join('.'), inner ?? []);
    };
    return [...new Set(names)].filter((n) => closed(n));
  }

  async function list(tenantId: string): Promise<EmailRules> {
    const counts = await db.query<{
      object: string;
      rule: string;
      sent: number;
      failed: number;
      waiting: number;
    }>(sql`SELECT object, rule,
        count(*) FILTER (WHERE status = 'sent')::int AS sent,
        count(*) FILTER (WHERE status = 'failed')::int AS failed,
        count(*) FILTER (WHERE status IN ('due', 'queued'))::int AS waiting
      FROM sd_core.sendings WHERE tenant_id = ${tenantId} AND app = ${app} AND rule IS NOT NULL
        AND created_at > clock_timestamp() - interval '30 days' GROUP BY object, rule`);
    const rules: EmailRuleRow[] = [];
    for (const { def, e } of all) {
      const state = await stateOf(db, model, tenantId, def.name, e);
      const n = counts.find((c) => c.object === def.name && c.rule === e.name);
      rules.push({
        object: def.name,
        rule: e,
        key: emailRuleKey(model, def.name, e),
        on: state === 'on',
        changed: state === 'changed',
        hidden: hidden(def, e),
        sent: n?.sent ?? 0,
        failed: n?.failed ?? 0,
        waiting: n?.waiting ?? 0,
      });
    }
    return { mail, rules };
  }

  /** Turns a rule on or off; `key` is of the one the admin saw. Off: what waits does not go. */
  async function set(
    who: { tenantId: string; userId: string },
    object: string,
    name: string,
    on: boolean,
    key?: string,
  ): Promise<void> {
    const found = all.find((x) => x.def.name === object && x.e.name === name);
    if (!found)
      throw new PlatformError('emails', 'PL050', `'${object}' has no email '${name}' in the spec`);
    if (on && !mail)
      throw new PlatformError('emails', 'PL050', 'this installation has no mail server');
    if (on && key !== emailRuleKey(model, object, found.e))
      throw new PlatformError('emails', 'PL050', `the email '${name}' is another now`);
    await db.transaction(async (tx) => {
      const was = await stateOf(tx, model, who.tenantId, object, found.e);
      const of = sql`tenant_id = ${who.tenantId} AND app = ${app} AND object = ${object}`;
      if (on)
        await tx.query(sql`INSERT INTO sd_core.email_rules
            (tenant_id, app, object, name, rule, user_id)
          VALUES (${who.tenantId}, ${app}, ${object}, ${name}, ${key!}, ${who.userId})
          ON CONFLICT (tenant_id, app, object, name) DO UPDATE
            SET rule = excluded.rule, user_id = excluded.user_id, at = clock_timestamp()`);
      else {
        await tx.query(sql`DELETE FROM sd_core.email_rules WHERE ${of} AND name = ${name}`);
        await tx.query(
          sql`DELETE FROM sd_core.sendings WHERE ${of} AND rule = ${name} AND status = 'due'`,
        );
      }
      if ((was === 'on') !== on)
        await writeAudit(tx, {
          tenantId: who.tenantId,
          userId: who.userId,
          app,
          object: EMAILS_AUDIT,
          recordId: who.userId,
          action: 'update',
          changes: { [`${object}.${name}`]: [was === 'on', on] },
        });
    });
  }

  return { list, set };
}
export type EmailRulesService = ReturnType<typeof createEmailRules>;

/**
 * Writes what is due and puts it into the outbox, oldest first, up to `perHour` an hour for an
 * organisation. Safe to run in several processes. Returns how many went into the outbox.
 */
export async function writeDueEmails(
  db: Db,
  model: SpecModel,
  write: WriteEmail,
  o: {
    perHour?: number;
    /** Only what came after this id: a trial leaves alone what waits already. */
    after?: string;
  } = {},
): Promise<number> {
  const those = o.after === undefined ? sql`` : sql` AND id > ${o.after}`;
  const app = model.app.name;
  const perHour = o.perHour ?? EMAILS_PER_HOUR;
  await db.transaction(async (tx) => {
    const late = await tx.query<{ tenant_id: string }>(sql`UPDATE sd_core.sendings
      SET status = 'failed' WHERE status = 'due' AND app = ${app}
        AND created_at < clock_timestamp() - ${TOO_OLD}::interval${those} RETURNING tenant_id`);
    for (const tenant of new Set(late.map((r) => r.tenant_id))) {
      const n = late.filter((r) => r.tenant_id === tenant).length;
      await tellAdmins(tx, app, tenant, 'late', String(n));
    }
  });
  // A new record without a person behind it came from a public form.
  const onCreate = model.objects.flatMap((o) =>
    (o.emails ?? []).filter((e) => e.on === 'create').map((e) => `${o.name}.${e.name}`),
  );
  const byVisitor = sql`(user_id IS NULL AND object || '.' || rule = ANY(${onCreate}::text[]))`;
  const tenants = await db.query<{ tenant_id: string }>(
    sql`SELECT DISTINCT tenant_id FROM sd_core.sendings WHERE status = 'due' AND app = ${app}${those}`,
  );
  let n = 0;
  for (const { tenant_id: tenantId } of tenants)
    for (;;) {
      const step = await one(tenantId);
      if (step === 'sent') n++;
      if (step === 'done') break;
    }
  return n;

  /** Of an email a visitor made go: one address, unless it had its share of today. */
  async function notTooOften(tx: Db, tenantId: string, all: string[]): Promise<string[]> {
    const first = all.slice(0, 1);
    const [n] = await tx.query<{ n: number }>(sql`SELECT count(*)::int AS n FROM sd_core.sendings
      WHERE tenant_id = ${tenantId} AND ${byVisitor} AND recipients && ${first}::text[]
        AND written_at > clock_timestamp() - interval '24 hours'`);
    return n!.n >= VISITOR_MAILS_PER_ADDRESS ? [] : first;
  }

  async function one(tenantId: string): Promise<'sent' | 'dropped' | 'done'> {
    let due: { id: string } | undefined;
    try {
      return await db.transaction(async (tx) => {
        // One process at a time for an organisation, or two would both pass the limit.
        const [mine] = await tx.query<{ ok: boolean }>(
          sql`SELECT pg_try_advisory_xact_lock(hashtextextended(${`emails:${tenantId}`}, 0)) AS ok`,
        );
        if (!mine!.ok) return 'done';
        // Everybody a message goes to counts.
        const [hour] = await tx.query<{ n: number; visitors: number }>(sql`SELECT
            coalesce(sum(greatest(cardinality(recipients), 1)), 0)::int AS n,
            coalesce(sum(greatest(cardinality(recipients), 1)) FILTER (WHERE ${byVisitor}), 0)::int
              AS visitors
          FROM sd_core.sendings WHERE tenant_id = ${tenantId} AND rule IS NOT NULL
            AND written_at > clock_timestamp() - interval '1 hour'`);
        const full = hour!.n >= perHour;
        const visitorsFull = hour!.visitors >= Math.max(1, Math.floor(perHour * VISITORS_SHARE));
        const [row] = await tx.query<{
          visitor: boolean;
          id: string;
          object: string;
          record_id: string;
          rule: string;
        }>(sql`SELECT id, object, record_id, rule, ${byVisitor} AS visitor
          FROM sd_core.sendings
          WHERE tenant_id = ${tenantId} AND app = ${app} AND status = 'due'${those}
          ORDER BY ${visitorsFull ? sql`${byVisitor},` : sql``} created_at, id LIMIT 1 FOR UPDATE`);
        if (!row) return 'done';
        due = row;
        const drop = async () => {
          await tx.query(sql`DELETE FROM sd_core.sendings WHERE id = ${row.id}`);
          return 'dropped' as const;
        };
        const def = model.objects.find((x) => x.name === row.object);
        const rule = def?.emails?.find((e) => e.name === row.rule);
        // Turned off or changed since: only what an admin has seen leaves.
        if (!rule || (await stateOf(tx, model, tenantId, row.object, rule, true)) !== 'on')
          return drop();
        if (full || (row.visitor && visitorsFull)) {
          await tellAdmins(tx, app, tenantId, 'full', String(perHour));
          return 'done';
        }
        const mail = await write(tx, tenantId, row.object, row.record_id, rule);
        const all = (mail?.to ?? []).map((x) => x.toLowerCase()).filter(isAddress);
        const to = row.visitor ? await notTooOften(tx, tenantId, all) : all;
        // A record without an address, or deleted meanwhile: nobody to write to.
        if (!mail || !all.length) return drop();
        if (!to.length) {
          await tx.query(sql`UPDATE sd_core.sendings SET status = 'failed' WHERE id = ${row.id}`);
          return 'dropped';
        }
        const org = await createOrganisations(tx).get(tenantId);
        const answers = org.email && isAddress(org.email) ? org.email : null;
        const outbox = uuidv7();
        await tx.query(sql`INSERT INTO sd_core.outbox
          (id, tenant_id, channel, recipient, reply_to, subject, body, html, lang, file, file_name)
          VALUES (${outbox}, ${tenantId}, 'email', ${to.join(', ')}, ${answers}, ${mail.subject},
            ${mail.text}, ${messageHtml(mail.text)}, ${mail.lang},
            ${mail.file ? Buffer.from(mail.file.content) : null}, ${mail.file?.name ?? null})`);
        await tx.query(sql`UPDATE sd_core.sendings SET status = 'queued', recipients = ${to},
            subject = ${mail.subject}, body = ${mail.text}, file_name = ${mail.file?.name ?? ''},
            outbox_id = ${outbox}, written_at = clock_timestamp() WHERE id = ${row.id}`);
        return 'sent';
      });
    } catch (e) {
      // One that cannot be written must not hold up the others; without a database this throws.
      if (!due) throw e;
      await db.query(
        sql`UPDATE sd_core.sendings SET status = 'failed' WHERE id = ${due.id} AND status = 'due'`,
      );
      return 'dropped';
    }
  }
}
