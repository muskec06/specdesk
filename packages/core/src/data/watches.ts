// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Notices when a measure of a report passes its limit (faz-31/07a, D-310). A job looks at every
 * `watch` with the rights of the platform; `check` makes sure that the roles it tells may read
 * the whole report, so everybody's number is the same.
 */
import {
  pastLimit,
  peerMedians,
  peerPool,
  reportColumns,
  watchStep,
  type ObjectDef,
  type ReportMeasure,
  type ReportViewDef,
  type SpecModel,
  type WatchState,
  type WatchTone,
} from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { SystemJob } from '../jobs/runner.js';
import { createNotifier, membersWithRole, type Notifier } from '../notify/notify.js';
import { createRecordService } from './records.js';
import { runReport } from './report.js';
import { uuidv7 } from './uuid.js';

export const WATCHES_JOB = 'sd:watches';
export const WATCHES_CRON = '*/10 * * * *';
/** Notices that are over are kept this many days. */
const KEPT = 90;

export interface WatchHit {
  /** One per group of the report. */
  keys: (string | null)[];
  value: string;
  tone: WatchTone;
}
export interface WatchNews {
  tenantId: string;
  def: ObjectDef;
  view: ReportViewDef;
  measure: ReportMeasure;
  /** What passed its limit since the last look, the worse ones first. */
  hits: WatchHit[];
}
/**
 * The notice in a language; undefined: the first one of the app. It reads with `tx`, the
 * transaction of the look: another connection could wait for this one.
 */
export type SayWatch = (
  tx: Db,
  news: WatchNews,
  lang: string | undefined,
) => string | Promise<string>;

const plain: SayWatch = (_tx, { def, view, measure, hits }) =>
  `${def.name}.${view.name} ${measure.measure}: ${hits.map((h) => [...h.keys, h.value].join(' ')).join(', ')}`;

/** What tells two measures of a report apart, also after others were added. */
export const watchName = (m: ReportMeasure): string => `${m.measure}${m.running ? ' running' : ''}`;

type Row = {
  id: string;
  key: string;
  tone: WatchTone | null;
  warning_since: Date | string | null;
  danger_since: Date | string | null;
  muted_until: Date | string | null;
};

/** One look at everything that is watched; returns how many numbers were told of. */
export async function lookAtWatches(
  db: Db,
  model: SpecModel,
  now: Date,
  o: { notifier?: Notifier; say?: SayWatch } = {},
): Promise<number> {
  const app = model.app.name;
  const notifier = o.notifier ?? createNotifier();
  const records = createRecordService(db, model);
  const at = now.toISOString();
  const watched = (model.views ?? []).flatMap((view) =>
    view.type === 'report'
      ? view.measures.flatMap((measure, i) =>
          measure.watch && measure.marks
            ? [{ view, measure, watch: measure.watch, marks: measure.marks, i }]
            : [],
        )
      : [],
  );
  // A watch that is gone from the spec has nothing open any more.
  const names = watched.map((w) => `${w.view.object}/${w.view.name}/${watchName(w.measure)}`);
  await db.query(sql`DELETE FROM sd_core.watches WHERE app = ${app} AND closed_at IS NULL
    AND tone IS NULL AND NOT (object || '/' || view || '/' || measure = ANY(${names}::text[]))`);
  await db.query(sql`UPDATE sd_core.watches SET closed_at = ${at} WHERE app = ${app}
    AND closed_at IS NULL AND NOT (object || '/' || view || '/' || measure = ANY(${names}::text[]))`);
  await db.query(sql`DELETE FROM sd_core.watches WHERE app = ${app}
    AND closed_at < ${new Date(now.getTime() - KEPT * 86_400_000).toISOString()}`);
  if (!watched.length) return 0;

  const tenants = await db.query<{ id: string }>(sql`SELECT id FROM sd_core.tenants ORDER BY id`);
  let told = 0;
  let failed: unknown;
  for (const { id: tenantId } of tenants)
    for (const view of new Set(watched.map((w) => w.view)))
      try {
        const def = model.objects.find((x) => x.name === view.object)!;
        const report = await runReport(
          records,
          { tenantId },
          def,
          view,
          undefined,
          now,
          model.objects,
        );
        if (Array.isArray(report))
          throw new Error(`watch ${def.name}.${view.name}: ${report[0]?.message ?? ''}`);
        for (const w of watched.filter((x) => x.view === view)) {
          const column = reportColumns(view.measures.slice(0, w.i)).length;
          const values = new Map(
            report.rows.map((r) => [JSON.stringify(r.keys), r.values[column] ?? null]),
          );
          told += await db.transaction((tx) =>
            look(tx, tenantId, def, w, values, report.truncated),
          );
        }
      } catch (e) {
        // The others are still looked at; the job fails after them and is tried again.
        failed ??= e;
      }
  if (failed !== undefined) throw failed as Error;
  return told;

  async function look(
    tx: Db,
    tenantId: string,
    def: ObjectDef,
    { view, measure, watch, marks }: (typeof watched)[number],
    values: Map<string, number | string | null>,
    truncated: boolean,
  ): Promise<number> {
    const peers = !!(marks.below_peers ?? marks.above_peers);
    const num = (v: number | string | null | undefined) =>
      v === null || v === undefined ? null : Number(v);
    const poolOf = (key: string) => peerPool(view, JSON.parse(key) as (string | null)[]);
    // Of a report that is cut the others are not known (D-338).
    const medians: Map<string, number> =
      peers && !truncated
        ? peerMedians([...values].map(([key, v]) => ({ value: num(v), pool: poolOf(key) })))
        : new Map();
    const name = watchName(measure);
    const rows = await tx.query<Row>(sql`SELECT id, key, tone, warning_since, danger_since,
        muted_until
      FROM sd_core.watches WHERE tenant_id = ${tenantId} AND app = ${app}
        AND object = ${def.name} AND view = ${view.name} AND measure = ${name}
        AND closed_at IS NULL FOR UPDATE`);
    const known = new Map(rows.map((r) => [r.key, r]));
    const hits: WatchHit[] = [];
    for (const key of new Set([...values.keys(), ...known.keys()])) {
      const row = known.get(key);
      // Of a report that is cut a row that is missing may still be there.
      if (!values.has(key) && truncated) continue;
      const raw = values.get(key) ?? null;
      const median = peers ? medians.get(poolOf(key)) : undefined;
      // Nor whether what stood out still does.
      if (peers && truncated && row && !pastLimit(marks, num(raw))) continue;
      const before: WatchState | undefined = row && {
        since: {
          ...(row.warning_since ? { warning: new Date(row.warning_since) } : {}),
          ...(row.danger_since ? { danger: new Date(row.danger_since) } : {}),
        },
        ...(row.tone ? { open: row.tone } : {}),
      };
      const { state, tell } = watchStep(marks, watch, before, num(raw), now, median);
      if (!state) {
        if (row?.tone)
          await tx.query(sql`UPDATE sd_core.watches SET closed_at = ${at} WHERE id = ${row.id}`);
        else if (row) await tx.query(sql`DELETE FROM sd_core.watches WHERE id = ${row.id}`);
        continue;
      }
      const warning = state.since.warning?.toISOString() ?? null;
      const danger = state.since.danger?.toISOString() ?? null;
      const tone = state.open ?? null;
      // A silenced one is told again when it gets worse, or when the time is over and it is
      // still past its limit.
      const over = row?.muted_until && (tell || new Date(row.muted_until) <= now);
      const say = tell ?? (over ? pastLimit(marks, num(raw), median) : undefined);
      if (row)
        await tx.query(sql`UPDATE sd_core.watches SET tone = ${tone}, value = ${String(raw)},
          warning_since = ${warning}, danger_since = ${danger},
          muted_until = CASE WHEN ${!!(over && say)} THEN NULL ELSE muted_until END,
          opened_at = CASE WHEN ${tone}::text IS NULL THEN NULL ELSE coalesce(opened_at, ${at}) END
          WHERE id = ${row.id}`);
      else
        await tx.query(sql`INSERT INTO sd_core.watches
          (id, tenant_id, app, object, view, measure, key, tone, value, warning_since,
            danger_since, opened_at)
          VALUES (${uuidv7()}, ${tenantId}, ${app}, ${def.name}, ${view.name}, ${name}, ${key},
            ${tone}, ${String(raw)}, ${warning}, ${danger}, ${tone ? at : null})`);
      if (say)
        hits.push({ keys: JSON.parse(key) as (string | null)[], value: String(raw), tone: say });
    }
    if (!hits.length) return 0;
    hits.sort((a, b) => Number(b.tone === 'danger') - Number(a.tone === 'danger'));
    const people = new Set<string>();
    for (const role of watch.to)
      for (const id of await membersWithRole(tx, tenantId, role)) people.add(id);
    const langs = await tx.query<{ id: string; lang: string | null }>(
      sql`SELECT id, lang FROM sd_core.users WHERE id = ANY(${[...people]}::uuid[]) ORDER BY id`,
    );
    // One notice for all that passed the limit at once: a first look may find a hundred.
    for (const lang of new Set(langs.map((u) => u.lang)))
      await notifier.notify(tx, {
        tenantId,
        userIds: langs.filter((u) => u.lang === lang).map((u) => u.id),
        app,
        object: def.name,
        title: await (o.say ?? plain)(
          tx,
          { tenantId, def, view, measure, hits },
          lang ?? undefined,
        ),
        link: `/${def.name}/views/${view.name}`,
      });
    return hits.length;
  }
}

/** Every ten minutes: what is watched is looked at. */
export function watchesJob(
  db: Db,
  /** Read at each run: the studio can change it while the server runs. */
  model: () => SpecModel,
  o: { notifier?: Notifier; say?: SayWatch } = {},
): SystemJob {
  return {
    name: WATCHES_JOB,
    cron: WATCHES_CRON,
    run: async (now) => {
      await lookAtWatches(db, model(), now, o);
    },
  };
}
