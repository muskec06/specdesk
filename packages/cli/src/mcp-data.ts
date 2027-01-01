// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * MCP database and data tools (faz-6/02b, D-084): db_plan, db_apply and `data`. Records go
 * through the record service with the app's hooks, as a real user, so permissions apply.
 */
import { existsSync, readFileSync } from 'node:fs';
import { objectHint } from './object-hint.js';
import { behindSpec } from './acting-user.js';
import { noticeWords } from './notice-words.js';
import { basename } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  createPgDb,
  createPgliteDb,
  createPlatform,
  createRecordService,
  createComments,
  createProposals,
  createNotifier,
  emailChannel,
  inAppChannel,
  DataError,
  PlatformError,
  PLATFORM_CODES,
  formatImport,
  importFile,
  HookFailure,
  ensurePlatformSchema,
  loadHooks,
  parseQuery,
  searchApp,
  type QueryIssue,
  type SearchGroup,
  ValidationError,
  isUuid,
  type Ctx,
  type Db,
} from '@specdesk/core';
import {
  decText,
  loadSpecDir,
  modelFor,
  placesOf,
  toDec,
  type Field,
  type SpecModel,
} from '@specdesk/spec';
import { z } from 'zod';
import type { CliResult } from './index.js';
import { sheetIn } from './scaffold-sheet.js';
import { toolText } from './mcp-write.js';
import { trial } from './trial.js';

/** The user the tools act as when the server starts with --pglite and no --user. */
export const DEV_USER = 'agent@example.com';

export interface DataOptions {
  dir: string;
  pglite?: string;
  user?: string;
  /** Allow db_apply on PostgreSQL (DATABASE_URL); PGlite is always allowed. */
  allowApply?: boolean;
  /** The --pglite database holds real data: changes become proposals (faz-15/05b). */
  agent?: boolean;
}

type Run = (argv: readonly string[]) => Promise<CliResult>;

const fail = (message: string, hint: string): CliResult => ({
  code: 1,
  stdout: '',
  stderr: `mcp ${message}\n  hint: ${hint}`,
});
const ok = (stdout: string): CliResult => ({ code: 0, stdout, stderr: '' });

function dbArgs(opts: DataOptions, env: Record<string, string | undefined>): string[] | CliResult {
  if (opts.pglite) return ['--pglite', opts.pglite];
  if (env['DATABASE_URL']) return [];
  return fail('no database', 'start specdesk mcp with --pglite <path> (or set DATABASE_URL)');
}

/**
 * A passing check result plus `database: N changes pending; call db_apply` when the PGlite
 * database is behind the spec (faz-11/04: several models edited the spec and never migrated).
 */
export function pendingNote(opts: DataOptions, run: Run) {
  return async (r: CliResult): Promise<CliResult> => {
    if (r.code || !opts.pglite) return r;
    const plan = await run(['db', 'plan', opts.dir, '--pglite', opts.pglite]);
    const last = plan.stdout.trim().split('\n').pop() ?? '';
    if (plan.code || !last || last === 'no changes') return r;
    const n = /^(\d+) changes? planned/.exec(last)?.[1] ?? 'some';
    return { ...r, stdout: `${r.stdout}\ndatabase: ${n} change(s) pending; call db_apply` };
  };
}

/** Creates the dev tenant and user (all app roles) on a PGlite database without --user. */
async function ensureDevUser(db: Db, model: SpecModel): Promise<string> {
  await ensurePlatformSchema(db);
  const pf = createPlatform(db);
  const user =
    (await pf.findUserByEmail(DEV_USER)) ??
    (await pf.createUser({ email: DEV_USER, full_name: 'Agent' }));
  const tenant = (await pf.tenantsOf(user.id))[0] ?? (await pf.createTenant('Dev'));
  await pf.addMember(tenant.id, user.id, model.app.roles);
  return `${DEV_USER} acts with roles ${model.app.roles.join(', ')}`;
}

/** Value as short text: numbers and strings as is, lists and maps as JSON. */
const show = (v: unknown): string =>
  typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v);

function fieldsLine(fields: readonly Field[], doc: Record<string, unknown>): string {
  return fields
    .filter((f) => f.type !== 'table' && doc[f.name] !== null && doc[f.name] !== undefined)
    .map((f) => {
      const places = placesOf(f);
      const d = places === undefined ? undefined : toDec(doc[f.name]);
      return `${f.name}=${d ? decText(d, places) : show(doc[f.name])}`;
    })
    .join(' ');
}

/** `<id> v<version> field=value ...`, then table rows indented. */
export function recordText(model: SpecModel, object: string, doc: Record<string, unknown>): string {
  const o = model.objects.find((x) => x.name === object)!;
  const head = [
    doc['id'],
    `v${show(doc['version'])}`,
    doc['record_name'] === doc['id'] ? '' : show(doc['record_name'] ?? ''),
  ]
    .filter((x) => x !== '')
    .join(' ');
  const lines = [`${head} ${fieldsLine(o.fields, doc)}`.trim()];
  for (const t of o.fields.filter((f) => f.type === 'table')) {
    const rows = Array.isArray(doc[t.name]) ? (doc[t.name] as Record<string, unknown>[]) : [];
    // Whoever does not see all of a row sends its id back, or what they do not see is lost.
    const ids = t.fields?.some(
      (c) => c.read ?? c.write ?? (c.readonly && c.computed === undefined && c.fetch === undefined),
    );
    rows.forEach((r, i) =>
      lines.push(
        `  ${t.name}[${i}] ${ids ? `id=${show(r['id'])} ` : ''}${fieldsLine(t.fields ?? [], r)}`,
      ),
    );
  }
  return lines.join('\n');
}

function errorText(e: unknown): CliResult {
  if (e instanceof ValidationError)
    return {
      code: 1,
      stdout: e.issues.map((i) => `${i.target} ${i.code} ${i.message}`).join('\n'),
      stderr: '',
    };
  if (e instanceof HookFailure) return { code: 1, stdout: e.message, stderr: '' };
  if (e instanceof DataError)
    return { code: 1, stdout: `${e.message}\n  hint: ${e.hint}`, stderr: '' };
  if (e instanceof PlatformError)
    return {
      code: 1,
      stdout: `${e.message}\n  hint: ${PLATFORM_CODES[e.code].hint}`,
      stderr: '',
    };
  const first = (e instanceof Error ? e.message : String(e)).split('\n')[0]!;
  return fail(first, 'a server-side error; fix the hook or spec it names');
}

export function registerDataTools(
  server: McpServer,
  opts: DataOptions,
  run: Run,
  env: Record<string, string | undefined> = process.env,
): void {
  const text = (r: CliResult) => toolText(r, opts.dir);
  const migrate = async (sub: 'plan' | 'apply', destructive: boolean): Promise<CliResult> => {
    const where = dbArgs(opts, env);
    if (!Array.isArray(where)) return where;
    if (sub === 'apply' && !opts.pglite && !opts.allowApply)
      return fail('db_apply on PostgreSQL is off', 'start specdesk mcp with --allow-apply');
    const r = await run([
      'db',
      sub,
      opts.dir,
      ...where,
      ...(destructive ? ['--allow-destructive'] : []),
    ]);
    if (sub !== 'apply' || r.code || !opts.pglite || opts.user) return r;
    const { model } = await loadSpecDir(opts.dir);
    const db = await createPgliteDb(opts.pglite);
    try {
      return { ...r, stdout: `${r.stdout}\n${await ensureDevUser(db, model!)}` };
    } finally {
      await db.close();
    }
  };

  server.registerTool(
    'db_plan',
    {
      description: 'Plan of db_apply.',
      inputSchema: { allow_destructive: z.boolean().optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ allow_destructive }) => text(await migrate('plan', allow_destructive ?? false)),
  );
  server.registerTool(
    'db_apply',
    {
      description: 'Migrate the database to the spec.',
      inputSchema: { allow_destructive: z.boolean().optional() },
    },
    async ({ allow_destructive }) => text(await migrate('apply', allow_destructive ?? false)),
  );
  server.registerTool(
    'data',
    {
      description:
        'As user or as=<role>: list (query a=b&sort=-x&q=words; object *: all; user), get, insert, update (+version), transition, amend (copy), comment (values.body), import (csv/file), send (to, subject, text); id/key; real DB: proposals (+reason).',
      inputSchema: {
        op: z.enum([
          'list',
          'get',
          'insert',
          'update',
          'transition',
          'amend',
          'comment',
          'import',
          'send',
        ]),
        object: z.string(),
        id: z.string().optional(),
        query: z.string().optional(),
        values: z.object({}).catchall(z.unknown()).optional(),
        name: z.string().optional(),
        version: z.number().optional(),
        csv: z.string().optional(),
        upsert: z.string().optional(),
        dry_run: z.boolean().optional(),
        reason: z.string().optional(),
        as: z.string().optional(),
      },
    },
    async (a) => text(await dataCall(opts, env, a).catch(errorText)),
  );
}

interface DataArgs {
  op: 'list' | 'get' | 'insert' | 'update' | 'transition' | 'amend' | 'comment' | 'import' | 'send';
  object: string;
  id?: string | undefined;
  query?: string | undefined;
  values?: Record<string, unknown> | undefined;
  name?: string | undefined;
  version?: number | undefined;
  csv?: string | undefined;
  upsert?: string | undefined;
  dry_run?: boolean | undefined;
  reason?: string | undefined;
  /** Acts with this role only; never where the data is real (faz-20/03, D-176). */
  as?: string | undefined;
}

/** `data list` over `object: *`: per object its total, then one line per hit. */
function searchText(model: SpecModel, r: SearchGroup[] | QueryIssue[]): CliResult {
  if (r.length && 'code' in r[0]!)
    return {
      code: 1,
      stdout: (r as QueryIssue[]).map((i) => `${i.target} ${i.code} ${i.message}`).join('\n'),
      stderr: '',
    };
  const groups = r as SearchGroup[];
  if (!groups.length) return ok('no matches (query q=<words> searches every object)');
  return ok(
    groups
      .flatMap((g) => [
        `${g.object}: ${g.total} total`,
        ...g.hits.map(
          (h) =>
            `  ${h.id} ${h.record_name === h.id ? '' : `${h.record_name} `}${h.title}${h.match ? ` (${h.match.field}: ${h.match.text})` : ''}`,
        ),
      ])
      .join('\n'),
  );
}

async function dataCall(
  opts: DataOptions,
  env: Record<string, string | undefined>,
  a: DataArgs,
): Promise<CliResult> {
  const { model, diagnostics } = await loadSpecDir(opts.dir);
  if (!model) return fail(`spec has ${diagnostics.length} error(s)`, 'call check');
  // `object: *` with `q=` searches every object (faz-16/02).
  const all = a.object === '*';
  if (all && a.op !== 'list') return fail('object * works with list only', 'list, query q=<words>');
  // Links to `user` need an id: the app's users can be listed (faz-17/04c1).
  const users = a.object === 'user' && !model.objects.some((x) => x.name === 'user');
  if (users && a.op !== 'list')
    return fail('object user works with list only', 'specdesk admin adds users');
  const o = all || users ? model.objects[0] : model.objects.find((x) => x.name === a.object);
  if (!o) return fail(`unknown object '${a.object}'`, objectHint(model, a.object));
  // Said out loud, or the write would be a real one (faz-20/06).
  const TRIED = ['insert', 'update', 'transition', 'import'];
  if (a.dry_run && !TRIED.includes(a.op))
    return fail(`dry_run works with ${TRIED.join(', ')}; nothing done`, `leave it out to ${a.op}`);
  if (a.op === 'import' && !a.csv)
    return fail('import needs csv', 'header row, then one row per record');
  if (a.op !== 'list' && a.op !== 'insert' && a.op !== 'import' && !a.id)
    return fail(`${a.op} needs id`, 'list to find ids');
  if (a.version !== undefined && !Number.isInteger(a.version))
    return fail('version must be a whole number', 'the v<n> of get or list');
  if (a.op === 'update' && a.version === undefined)
    return fail(`${a.op} needs version`, 'the v<n> of get or list');
  if (a.op === 'transition' && !a.name)
    return fail('transition needs name', 'objects shows transitions');
  if (!opts.pglite && !env['DATABASE_URL'])
    return fail('no database', 'start specdesk mcp with --pglite <path> (or set DATABASE_URL)');
  // Agents read real data and change only their own PGlite database (faz-15/00, D-176);
  // on a real one a change is stored as a proposal a person approves (faz-15/05a).
  const propose = (!opts.pglite || opts.agent === true) && a.op !== 'list' && a.op !== 'get';
  if (a.op === 'send' && !propose)
    return fail('data send only proposes an email, on a real database', 'a person sends it');
  if (propose && a.op === 'import')
    return fail('data import is off on a real database', 'propose records one by one');
  if (propose && a.dry_run)
    return fail(
      'dry_run works on a database of your own; nothing done',
      'leave it out: a proposal changes nothing until a person approves it',
    );
  if (propose && !a.reason?.trim())
    return fail(`data ${a.op} on a real database needs reason`, 'say why; a person approves it');

  if (a.as !== undefined) {
    if (!opts.pglite || opts.agent)
      return fail('data as works only on a database without real data', 'leave out as');
    if (!model.app.roles.includes(a.as))
      return fail(`unknown role '${a.as}'`, `roles: ${model.app.roles.join(', ')}`);
  }

  const db = opts.pglite ? await createPgliteDb(opts.pglite) : createPgDb(env['DATABASE_URL']!);
  try {
    await ensurePlatformSchema(db);
    const pf = createPlatform(db);
    const email = opts.user ?? DEV_USER;
    const user = await pf.findUserByEmail(email);
    const tenant = user ? (await pf.tenantsOf(user.id))[0] : undefined;
    if (!user || !tenant)
      return fail(
        `no user '${email}' with a tenant`,
        opts.user ? 'create it with specdesk admin' : 'call db_apply first',
      );
    const ctx: Ctx = {
      tenantId: tenant.id,
      userId: user.id,
      roles: a.as === undefined ? tenant.roles : [a.as],
      ...(propose ? { agent: true } : {}),
    };
    if (users) {
      const list = await pf.membersOf(tenant.id);
      const line = (u: (typeof list)[number]) => `${u.id} ${u.email} ${u.full_name ?? ''}`.trim();
      return ok([`${list.length} total`, ...list.map(line)].join('\n'));
    }
    if (!propose && a.op !== 'list' && a.op !== 'get' && (await behindSpec(db, model, opts.dir)))
      return fail('the database is behind the spec; nothing written', 'call db_apply');
    const hooks = await loadHooks(opts.dir, model, { fresh: true });
    const svc = createRecordService(db, model, { hooks });
    const one = (d: Record<string, unknown>) => ok(recordText(model, o.name, d));
    try {
      // A record name (SM-2026-0001) stands for the id (faz-10/03).
      if (a.id && !isUuid(a.id)) {
        const by = (field: string) =>
          svc.list(ctx, o.name, { filter: { [field]: a.id! }, limit: 2 });
        const title = o.title_field;
        let hit = await by('record_name');
        // ... and so does the title, as in the links of `insert`.
        if (!hit.rows.length && title) hit = await by(title);
        if (hit.rows.length !== 1)
          return fail(
            `${hit.rows.length ? 'several' : 'no'} ${o.name} '${a.id}'`,
            'give the id, the record name or the whole title from list',
          );
        a = { ...a, id: hit.rows[0]!.id };
      }
      if (propose) {
        const p = await createProposals(db, model, {
          records: (tx) => createRecordService(tx, model, { hooks }),
          comments: (tx) => createComments(tx, model),
          // By email too when this process has the mail settings of `serve`.
          notifier: createNotifier(
            process.env['SMTP_URL']
              ? [inAppChannel, emailChannel(noticeWords(model))]
              : [inAppChannel],
          ),
        }).propose(ctx, {
          object: o.name,
          operation: a.op as 'insert',
          reason: a.reason!,
          ...(a.id ? { id: a.id } : {}),
          ...(a.values ? { values: a.values } : {}),
          ...(a.name ? { transition: a.name } : {}),
          ...(a.version === undefined ? {} : { version: a.version }),
        });
        return ok(
          `proposal ${p.id} ${p.operation} ${o.name} open; a person approves or rejects it`,
        );
      }
      switch (a.op) {
        case 'list': {
          if (all)
            return searchText(
              model,
              await searchApp(svc, model, ctx, new URLSearchParams(a.query ?? '').get('q') ?? ''),
            );
          const q = parseQuery(
            o,
            new URLSearchParams(a.query ?? 'limit=20'),
            ctx,
            modelFor(model, ctx.roles).objects,
          );
          if (Array.isArray(q))
            return {
              code: 1,
              stdout: q.map((i) => `${i.target} ${i.code} ${i.message}`).join('\n'),
              stderr: '',
            };
          const r = await svc.list(ctx, o.name, { limit: 20, ...q });
          return ok(
            [`${r.total} total`, ...r.rows.map((d) => recordText(model, o.name, d))].join('\n'),
          );
        }
        case 'get': {
          const d = await svc.get(ctx, o.name, a.id!);
          return d ? one(d) : { code: 1, stdout: `${o.name} DA003 no record ${a.id}`, stderr: '' };
        }
        case 'insert':
        case 'update':
        case 'transition': {
          const write = (at: typeof svc) =>
            a.op === 'insert'
              ? at.insert(ctx, o.name, a.values ?? {})
              : a.op === 'update'
                ? at.update(ctx, o.name, a.id!, { ...a.values, version: a.version! })
                : at.transition(ctx, o.name, a.id!, a.name!, a.version, {
                    ...(a.values ? { values: a.values } : {}),
                  });
          if (!a.dry_run) return one(await write(svc));
          // As `specdesk data --dry-run`: done and taken back, with who would hear of it.
          const { value, lines } = await trial(db, model, opts.dir, (tx, notifier) =>
            write(createRecordService(tx, model, { hooks, notifier })),
          );
          return ok([recordText(model, o.name, value), ...lines].join('\n'));
        }
        case 'amend':
          return one(
            await svc.amend(ctx, o.name, a.id!, a.version, {
              ...(a.values ? { values: a.values } : {}),
            }),
          );
        case 'comment': {
          const c = await createComments(db, model).add(ctx, o.name, a.id!, a.values?.['body']);
          return ok(`comment ${c.id} on ${o.name} ${a.id!}`);
        }
        case 'send':
          return fail('data send only proposes an email', 'a person sends it');
        case 'import': {
          // One line that ends like a file is one; rows need a header and a line below it.
          const named = /^[^\n]+\.(csv|xlsx)$/i.test(a.csv!.trim());
          const path = named ? sheetIn(opts.dir, a.csv!.trim()) : undefined;
          if (typeof path === 'object') return path;
          if (path !== undefined && !existsSync(path))
            return fail(`no file '${a.csv!.trim()}'`, 'a path in the folder of the app');
          const file = path === undefined ? 'csv' : basename(path);
          const r = await importFile(
            db,
            model,
            (tx) => createRecordService(tx, model, { hooks }),
            ctx,
            o.name,
            path === undefined ? a.csv! : readFileSync(path),
            { dryRun: a.dry_run ?? false, file, ...(a.upsert ? { key: a.upsert } : {}) },
          );
          return { code: r.ok ? 0 : 1, stdout: formatImport(r, file), stderr: '' };
        }
      }
    } catch (e) {
      return errorText(e);
    }
  } finally {
    await db.close();
  }
}
