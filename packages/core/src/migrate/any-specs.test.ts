// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The way from any spec to any other (faz-38/04). `pnpm test` takes the same few pairs each time; the
 * nightly run many new ones (SPECDESK_ANY_CASES, SPECDESK_ANY_SEED).
 */
import type { SpecModel } from '@specdesk/spec';
import * as fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { toPhysical } from '../schema/physical.js';
import { anySpec, modelOf, specText, type AnySpec } from './any-specs.js';
import { diffSchemas } from './diff.js';
import { applyMigration, planMigration } from './store.js';

const CASES = Number(process.env['SPECDESK_ANY_CASES'] ?? 25);
const SEED = Number(process.env['SPECDESK_ANY_SEED'] ?? 38);
const PATH = process.env['SPECDESK_ANY_PATH'];
/** The long run has as much time as it needs. */
const TIME = 60_000 + CASES * 1000;

let db: Db;
beforeAll(async () => {
  db = await testDb();
});
afterAll(() => db.close());

type Pair = [AnySpec, AnySpec];
type Holds = (a: SpecModel, b: SpecModel) => Promise<void> | void;

/** Runs a property; a failure is one line to run it again and the smallest pair that shows it. */
async function always(
  name: string,
  holds: Holds,
  again: { seed: number; path?: string | undefined; cases?: number } = { seed: SEED, path: PATH },
): Promise<void> {
  const report: fc.Plugin<Pair> = () => ({
    onAllRunsComplete(run) {
      if (!run.failed) return;
      const pair = run.counterexample;
      const e = run.errorInstance;
      const lines = [e instanceof Error ? e.message : String(e)];
      if (pair)
        lines.unshift(
          `SPECDESK_ANY_SEED=${run.seed} SPECDESK_ANY_PATH=${run.counterexamplePath} pnpm exec vitest run packages/core/src/migrate/any-specs.test.ts -t '${name}'`,
        );
      if (pair) lines.push('# from', specText(pair[0]), '# to', specText(pair[1]));
      throw new Error(lines.join('\n'));
    },
  });
  await fc.assert(
    fc.property(anySpec, anySpec, async (a, b) => {
      // PGlite works in this thread: the runner hears nothing of us without a pause.
      await new Promise((r) => setImmediate(r));
      await holds(modelOf(a), modelOf(b));
    }),
    {
      seed: again.seed,
      numRuns: again.cases ?? CASES,
      ...(again.path === undefined ? {} : { path: again.path }),
      plugins: [report],
    },
  );
}

const clear = () =>
  db.exec('DROP SCHEMA IF EXISTS app_any CASCADE; DROP TABLE IF EXISTS sd_meta.schema_snapshot;');
const apply = (m: SpecModel, allowDestructive = false) =>
  applyMigration(db, toPhysical(m), { model: m, allowDestructive });

/** What the database itself says it holds, without the order of columns. */
async function catalog(): Promise<string[]> {
  const rows = await db.query<{ line: string }>(sql`
    SELECT line FROM (
      SELECT format('column %s.%s %s %s %s', c.relname, a.attname, format_type(a.atttypid, a.atttypmod),
        CASE WHEN a.attnotnull THEN 'not null' ELSE '' END, pg_get_expr(d.adbin, d.adrelid)) AS line
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid AND c.relkind = 'r'
      LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
      WHERE c.relnamespace = 'app_any'::regnamespace AND a.attnum > 0 AND NOT a.attisdropped
      UNION ALL
      SELECT format('constraint %s.%s %s', conrelid::regclass, conname, pg_get_constraintdef(oid))
      FROM pg_constraint WHERE connamespace = 'app_any'::regnamespace AND contype <> 'n'
      UNION ALL
      SELECT format('index %s', indexdef) FROM pg_indexes WHERE schemaname = 'app_any'
    ) x ORDER BY line`);
  return rows.map((r) => r.line);
}

/** Every table and column by what it is, not by its name: a renamed one is still there. */
const things = async () => {
  const rows = await db.query<{ id: string; name: string }>(sql`
    SELECT a.attrelid || '.' || a.attnum AS id, c.relname || '.' || a.attname AS name
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid AND c.relkind = 'r'
    WHERE c.relnamespace = 'app_any'::regnamespace AND a.attnum > 0 AND NOT a.attisdropped`);
  return new Map(rows.map((r) => [r.id, r.name]));
};

/** Applying A and then the way to B is the same as B alone. */
const sameEnd =
  (step: (a: SpecModel, b: SpecModel) => Promise<unknown>): Holds =>
  async (a, b) => {
    await clear();
    await apply(b);
    const alone = await catalog();
    await clear();
    await apply(a);
    await step(a, b);
    const after = await catalog();
    const only = (x: string[], y: string[]) => x.filter((l) => !y.includes(l));
    const [extra, missing] = [only(after, alone), only(alone, after)];
    if (extra.length || missing.length)
      throw new Error(
        [
          'not as from an empty database',
          ...extra.map((l) => `+ ${l}`),
          ...missing.map((l) => `- ${l}`),
        ].join('\n'),
      );
  };

describe('any two specs', () => {
  it(
    'have nothing between them when they are the same',
    async () => {
      await always('have nothing between them', async (a) => {
        const p = toPhysical(a);
        expect(diffSchemas(p, p)).toEqual({ ops: [], refused: [] });
        await clear();
        await apply(a);
        expect(await planMigration(db, p)).toEqual({ ops: [], refused: [] });
      });
    },
    TIME,
  );

  it(
    'have a way between them that ends where the second alone does',
    async () => {
      await always(
        'have a way between them',
        sameEnd((_, b) => apply(b, true)),
      );
    },
    TIME,
  );

  it(
    'lose no table and no column unless that is allowed',
    async () => {
      await always('lose no table', async (a, b) => {
        const plan = diffSchemas(toPhysical(a), toPhysical(b));
        for (const o of plan.ops)
          for (const s of o.sql) expect(s).not.toMatch(/DROP (TABLE|COLUMN)|TRUNCATE|DELETE FROM/);
        await clear();
        await apply(a);
        const before = await things();
        if (plan.refused.length) await expect(apply(b)).rejects.toThrow(/MG00\d/);
        else await apply(b);
        const after = await things();
        expect([...before].filter(([id]) => !after.has(id))).toEqual([]);
      });
    },
    TIME,
  );
});

describe('a mistake in the plan', () => {
  // As the diff would be if nobody had thought of a field that becomes optional.
  const forgets = sameEnd(async (a, b) => {
    const plan = diffSchemas(toPhysical(a), toPhysical(b), { allowDestructive: true });
    for (const o of plan.ops)
      for (const s of o.sql) if (!s.includes('DROP NOT NULL')) await db.exec(s);
  });
  // Always the same pairs: how small a pair becomes depends on where it began.
  const said = (again: { seed: number; path?: string }) =>
    always('a mistake', forgets, { cases: 25, ...again }).then(
      () => 'nothing',
      (e: Error) => e.message,
    );

  it.skipIf(PATH !== undefined)(
    'is found, made small, and found again by its line',
    async () => {
      const first = await said({ seed: 38 });

      const [line, , ...rest] = first.split('\n');
      const [, seed, path] = /^SPECDESK_ANY_SEED=(-?\d+) SPECDESK_ANY_PATH=([\d:]+) pnpm /.exec(
        line!,
      )!;
      expect(rest.join('\n')).toMatch(/^\+ column a\.\w+ .* not null $/m);
      // One object with one field on each side.
      const [from, to] = first.split('# from\n')[1]!.split('# to\n');
      expect(from).toMatch(
        /^object: \w+\nfields:\n {2}\w+: \{.*"required":true.*\}\npermissions: .*\s*$/,
      );
      expect(to).toMatch(/^object: \w+\nfields:\n {2}\w+: \{.*\}\npermissions: .*\s*$/);
      expect(to).not.toContain('required');
      expect((await said({ seed: Number(seed), path: path! })).split('\n').slice(1)).toEqual(
        first.split('\n').slice(1),
      );
    },
    TIME,
  );
});
