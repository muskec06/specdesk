// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Notices about signals (D-340): a value that stays past its limit, or a source that fell silent,
 * is told once, and once when it is over. Every process follows the values it hears; whoever writes
 * the row of `sd_core.signal_alerts` first is the one who tells. The times in it are those of the
 * values, the same in every process, so one that lags cannot tell an old story again.
 */
import {
  isChoice,
  limitField,
  limitOf,
  mayReadField,
  parseLimit,
  withinLimit,
  type ObjectDef,
  type SignalAlert,
  type SignalDef,
  type SignalValue,
  type SpecModel,
} from '@specdesk/spec';
import { createRecordService, type Ctx } from '../data/records.js';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { createNotifier, type Notifier } from '../notify/notify.js';
import { SIGNAL_KEYS, type SignalHub } from './signals.js';

const EVERY_MS = 5000;
/** A limit somebody changed counts after that at the latest. */
const LIMITS_MS = 30_000;
const HOUR = 3_600_000;
/** How long a row is kept: one that is open and that nobody touched, and one that is over. */
const KEPT = { open: 90 * 24 * HOUR, over: HOUR };
/**
 * Notices of one alert in an organisation: so many an hour as they come, then what begins or ends
 * is gathered and told every five minutes. A source that went mad fills nobody's mailbox. They are
 * counted in `sd_core.signal_notices`, for all servers together (D-357).
 */
const NOTICES = { many: 12, every: 300_000 };

export interface AlertHit {
  key: string;
  /** The newest value; undefined when this process has none. */
  value?: SignalValue;
  /** The limit of this record, where the alert names a field for it and the reader may see it. */
  limit?: number;
}
export interface AlertNews {
  /** As the person who is told: names are read with their rights. */
  ctx: Ctx;
  signal: SignalDef;
  alert: SignalAlert;
  hits: AlertHit[];
  /** It is well again. */
  over: boolean;
}
/** The notice in a language; undefined: the first one of the app. It reads with `tx`. */
export type SayAlert = (
  tx: Db,
  news: AlertNews,
  lang: string | undefined,
) => string | Promise<string>;

const plain: SayAlert = (_tx, { signal, alert, hits, over }) =>
  `${signal.name} ${alert.when ?? 'silent'}${over ? ' over' : ''}: ${hits.map((h) => [h.key, h.value].join(' ').trim()).join(', ')}`;

export interface SignalAlertsOptions {
  notifier?: Notifier;
  say?: SayAlert;
  now?: () => number;
  /** What went wrong in a look; it is tried again with the next. */
  onError?: (e: unknown) => void;
}

export interface SignalAlerts {
  /** Takes note of a value; costs no query. */
  heard(tenant: string, def: SignalDef, key: string, value: SignalValue, at: number): void;
  /** Tells what is due; returns how many alerts began or ended by this process. */
  look(hub: Pick<SignalHub, 'sure'>): Promise<number>;
  start(hub: Pick<SignalHub, 'sure'>): void;
  close(): Promise<void>;
}

interface Rule {
  signal: SignalDef;
  alert: SignalAlert;
  /** In the table; other limits or times are another alert. */
  name: string;
  /** The field of the record that holds the limit (D-344). */
  field?: string;
}
interface State {
  rule: Rule;
  tenant: string;
  key: string;
  value: SignalValue;
  /** Times of values: the newest, the first bad one, the first good one after it. */
  last: number;
  since?: number;
  well?: number;
  /** Of its record; null: it has none, unset: not asked yet. */
  limit?: number | null;
}

export function createSignalAlerts(
  db: Db,
  model: SpecModel,
  o: SignalAlertsOptions = {},
): SignalAlerts {
  const now = o.now ?? Date.now;
  const notifier = o.notifier ?? createNotifier();
  const say = o.say ?? plain;
  const app = model.app.name;
  const rules = new Map<string, Rule[]>(
    (model.app.signals ?? []).map((signal) => [
      signal.name,
      (signal.alerts ?? []).map((alert) => ({
        signal,
        alert,
        name: `${alert.when?.replaceAll(' ', '') ?? 'silent'} ${alert.for}`,
        ...(limitField(alert.when) ? { field: limitField(alert.when)!.field } : {}),
      })),
    ]),
  );
  const any = [...rules.values()].some((r) => r.length);
  /** What is not older than its alert needs: past that only `open` remembers it. */
  const states = new Map<string, State>();
  /** Told and not over, by organisation; from the table, also of processes before this one. */
  const open = new Map<string, Set<string>>();
  const numbers = createRecordService(db, model);
  /** When the limits of all records of an object were read. */
  const asked = new Map<string, number>();
  let loaded = false;
  let cleared = 0;

  const idOf = (r: Rule, tenant: string, key: string) =>
    `${tenant}\n${r.signal.name}\n${r.name}\n${key}`;
  const isOpen = (id: string, tenant: string) => open.get(tenant)?.has(id) ?? false;
  const setOpen = (id: string, tenant: string, on: boolean) => {
    const of = open.get(tenant) ?? new Set();
    if (on) open.set(tenant, of.add(id));
    else of.delete(id);
  };

  /** Past the limit, or not far enough back from it while it is open. */
  function bad({ rule: { alert, signal }, value, limit }: State, opened: boolean): boolean {
    if (isChoice(signal.type)) return String(value) === alert.when;
    const l = parseLimit(limitOf(alert.when!, () => limit) ?? '');
    if (!l || typeof value !== 'number') return false;
    const back = opened ? (alert.back ?? 0) : 0;
    return (
      withinLimit(l, value) || (back > 0 && withinLimit(l, l.above ? value + back : value - back))
    );
  }
  /** Values that come further apart than this do not say what was between them. */
  const gapOf = ({ alert, signal }: Rule) =>
    alert.when === undefined ? alert.for : signal.stale_after;

  function heard(
    tenant: string,
    def: SignalDef,
    key: string,
    value: SignalValue,
    at: number,
  ): void {
    for (const rule of rules.get(def.name) ?? []) {
      const id = idOf(rule, tenant, key);
      let s = states.get(id);
      const gap = !s || at - s.last > gapOf(rule);
      if (s) Object.assign(s, { value, last: at });
      else states.set(id, (s = { rule, tenant, key, value, last: at }));
      if (gap) delete s.since;
      if (gap) delete s.well;
      judge(s, isOpen(id, tenant));
    }
  }

  function judge(s: State, opened: boolean): void {
    // What its record allows is asked with the next look.
    if (s.rule.field && s.limit === undefined) return;
    if (s.rule.alert.when !== undefined && bad(s, opened)) {
      s.since ??= s.last;
      delete s.well;
    } else {
      s.well ??= s.last;
      delete s.since;
    }
  }

  /** Reads the limits of the records: of new ones at once, of all of them now and then. */
  async function askLimits(): Promise<void> {
    const groups = new Map<string, [id: string, s: State][]>();
    for (const [id, s] of states) {
      if (!s.rule.field) continue;
      const at = `${s.tenant}\n${s.rule.signal.of!}\n${s.rule.field}`;
      groups.set(at, [...(groups.get(at) ?? []), [id, s]]);
    }
    for (const [at, all] of groups) {
      const full = now() - (asked.get(at) ?? 0) >= LIMITS_MS;
      const some = full ? all : all.filter(([, s]) => s.limit === undefined);
      if (!some.length) continue;
      const [, { tenant, rule }] = some[0]!;
      const keys = [...new Set(some.map(([, s]) => s.key))];
      const found = await numbers.numbers(tenant, rule.signal.of!, rule.field!, keys);
      if (full) asked.set(at, now());
      for (const [id, s] of some) {
        const limit = found.get(s.key) ?? null;
        if (limit === s.limit) continue;
        s.limit = limit;
        judge(s, isOpen(id, s.tenant));
      }
    }
  }

  /** A source may make up keys without end: rows go while the server runs, not at its start only. */
  async function clear(): Promise<void> {
    if (now() - cleared < HOUR) return;
    const before = (ms: number) => new Date(now() - ms).toISOString();
    const gone = await db.query<{ tenant_id: string; signal: string; alert: string; key: string }>(
      sql`DELETE FROM sd_core.signal_alerts WHERE app = ${app}
        AND (over_at < ${before(KEPT.over)} OR over_at IS NULL AND since < ${before(KEPT.open)})
        RETURNING tenant_id, signal, alert, key`,
    );
    for (const r of gone)
      setOpen([r.tenant_id, r.signal, r.alert, r.key].join('\n'), r.tenant_id, false);
    await db.query(sql`DELETE FROM sd_core.signal_silence
      WHERE app = ${app} AND muted_until < ${new Date(now()).toISOString()}`);
    await db.query(sql`DELETE FROM sd_core.signal_key_silence
      WHERE app = ${app} AND muted_until < ${new Date(now()).toISOString()}`);
    await db.query(sql`DELETE FROM sd_core.signal_notices
      WHERE app = ${app} AND last_at < ${before(HOUR)}`);
    cleared = now();
  }

  /** What somebody silenced for now: records with all their signals, or keys of one without `of`. */
  async function silenced(): Promise<(s: State) => boolean> {
    const at = new Date(now()).toISOString();
    const rows = await db.query<{ tenant_id: string; kind: string; name: string; key: string }>(
      sql`SELECT tenant_id, 'of' AS kind, object AS name, record_id::text AS key
          FROM sd_core.signal_silence WHERE app = ${app} AND muted_until > ${at}
        UNION ALL SELECT tenant_id, 'signal', signal, key
          FROM sd_core.signal_key_silence WHERE app = ${app} AND muted_until > ${at}`,
    );
    const all = new Set(rows.map((r) => [r.tenant_id, r.kind, r.name, r.key].join('\n')));
    return ({ tenant, rule: { signal }, key }) =>
      all.has(
        [tenant, ...(signal.of ? ['of', signal.of] : ['signal', signal.name]), key].join('\n'),
      );
  }

  async function load(): Promise<void> {
    const rows = await db.query<{ tenant_id: string; signal: string; alert: string; key: string }>(
      sql`SELECT tenant_id, signal, alert, key FROM sd_core.signal_alerts
        WHERE app = ${app} AND over_at IS NULL`,
    );
    for (const r of rows) {
      const rule = rules.get(r.signal)?.find((x) => x.name === r.alert);
      if (rule) opened(idOf(rule, r.tenant_id, r.key), r.tenant_id, true);
    }
    loaded = true;
  }

  /** While it is open a number has to be `back` past the limit: what counted as well may not. */
  function opened(id: string, tenant: string, on: boolean): void {
    setOpen(id, tenant, on);
    const s = states.get(id);
    if (on && s && s.rule.alert.when !== undefined && bad(s, true)) delete s.well;
  }

  interface Due {
    id: string;
    s: State;
    /** When it began, or when it was well again. */
    at: number;
  }
  /** Keys may be made up without end; the hub has a limit, and so has this. */
  const room = (tenant: string) => (open.get(tenant)?.size ?? 0) < SIGNAL_KEYS;
  function due(): { begins: Due[]; ends: Due[] } {
    const t = now();
    const begins: Due[] = [];
    const ends: Due[] = [];
    for (const [id, s] of states) {
      const { alert } = s.rule;
      const told = isOpen(id, s.tenant);
      const old = t - s.last > gapOf(s.rule);
      if (told) {
        // An old value does not say that all is well; when one comes it starts anew.
        if (old) states.delete(id);
        else if (s.well !== undefined && t - s.well >= alert.for) ends.push({ id, s, at: s.well });
      } else if (alert.when === undefined) {
        if (!old) continue;
        if (room(s.tenant)) begins.push({ id, s, at: s.last });
        else states.delete(id);
      } else if (old) states.delete(id);
      else if (s.since !== undefined && t - s.since >= alert.for && room(s.tenant))
        begins.push({ id, s, at: s.since });
    }
    return { begins, ends };
  }

  async function look(hub: Pick<SignalHub, 'sure'>): Promise<number> {
    if (!any) return 0;
    await clear();
    if (!loaded) await load();
    await askLimits();
    const first = due();
    if (!first.begins.length && !first.ends.length) return 0;
    // A process that no longer hears the others would call them silent.
    if (!(await hub.sure())) return 0;
    const quiet = await silenced();
    const { begins: all, ends } = due();
    // They stay due: what still lasts when the silence is over is told then (D-345).
    const begins = all.filter((d) => !quiet(d.s));
    let changed = 0;
    let failed: unknown;
    for (const [list, over] of [
      [begins, false],
      [ends, true],
    ] as const) {
      const groups = new Map<string, Due[]>();
      for (const d of list) {
        const at = idOf(d.s.rule, d.s.tenant, '');
        groups.set(at, [...(groups.get(at) ?? []), d]);
      }
      for (const group of groups.values())
        try {
          changed += await turn(group, over, quiet);
        } catch (e) {
          failed ??= e;
        }
    }
    if (failed !== undefined) throw failed as Error;
    return changed;
  }

  /** Alerts of one kind begin or end; the row says which of them no other process told. */
  async function turn(group: Due[], over: boolean, quiet: (s: State) => boolean): Promise<number> {
    const { rule, tenant } = group[0]!.s;
    // In one order everywhere: two processes do not wait for each other in a circle.
    group.sort((a, b) => (a.s.key < b.s.key ? -1 : 1));
    const keys = group.map((d) => d.s.key);
    const times = group.map((d) => new Date(d.at).toISOString());
    const what = sql`tenant_id = ${tenant} AND app = ${app} AND signal = ${rule.signal.name}
      AND alert = ${rule.name}`;
    const { mine, still, full } = await db.transaction(async (tx) => {
      // The row is held until the notice is written: the servers count one after the other.
      const hour = new Date(now() - HOUR).toISOString();
      const [sent] = await tx.query<{ many: number; last: number | null }>(
        sql`INSERT INTO sd_core.signal_notices AS n (tenant_id, app, signal, alert, told, last_at)
          VALUES (${tenant}, ${app}, ${rule.signal.name}, ${rule.name}, '{}',
            ${new Date(now()).toISOString()})
          ON CONFLICT (tenant_id, app, signal, alert) DO UPDATE
            SET told = ARRAY(SELECT x FROM unnest(n.told) x WHERE x > ${hour} ORDER BY x)
          RETURNING cardinality(told) AS many,
            (extract(epoch FROM told[cardinality(told)]) * 1000)::float8 AS last`,
      );
      // Too many: these stay due and are told together with what comes until then.
      const full = sent!.many >= NOTICES.many && now() - sent!.last! < NOTICES.every;
      const rows = full
        ? []
        : await tx.query<{ key: string }>(
            over
              ? sql`UPDATE sd_core.signal_alerts a SET over_at = x.at
              FROM unnest(${keys}::text[], ${times}::timestamptz[]) x (key, at)
              WHERE ${what} AND a.key = x.key AND over_at IS NULL AND since <= x.at RETURNING a.key`
              : sql`INSERT INTO sd_core.signal_alerts AS a (tenant_id, app, signal, alert, key, since)
              SELECT ${tenant}, ${app}, ${rule.signal.name}, ${rule.name}, x.key, x.at
              FROM unnest(${keys}::text[], ${times}::timestamptz[]) x (key, at)
              ON CONFLICT (tenant_id, app, signal, alert, key) DO UPDATE
                SET since = excluded.since, over_at = NULL WHERE a.over_at < excluded.since
              RETURNING a.key`,
          );
      const mine = new Set(rows.map((r) => r.key));
      const hits = group
        // One that ends in the silence ends without a word.
        .filter((d) => mine.has(d.s.key) && !quiet(d.s))
        .map(({ s }): AlertHit => ({
          key: s.key,
          value: s.value,
          ...(typeof s.limit === 'number' ? { limit: s.limit } : {}),
        }));
      if (hits.length) {
        await tell(tx, tenant, rule, hits, over);
        const at = new Date(now()).toISOString();
        await tx.query(sql`UPDATE sd_core.signal_notices
          SET told = told || ${at}::timestamptz, last_at = ${at} WHERE ${what}`);
      }
      const left = await tx.query<{ key: string }>(sql`SELECT key FROM sd_core.signal_alerts
        WHERE ${what} AND over_at IS NULL AND key = ANY(${keys}::text[])`);
      return { mine, still: new Set(left.map((r) => r.key)), full };
    });
    for (const { id, s } of group) {
      const on = still.has(s.key);
      opened(id, tenant, on);
      // Another process knows that it was over since: what we count from here is a new one.
      if (!on && !over && !full && s.since !== undefined) s.since = now();
    }
    return mine.size;
  }

  /** One notice to each person, about what they may see of it. */
  async function tell(
    tx: Db,
    tenantId: string,
    { signal, alert }: Rule,
    hits: AlertHit[],
    over: boolean,
  ): Promise<void> {
    const def: ObjectDef | undefined = model.objects.find((x) => x.name === signal.of);
    const fields = alert.to.filter((to) => def?.fields.some((f) => f.name === to));
    const roles = alert.to.filter((to) => !fields.includes(to));
    const records = createRecordService(tx, model);
    /** Person → keys that name them. */
    const named = new Map<string, Set<string>>();
    if (def && fields.length)
      for (const { key } of hits) {
        const doc = await records.get({ tenantId }, def.name, key).catch(() => undefined);
        for (const f of fields)
          if (doc?.[f]) {
            const user = String(doc[f]);
            named.set(user, (named.get(user) ?? new Set()).add(key));
          }
      }
    const people = await tx.query<{ id: string; roles: string[]; lang: string | null }>(
      sql`SELECT u.id, m.roles, u.lang FROM sd_core.memberships m
        JOIN sd_core.users u ON u.id = m.user_id
        WHERE m.tenant_id = ${tenantId} AND m.active AND (m.roles && ${roles}::text[]
          OR u.id = ANY(${[...named.keys()]}::uuid[])) ORDER BY u.id`,
    );
    for (const p of people) {
      if (!signal.read.some((r) => p.roles.includes(r))) continue;
      const ctx: Ctx = { tenantId, userId: p.id, roles: p.roles };
      const all = roles.some((r) => p.roles.includes(r));
      const theirs = hits.filter((h) => all || named.get(p.id)?.has(h.key));
      const seen =
        def &&
        (await records.readable(
          ctx,
          def.name,
          theirs.map((h) => h.key),
        ));
      const by = limitField(alert.when);
      const field = by && def?.fields.find((f) => f.name === by.field);
      const found = (seen ? theirs.filter((h) => seen.has(h.key)) : theirs).map((h) =>
        field && !mayReadField(field, p.roles) ? { key: h.key, value: h.value! } : h,
      );
      if (!found.length) continue;
      const title = await say(tx, { ctx, signal, alert, hits: found, over }, p.lang ?? undefined);
      const one = found.length === 1 ? found[0]!.key : undefined;
      await notifier.notify(tx, {
        tenantId,
        userIds: [p.id],
        app,
        object: signal.of ?? signal.name,
        title,
        ...(def ? { link: `/${def.name}${one ? `/${one}` : ''}` } : {}),
        ...(def && one ? { recordId: one } : {}),
      });
    }
  }

  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> | undefined;
  let said = '';
  return {
    heard,
    look,
    start(hub) {
      if (!any || timer) return;
      timer = setInterval(() => {
        running ??= look(hub)
          .then(
            () => void (said = ''),
            (e: unknown) => {
              // A database that is away for an hour is said once.
              const text = String(e);
              if (text !== said) o.onError?.(e);
              said = text;
            },
          )
          .finally(() => (running = undefined));
      }, EVERY_MS);
      timer.unref();
    },
    async close() {
      if (timer) clearInterval(timer);
      await running;
    },
  };
}
