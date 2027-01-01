// SPDX-License-Identifier: AGPL-3.0-or-later
import { lateLines } from './late.js';
import { parseArgs } from 'node:util';
import {
  MigrationError,
  findStrays,
  giveNames,
  type Stray,
  PLATFORM_SCHEMA_VERSION,
  applyChange,
  applyMigration,
  auditMisfits,
  sql,
  type AuditFault,
  countBrokenChecks,
  countTaken,
  countUnasked,
  stoppedRules,
  strandedSaved,
  type StoppedRule,
  type StrandedSaved,
  countEmpty,
  countLost,
  countUnnumbered,
  createPlatform,
  moveValues,
  type EmptyValues,
  type LostValues,
  type FieldMoves,
  type MovedValues,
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
import { oneLine } from './email-text.js';
import type { CliResult } from './index.js';

export const DB_USAGE = [
  'usage: specdesk db <plan|apply> <dir> [--pglite <path>] [--allow-destructive] [--sql]',
  '       specdesk db number <dir> <object> [--pglite <path>]   (for records from before naming)',
  '       specdesk db apply <dir> --move <object>.<field>:<old>=<new>[,<field>=<value>] --fill <object>.<field>=<value> --user <email>   (the records with it, in one go; db plan with the same tries it)',
  '       specdesk db move <dir> <object>.<field> <old>=<new> [...] [--set <field>=<value>] --user <email> [--dry-run]   (options that go; =<value> fills empty ones)',
  '       specdesk db names <dir> [--give <old>=<object>] [--give <object>.<old>=<field>]   (what stands under names nobody has, after a rename by specdesk 0.2)',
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
        user: { type: 'string' },
        move: { type: 'string', multiple: true },
        fill: { type: 'string', multiple: true },
        set: { type: 'string', multiple: true },
        give: { type: 'string', multiple: true },
        'dry-run': { type: 'boolean' },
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
  if (sub !== 'plan' && sub !== 'apply' && sub !== 'number' && sub !== 'move' && sub !== 'names')
    return usage(`unknown db command '${sub ?? ''}'`);
  const { user, 'dry-run': dryRun } = parsed.values;
  const { move = [], fill = [], set = [], give = [] } = parsed.values;
  if (give.length && sub !== 'names') return usage('--give goes with db names');
  const strange = give.find((g) => !/^\w+(\.\w+)?=\w+$/.test(g));
  if (strange !== undefined)
    return usage(`--give takes <old>=<object> or <object>.<old>=<field>, not '${strange}'`);
  if (sub !== 'move' && (dryRun || set.length)) return usage('--dry-run and --set go with db move');
  if ((move.length || fill.length) && sub !== 'plan' && sub !== 'apply')
    return usage('--move and --fill go with db plan and db apply');
  const changes = changesOf(move, fill);
  if (typeof changes === 'string') return usage(changes);
  if (user !== undefined && sub !== 'move' && !changes.length)
    return usage('--user goes with db move, and with --move and --fill');
  if (sub === 'apply' && changes.length && !user)
    return usage('pass --user <email>: the history says who moved them');
  const beside = setOf(set);
  if (typeof beside === 'string') return usage(beside);
  const [path, ...moves] = sub === 'move' ? extra.splice(0) : [];
  if (sub === 'move') {
    if (
      dir === undefined ||
      !path?.includes('.') ||
      !moves.length ||
      moves.some((m) => !/=./.test(m))
    )
      return usage('db move needs an app directory, <object>.<field> and <old>=<new>');
    if (!user && !dryRun) return usage('pass --user <email>: the history says who moved them');
  }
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
    if (sub === 'names') {
      const plan = await planMigration(db, physical, opts);
      const found = await platformSchemaVersion(db);
      if (planText(plan).length || plan.refused.length || found !== PLATFORM_SCHEMA_VERSION)
        return usage('the database is not at this spec: db apply first');
      const wrong = await giveNames(
        db,
        model,
        give.map((g) => ({ from: g.split('=')[0]!, to: g.split('=')[1]! })),
      );
      if (wrong !== undefined) return usage(wrong);
      const strays = await findStrays(db, model);
      return {
        code: 0,
        stdout: [
          ...give.map((g) => `${g.replace('=', ' -> ')}: given`),
          ...strayLines(strays, dir),
          strays.length ? '' : 'every name is one of the spec',
        ]
          .filter(Boolean)
          .join('\n'),
        stderr: '',
      };
    }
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
    if (path !== undefined) {
      const by = user === undefined ? undefined : await userOf(db, user);
      if (user !== undefined && !by)
        return { code: 1, stdout: '', stderr: `user PL004 no active user '${user}'` };
      const done = await moveValues(
        db,
        model,
        physical,
        path,
        // The new one is a value of the spec; an old one may be any text.
        moves.map((m) => ({ ...pairOf(m), ...(set.length ? { set: beside } : {}) })),
        { ...(by ? { userId: by } : {}), dryRun: dryRun === true },
      );
      return {
        code: 0,
        stdout: [
          ...movedLines(path, done),
          dryRun ? 'dry run: nothing written' : 'moved; the history of each record says so',
        ].join('\n'),
        stderr: '',
      };
    }
    if (changes.length) {
      const by = user === undefined ? undefined : await userOf(db, user);
      if (user !== undefined && !by)
        return { code: 1, stdout: '', stderr: `user PL004 no active user '${user}'` };
      const empty = await countEmpty(db, model, physical);
      const lost = lostLines(await countLost(db, physical));
      const stopped = await stoppedRules(db, model, physical);
      const { plan, moved, stranded } = await applyChange(db, model, physical, changes, {
        ...opts,
        ...(by ? { userId: by } : {}),
        dryRun: sub === 'plan',
      });
      return {
        code: 0,
        stdout: [
          ...(sub === 'plan' ? planLines(plan, parsed.values.sql === true) : planText(plan)),
          ...lost,
          ...(plan.search ? searchIndexText(plan.search) : []),
          ...moved.flatMap((m) => movedLines(m.path, m.done)),
          ...(sub === 'plan' ? [] : await brokenLines(db, model, physical)),
          ...emptyLines(stillEmpty(empty, moved), dir),
          ...stoppedLines(stopped, dir),
          ...strandedLines(stranded),
          countLine(plan, sub === 'plan' ? 'planned' : 'applied'),
        ].join('\n'),
        stderr: '',
      };
    }
    if (sub === 'plan') {
      const plan = await planMigration(db, physical, opts);
      const search = await planSearchIndexes(db, model, physical);
      const lines = [
        ...planLines(plan, parsed.values.sql === true),
        ...lostLines(await countLost(db, physical)),
        ...searchIndexText({ created: search.create.map((w) => w.object), dropped: search.drop }),
        ...(await brokenLines(db, model, physical)),
        ...emptyLines(await countEmpty(db, model, physical), dir),
        ...stoppedLines(await stoppedRules(db, model, physical), dir),
        ...strandedLines(await strandedSaved(db, model, physical)),
        // A table that is not there yet has nothing that waited.
        ...(planText(plan).length ||
        plan.refused.length ||
        (await platformSchemaVersion(db)) !== PLATFORM_SCHEMA_VERSION
          ? []
          : await lateLines(db, model, dir, new Date())),
        countLine(plan, 'planned'),
      ];
      return { code: plan.refused.length ? 1 : 0, stdout: lines.join('\n'), stderr: '' };
    }
    // Asked before: afterwards nothing tells that a default is new.
    const empty = await countEmpty(db, model, physical);
    const lost = lostLines(await countLost(db, physical));
    const stopped = await stoppedRules(db, model, physical);
    const plan = await applyMigration(db, physical, { ...opts, model });
    return {
      code: 0,
      stdout: [
        ...planText(plan),
        ...lost,
        ...(plan.search ? searchIndexText(plan.search) : []),
        ...(await brokenLines(db, model, physical)),
        ...emptyLines(empty, dir),
        ...stoppedLines(stopped, dir),
        ...strandedLines(await strandedSaved(db, model, physical)),
        ...strayLines(
          (await findStrays(db, model, { fields: false })).filter((s) => s.now),
          dir,
        ),
        ...(await unnumbered(db, model, dir)),
        ...(await lateLines(db, model, dir, new Date())),
        countLine(plan, 'applied'),
      ].join('\n'),
      stderr: '',
    };
  } catch (e) {
    if (!(e instanceof MigrationError)) throw e;
    const lines = e.issues.map(formatMigrationIssue);
    if (e.issues.some((i) => i.code === 'MG001' || i.code === 'MG002'))
      lines.push(...lostLines(await countLost(db, physical)));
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

/** `old=new`, or `=new` for those that are empty: the new one is a value of the spec, an old one any text. */
const pairOf = (m: string): { from: string; to: string } =>
  m.startsWith('=')
    ? { from: '', to: m.slice(1) }
    : { from: m.slice(0, m.lastIndexOf('=')), to: m.slice(m.lastIndexOf('=') + 1) };

/** `field=value` of `--set`; a text says what is wrong. */
function setOf(set: readonly string[]): Record<string, string> | string {
  const out: Record<string, string> = {};
  for (const s of set) {
    const m = /^(\w+)=([^]+)$/.exec(s);
    if (!m) return `--set takes <field>=<value>, not '${s}'`;
    out[m[1]!] = m[2]!;
  }
  return out;
}

/** What `--move` and `--fill` ask, field by field; a text says what is wrong. */
function changesOf(move: readonly string[], fill: readonly string[]): FieldMoves[] | string {
  const out = new Map<string, FieldMoves['moves']>();
  const add = (path: string, m: FieldMoves['moves'][number]) =>
    out.set(path, [...(out.get(path) ?? []), m]);
  for (const s of move) {
    const m = /^(\w+(?:\.\w+)+):([^=]+=[^=,]+)(?:,((?:\w+=[^,]+,?)+))?$/.exec(s);
    const set = m?.[3] === undefined ? undefined : setOf(m[3].split(','));
    if (!m || typeof set === 'string')
      return `--move takes <object>.<field>:<old>=<new>[,<field>=<value>], not '${s}'; each old value has a --move of its own`;
    add(m[1]!, { ...pairOf(m[2]!), ...(set ? { set } : {}) });
  }
  for (const s of fill) {
    const m = /^(\w+(?:\.\w+)+)=([^]+)$/.exec(s);
    if (!m) return `--fill takes <object>.<field>=<value>, not '${s}'`;
    add(m[1]!, { from: '', to: m[2]! });
  }
  return [...out].map(([path, moves]) => ({ path, moves }));
}

/** What is empty after the moves: those that were filled, or set beside a move, are not. */
const stillEmpty = (
  found: readonly EmptyValues[],
  moved: readonly { path: string; done: MovedValues[] }[],
): EmptyValues[] =>
  found
    .filter((e) => !moved.some((m) => m.path === e.path && m.done.some((d) => !d.from)))
    .map((e) => {
      const set = moved
        .flatMap((m) => m.done.map((d) => ({ ...d, object: m.path.split('.')[0]! })))
        .filter((d) => Object.keys(d.set ?? {}).some((f) => `${d.object}.${f}` === e.path));
      return { ...e, count: e.count - set.reduce((n, d) => n + d.count, 0) };
    })
    .filter((e) => e.count > 0);

const movedLines = (path: string, done: readonly MovedValues[]): string[] =>
  done.map(
    (m) =>
      `${path}: ${m.count} record${m.count === 1 ? '' : 's'} ${m.from ? `'${m.from}' -> '${m.to}'` : `empty -> '${m.to}'`}` +
      Object.entries(m.set ?? {})
        .map(([f, v]) => `, ${f} '${v}'`)
        .join('') +
      (m.deleted ? ` (${m.deleted} deleted)` : ''),
  );

/** Who does it, for the history: it is of all organisations, so no membership is asked for. */
async function userOf(db: Db, email: string): Promise<string | undefined> {
  const user = await createPlatform(db).findUserByEmail(email);
  return user?.active ? user.id : undefined;
}

/** What a column or table that goes takes along. */
const lostLines = (found: readonly LostValues[]): string[] =>
  found.map((l) =>
    l.path.includes('.')
      ? `! ${l.path}: ${l.count} record${l.count === 1 ? ' has' : 's have'} a value there, and it goes with the column`
      : `! ${l.path}: ${l.count} record${l.count === 1 ? ' goes' : 's go'} with the table`,
  );

/** Records a new default does not reach, or that `=false` does not find. */
export function emptyLines(found: readonly EmptyValues[], dir: string): string[] {
  return found.map((e) => {
    const value = e.value ?? '<value>';
    const arg = /^[\w.:-]+$/.test(value) ? `=${value}` : `'=${value.replaceAll("'", "'\\''")}'`;
    const n = `${e.count} record${e.count === 1 ? ' is' : 's are'} empty`;
    const why =
      e.why === 'default' ? 'the default is for new ones' : 'a filter by =false does not find them';
    const more = e.preset ? '' : '; default: false keeps new ones from it';
    return `! ${e.path}: ${n}, ${why}; specdesk db move ${dir} ${e.path} ${arg} --user <email> fills them${more}`;
  });
}

/** What stands under names the spec does not have; of an object that has gone it is right so. */
const strayLines = (strays: readonly Stray[], dir: string): string[] =>
  strays.map((s) =>
    s.field === undefined
      ? `! ${s.object}: ${s.rows} row${s.rows === 1 ? '' : 's'} of history, comments and settings` +
        (s.now === undefined
          ? ', of no object of today'
          : `, of records of ${s.now}; specdesk db names ${dir} --give ${s.object}=${s.now} gives them back`)
      : `! ${s.object}.${s.field}: ${s.rows} entr${s.rows === 1 ? 'y' : 'ies'} of the history, of no field of today`,
  );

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
    ...(await countUnasked(db, model, schema)).map(
      (u) =>
        `! ${u.object}.${u.field}: ${u.count} record${u.count === 1 ? ' is' : 's are'} empty and the form requires it there (require_if), e.g. ${u.example}; kept, and asked for at the next save in the form`,
    ),
  ];
}

/** Rules an admin turned on that go by another text now: they stop until somebody reads it. */
export function stoppedLines(found: readonly StoppedRule[], dir?: string): string[] {
  return found.map((r) => {
    const mail = r.kind === 'email';
    const at = mail ? `${r.object}.${r.name!}` : r.object;
    const where = `it was on in ${r.tenants} organisation${r.tenants === 1 ? '' : 's'}`;
    const what = `! ${mail ? 'email' : 'keeping time of'} ${at}: ${where} and stops`;
    return r.gone
      ? `${what}: the spec does not have it any more`
      : `${what}: its text changed; read it and turn it on again: ` +
          (dir === undefined
            ? `/admin/${mail ? 'emails' : 'personal'}`
            : `specdesk admin ${mail ? 'emails' : 'keeping'} ${dir} on ${at} --user <admin>`);
  });
}

const short = (s: string) => (s.length > 80 ? `${s.slice(0, 77)}...` : s);
/** Saved lists with a condition the spec does not have: they open without it. */
export function strandedLines(found: readonly StrandedSaved[]): string[] {
  const some = (n: number, one: string, many = `${one}s`) =>
    n ? [`${n} ${n === 1 ? one : many}`] : [];
  return found.map((r) => {
    const what = [
      ...some(r.lists, 'saved list'),
      ...some(r.mails, 'report email'),
      ...some(r.calendars, 'calendar address', 'calendar addresses'),
    ].join(', ');
    return `! ${r.object}: ${what} ask for ${short(oneLine(r.condition))}, which the spec does not have; they show more without it and say so`;
  });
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
