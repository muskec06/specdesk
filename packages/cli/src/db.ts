// SPDX-License-Identifier: AGPL-3.0-or-later
import { parseArgs } from 'node:util';
import {
  MigrationError,
  applyMigration,
  createPgDb,
  createPgliteDb,
  formatMigrationIssue,
  planMigration,
  planText,
  toPhysical,
  type Db,
  type MigrationPlan,
} from '@specdesk/core';
import { formatDiagnostic, loadSpecDir } from '@specdesk/spec';
import type { CliResult } from './index.js';

export const DB_USAGE = [
  'usage: specdesk db <plan|apply> <dir> [--pglite <path>] [--allow-destructive] [--sql]',
  '  database: --pglite <path> (local file database) or DATABASE_URL',
].join('\n');

const usage = (message: string): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `cli ${message}\n  hint: ${DB_USAGE.split('\n')[0]!.replace('usage: ', '')}`,
});

export function planLines(plan: MigrationPlan, withSql: boolean): string[] {
  const lines = withSql ? plan.ops.flatMap((o) => o.sql) : planText(plan);
  return [...lines, ...plan.refused.map(formatMigrationIssue)];
}

export function countLine(plan: MigrationPlan, verb: string): string {
  const n = planText(plan).length;
  if (n === 0 && plan.refused.length === 0) return 'no changes';
  const refused = plan.refused.length ? `, ${plan.refused.length} refused` : '';
  return `${n} change${n === 1 ? '' : 's'} ${verb}${refused}`;
}

/** `specdesk db plan|apply <dir>`: migrate a database to the app spec. */
export async function dbCommand(
  args: readonly string[],
  env: Record<string, string | undefined> = process.env,
): Promise<CliResult> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        pglite: { type: 'string' },
        'allow-destructive': { type: 'boolean' },
        sql: { type: 'boolean' },
      },
    });
  } catch (e) {
    return usage((e as Error).message.split('\n')[0]!.replace(/^Unknown option/, 'unknown option'));
  }
  const [sub, dir, ...extra] = parsed.positionals;
  if (sub !== 'plan' && sub !== 'apply') return usage(`unknown db command '${sub ?? ''}'`);
  if (dir === undefined || extra.length) return usage(`db ${sub} needs exactly one app directory`);
  const url = env['DATABASE_URL'];
  if (parsed.values.pglite === undefined && !url) {
    return usage('no database: pass --pglite <path> or set DATABASE_URL');
  }

  const { model, diagnostics } = await loadSpecDir(dir);
  if (!model) {
    const lines = diagnostics.map(formatDiagnostic);
    lines.push(
      `spec has ${diagnostics.length} error${diagnostics.length === 1 ? '' : 's'}; run specdesk check`,
    );
    return { code: 1, stdout: lines.join('\n'), stderr: '' };
  }

  const physical = toPhysical(model);
  const opts = { allowDestructive: parsed.values['allow-destructive'] === true };
  const db: Db =
    parsed.values.pglite !== undefined
      ? await createPgliteDb(parsed.values.pglite)
      : createPgDb(url!);
  try {
    if (sub === 'plan') {
      const plan = await planMigration(db, physical, opts);
      const lines = [...planLines(plan, parsed.values.sql === true), countLine(plan, 'planned')];
      return { code: plan.refused.length ? 1 : 0, stdout: lines.join('\n'), stderr: '' };
    }
    const plan = await applyMigration(db, physical, { ...opts, model });
    return {
      code: 0,
      stdout: [...planText(plan), countLine(plan, 'applied')].join('\n'),
      stderr: '',
    };
  } catch (e) {
    if (!(e instanceof MigrationError)) throw e;
    const lines = e.issues.map(formatMigrationIssue);
    lines.push('nothing applied');
    return { code: 1, stdout: lines.join('\n'), stderr: '' };
  } finally {
    await db.close();
  }
}
