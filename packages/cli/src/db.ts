// SPDX-License-Identifier: AGPL-3.0-or-later
import { parseArgs } from 'node:util';
import {
  MigrationError,
  PLATFORM_SCHEMA_VERSION,
  applyMigration,
  auditMisfits,
  sql,
  type AuditFault,
  countBrokenChecks,
  countTaken,
  countUnnumbered,
  numberRecords,
  takenLine,
  createPgDb,
  createPgliteDb,
  formatMigrationIssue,
  planMigration,
  planSearchIndexes,
  planText,
  searchIndexText,
  platformSchemaVersion,
  toPhysical,
  type Db,
  type MigrationPlan,
  type PhysicalSchema,
} from '@specdesk/core';
import { formatDiagnostic, loadSpecDir, type SpecModel } from '@specdesk/spec';
import type { CliResult } from './index.js';

export const DB_USAGE = [
  'usage: specdesk db <plan|apply> <dir> [--pglite <path>] [--allow-destructive] [--sql]',
  '       specdesk db number <dir> <object> [--pglite <path>]   (for records from before naming)',
  '       specdesk db verify [--pglite <path>]   (was the history changed in the database itself?)',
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
  if (sub === 'verify') {
    if (dir !== undefined) return usage('db verify takes no app directory: it reads all of them');
    return verifyHistory(parsed.values.pglite, env['DATABASE_URL']);
  }
  if (sub !== 'plan' && sub !== 'apply' && sub !== 'number')
    return usage(`unknown db command '${sub ?? ''}'`);
  const what = sub === 'number' ? extra.shift() : undefined;
  if (dir === undefined || extra.length || (sub === 'number' && what === undefined))
    return usage(
      sub === 'number'
        ? 'db number needs an app directory and an object'
        : `db ${sub} needs exactly one app directory`,
    );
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

  const def = model.objects.find((o) => o.name === what);
  if (what !== undefined && !def) return usage(`unknown object '${what}'`);
  if (def && def.naming === undefined)
    return usage(
      `${def.name} has no naming; write one as naming: "${def.name.slice(0, 3).toUpperCase()}-{#####}"`,
    );

  const physical = toPhysical(model);
  const opts = { allowDestructive: parsed.values['allow-destructive'] === true };
  const db: Db =
    parsed.values.pglite !== undefined
      ? await createPgliteDb(parsed.values.pglite)
      : createPgDb(url!);
  try {
    if (def) {
      const plan = await planMigration(db, physical, opts);
      if (planText(plan).length || plan.refused.length)
        return usage('the database is not at this spec: db apply first');
      const n = await numberRecords(db, model, def);
      const range =
        n.numbered > 1 ? `, ${n.first!} to ${n.last!}` : n.numbered ? `, ${n.first!}` : '';
      return {
        code: n.left ? 1 : 0,
        stdout: [
          `${def.name}: ${n.numbered} numbered${range}`,
          ...(n.left
            ? [`! ${n.left} left: a field of ${def.naming!} is empty, or the name is taken`]
            : []),
        ].join('\n'),
        stderr: '',
      };
    }
    if (sub === 'plan') {
      const plan = await planMigration(db, physical, opts);
      const search = await planSearchIndexes(db, model, physical);
      const lines = [
        ...planLines(plan, parsed.values.sql === true),
        ...searchIndexText({ created: search.create.map((w) => w.object), dropped: search.drop }),
        ...(await brokenLines(db, model, physical)),
        countLine(plan, 'planned'),
      ];
      return { code: plan.refused.length ? 1 : 0, stdout: lines.join('\n'), stderr: '' };
    }
    const plan = await applyMigration(db, physical, { ...opts, model });
    return {
      code: 0,
      stdout: [
        ...planText(plan),
        ...(plan.search ? searchIndexText(plan.search) : []),
        ...(await brokenLines(db, model, physical)),
        ...(await unnumbered(db, model, dir)),
        countLine(plan, 'applied'),
      ].join('\n'),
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

const FAULT: Record<AuditFault, (at: string) => string> = {
  changed: (at) => `the entry of ${at} was changed`,
  gone: (at) => `entries before ${at} were removed`,
  added: (at) => `the entry of ${at} was not written by specdesk`,
  end: (at) => `the entries after ${at} were removed`,
};
const SHOWN = 20;

/** `specdesk db verify`: the first entry of each history that does not fit (faz-32/08). */
async function verifyHistory(pglite: string | undefined, url: string | undefined) {
  if (pglite === undefined && !url)
    return usage('no database: pass --pglite <path> or set DATABASE_URL');
  const db: Db = pglite !== undefined ? await createPgliteDb(pglite) : createPgDb(url!);
  try {
    const found = await platformSchemaVersion(db);
    if (found !== PLATFORM_SCHEMA_VERSION)
      return usage(`platform schema is ${found}, not ${PLATFORM_SCHEMA_VERSION}: db apply first`);
    const [n] = await db.query<{ entries: number; records: number }>(
      sql`SELECT count(*)::int AS entries, count(DISTINCT record_id)::int AS records FROM sd_core.audit`,
    );
    const bad = await auditMisfits(db);
    const lines = bad
      .slice(0, SHOWN)
      .map(
        (b) =>
          `! ${b.app}/${b.object}/${b.record_id}: ${FAULT[b.fault](b.at ?? 'the beginning')}` +
          `${b.id ? ` (entry ${b.id})` : ''}, organisation ${b.tenant_id}`,
      );
    if (bad.length > SHOWN) lines.push(`and ${bad.length - SHOWN} more`);
    lines.push(
      `${n!.entries} entries of ${n!.records} histories: ${bad.length ? `${bad.length} do not fit` : 'all fit'}`,
    );
    return { code: bad.length ? 1 : 0, stdout: lines.join('\n'), stderr: '' };
  } finally {
    await db.close();
  }
}

/** Records from before `naming`: their number is their id until somebody asks for better ones. */
async function unnumbered(db: Db, model: SpecModel, dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const def of model.objects) {
    const n = await countUnnumbered(db, model, def);
    if (n)
      out.push(
        `! ${def.name}: ${n} record${n === 1 ? ' has' : 's have'} no number; specdesk db number ${dir} ${def.name} gives them one`,
      );
  }
  return out;
}

/** Records from before a rule between fields; they stay, and are refused once a value changes. */
async function brokenLines(db: Db, model: SpecModel, schema: PhysicalSchema): Promise<string[]> {
  return [
    // Unlike a rule, an index cannot be made around them.
    ...(await countTaken(db, schema)).map(
      (t) => `! ${t.object}: ${takenLine(t)}; correct them first, db apply refuses`,
    ),
    ...(await countBrokenChecks(db, model, schema)).map(
      (b) =>
        `! ${b.object}: ${b.count} record${b.count === 1 ? ' breaks' : 's break'} the rule '${b.check}', e.g. ${b.example}; kept until one of its values changes`,
    ),
  ];
}

export const UPGRADE_USAGE = [
  'usage: specdesk upgrade <dir> --check [--pglite <path>]',
  '  reports what upgrading the database to this specdesk would change; changes nothing',
  '  database: --pglite <path> (local file database) or DATABASE_URL',
  '  exit code: 0 up to date, 1 changes pending (apply with db apply or serve --migrate)',
].join('\n');

/** `specdesk upgrade <dir> --check`: platform schema and app migrations still to apply. */
export async function upgradeCommand(
  args: readonly string[],
  env: Record<string, string | undefined> = process.env,
): Promise<CliResult> {
  const bad = (message: string): CliResult => ({
    code: 2,
    stdout: '',
    stderr: `cli ${message}\n  hint: ${UPGRADE_USAGE.split('\n')[0]!.replace('usage: ', '')}`,
  });
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { pglite: { type: 'string' }, check: { type: 'boolean' } },
    });
  } catch (e) {
    return bad((e as Error).message.split('\n')[0]!.replace(/^Unknown option/, 'unknown option'));
  }
  const [dir, ...extra] = parsed.positionals;
  if (dir === undefined || extra.length) return bad('upgrade needs exactly one app directory');
  if (parsed.values.check !== true) {
    return bad('upgrade only checks for now: pass --check, then apply with db apply');
  }
  const url = env['DATABASE_URL'];
  if (parsed.values.pglite === undefined && !url) {
    return bad('no database: pass --pglite <path> or set DATABASE_URL');
  }
  const { model, diagnostics } = await loadSpecDir(dir);
  if (!model) {
    const lines = diagnostics.map(formatDiagnostic);
    lines.push(
      `spec has ${diagnostics.length} error${diagnostics.length === 1 ? '' : 's'}; run specdesk check`,
    );
    return { code: 1, stdout: lines.join('\n'), stderr: '' };
  }
  const db: Db =
    parsed.values.pglite !== undefined
      ? await createPgliteDb(parsed.values.pglite)
      : createPgDb(url!);
  try {
    const found = await platformSchemaVersion(db);
    const lines: string[] = [];
    if (found > PLATFORM_SCHEMA_VERSION) {
      lines.push(
        `platform schema ${found} is newer than this specdesk (${PLATFORM_SCHEMA_VERSION}); do not upgrade with it`,
      );
      return { code: 1, stdout: lines.join('\n'), stderr: '' };
    }
    const platformDue = found < PLATFORM_SCHEMA_VERSION;
    lines.push(
      found === 0
        ? `platform schema: none yet (empty database), will be created at ${PLATFORM_SCHEMA_VERSION}`
        : platformDue
          ? `platform schema: ${found} -> ${PLATFORM_SCHEMA_VERSION}`
          : `platform schema: ${found} (up to date)`,
    );
    const plan = await planMigration(db, toPhysical(model));
    const appLines = planLines(plan, false);
    const destructive = plan.ops.filter((o) => o.destructive && o.summary).length;
    lines.push(
      `app: ${countLine(plan, 'pending')}${destructive ? `, ${destructive} destructive` : ''}`,
    );
    lines.push(...appLines.map((l) => `  ${l}`));
    const due = platformDue || appLines.length > 0;
    if (plan.refused.length) {
      lines.push(
        'refused changes block the upgrade: fix the spec or pass --allow-destructive to db apply',
      );
    }
    if (due && found > 0) {
      lines.push(
        'take a backup first: specdesk admin backup <dir> --out <file> (or BACKUP_DIR), then db apply or serve --migrate',
      );
    }
    return { code: due ? 1 : 0, stdout: lines.join('\n'), stderr: '' };
  } finally {
    await db.close();
  }
}
