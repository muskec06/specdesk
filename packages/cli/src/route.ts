// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `specdesk route` (D-421): asks or calls a route of the app as one person: over sample data, over a
 * database, or at a server with an API key. What one writes is tried and taken back without --apply.
 */
import { parseArgs } from 'node:util';
import {
  createPgDb,
  createPgliteDb,
  createPlatform,
  createRecordService,
  DataError,
  ensurePlatformSchema,
  loadHooks,
  loadRoutes,
  RouteFault,
  runRoute,
  SAMPLE_NOW,
  type Ctx,
  type Db,
  type Notifier,
} from '@specdesk/core';
import { toHttp } from '@specdesk/server';
import { formatDiagnostic, loadSpecDir, type Field, type RouteDef } from '@specdesk/spec';
import { asObject, createHttpSource, SourceError } from '@specdesk/ui/node';
import { actingUser, behindSpec } from './acting-user.js';
import type { CliResult } from './index.js';
import { asMeant } from './option-labels.js';
import { sampleDb } from './render.js';
import { parseAt, platformFits, saidAt, trial } from './trial.js';

export const ROUTE_USAGE = [
  'usage: specdesk route <dir> [<name>] [--values <json>] [--as <role>] [--json]',
  '  without a name: the routes of the app, who may call them, what they take and give',
  '  over sample data, or as a user: --user <email> with --pglite <path> or DATABASE_URL [--tenant <id>]',
  '  or at a running server: --server <url>, with an API key in SPECDESK_TOKEN',
  '  a route with method: post is tried and taken back; --apply keeps what it wrote (always needed with --server)',
  '  --at <2026-10-05T07:00>: as if it were then (with --apply: --pglite only)',
  '  --json: the whole answer; without it at most 20 rows, one a line',
].join('\n');

const ROWS = 20;
const usage = (message: string): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `route: ${message}\n${ROUTE_USAGE}`,
});
const fail = (line: string): CliResult => ({ code: 1, stdout: '', stderr: line });

const fieldText = (f: Field): string =>
  `${f.name}${f.required ? '!' : ''}: ${f.options ? f.options.map((x) => x.value).join('|') : f.type}${f.to ? ` ${f.to}` : ''}${f.default === undefined ? '' : ` = ${JSON.stringify(f.default)}`}`;
const listed = (r: RouteDef): string[] => [
  `${r.name}  ${r.method}  ${r.roles.join(', ')}${r.description ? `  ${r.description}` : ''}`,
  `  takes ${r.takes.map(fieldText).join(', ') || 'nothing'}`,
  `  gives ${r.many ? 'rows of ' : ''}${r.gives.map(fieldText).join(', ') || 'nothing'}`,
];

/** The answer: whole as JSON, else a line for each row. */
function told(route: RouteDef, given: unknown, whole: boolean): string[] {
  if (whole) return [JSON.stringify(given, null, 2)];
  if (!Array.isArray(given)) return [`${route.name}: ${JSON.stringify(given)}`];
  const more = given.length - ROWS;
  return [
    `${route.name}: ${given.length} row${given.length === 1 ? '' : 's'}`,
    ...given.slice(0, ROWS).map((r) => JSON.stringify(r)),
    ...(more > 0 ? [`... ${more} more (--json has all)`] : []),
  ];
}

/** Where in the files of the app a mistake of the function stands. */
const lineOf = (e: unknown): string | undefined =>
  /\/(hooks\/\w+\.ts)(?:\?[^:]*)?:(\d+)/
    .exec((e instanceof Error && e.stack) || '')
    ?.slice(1, 3)
    .join(':');

/** What was refused, as the API says it; a mistake of the function with what it says and where. */
function refusedBy(e: unknown): CliResult {
  if (e instanceof RouteFault) {
    const at = lineOf(e.cause);
    return fail(`${e.route} AP501 ${e.message}${at ? `\n  at ${at}` : ''}`);
  }
  const errors = e instanceof SourceError ? e.issues : undefined;
  const http = errors ? undefined : toHttp(e);
  if (http && http.status >= 500) throw e;
  return fail(
    (errors ?? http!.errors)
      .map((i) => `${i.target} ${i.code} ${i.message}${i.hint ? `\n  hint: ${i.hint}` : ''}`)
      .join('\n'),
  );
}

export async function routeCommand(
  args: readonly string[],
  env: Record<string, string | undefined> = process.env,
): Promise<CliResult> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        values: { type: 'string' },
        as: { type: 'string' },
        user: { type: 'string' },
        tenant: { type: 'string' },
        pglite: { type: 'string' },
        server: { type: 'string' },
        at: { type: 'string' },
        apply: { type: 'boolean' },
        json: { type: 'boolean' },
      },
    });
  } catch (e) {
    return usage((e as Error).message.split('\n')[0]!);
  }
  const { values: v, positionals } = parsed;
  const [dir, name, ...extra] = positionals;
  if (dir === undefined || extra.length) return usage('needs <dir> and the name of a route');
  const { model, diagnostics } = await loadSpecDir(dir);
  if (!model) {
    const lines = diagnostics.map(formatDiagnostic);
    lines.push(`spec has ${diagnostics.length} error(s); run specdesk check`);
    return { code: 1, stdout: lines.join('\n'), stderr: '' };
  }
  const all = model.app.routes ?? [];
  if (name === undefined)
    return {
      code: 0,
      stdout: all.flatMap(listed).join('\n') || `${model.app.name}: no routes`,
      stderr: '',
    };
  const route = all.find((r) => r.name === name);
  if (!route)
    return usage(`no route '${name}'; routes: ${all.map((r) => r.name).join(', ') || '(none)'}`);
  const writes = route.method === 'post';
  const url = env['DATABASE_URL'];
  if (v.server !== undefined) {
    if (!/^https?:\/\/[^/]/.test(v.server)) return usage(`'${v.server}' is not an address`);
    if (!env['SPECDESK_TOKEN']) return usage('--server needs an API key in SPECDESK_TOKEN');
    if (v.user ?? v.tenant ?? v.pglite ?? v.as ?? v.at)
      return usage('the server knows the user by the key, and has the database and the clock');
    if (writes && !v.apply)
      return usage(`${name} writes, and a server takes nothing back: pass --apply`);
  } else if (v.user === undefined) {
    if (v.pglite ?? v.tenant) return usage('pass --user <email>: the route is called as that user');
    if (v.apply) return usage('sample data keeps nothing: --apply goes with --user or --server');
    if (v.as !== undefined && !model.app.roles.includes(v.as))
      return usage(`no role '${v.as}'; roles: ${model.app.roles.join(', ')}`);
  } else if (v.as !== undefined) return usage('--as goes with sample data; a user has their roles');
  else if (v.pglite === undefined && !url)
    return usage('no database: pass --pglite <path> or set DATABASE_URL');
  else if (v.at !== undefined && v.apply && v.pglite === undefined)
    return usage('--at with --apply is for a database of its own: --pglite <path>');
  if (!writes && v.apply) return usage(`${name} only reads: there is nothing to keep`);
  let values: Record<string, unknown> = {};
  if (v.values !== undefined) {
    try {
      const x: unknown = JSON.parse(v.values);
      if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new Error();
      values = x as Record<string, unknown>;
    } catch {
      return usage(`--values takes an object in JSON: '{"hall":"north"}'`);
    }
  }
  const zone = model.app.timezone;
  const at = v.at === undefined ? undefined : parseAt(v.at, zone);
  if (v.at !== undefined && !at)
    return usage(`--at takes a time like 2026-10-05T07:00, not '${v.at}'`);
  const ok = (lines: string[]): CliResult => ({ code: 0, stdout: lines.join('\n'), stderr: '' });
  let db: Db | undefined;
  try {
    values = asMeant(asObject(route, 'takes'), values, zone, model.app.currency);
    if (v.server !== undefined) {
      const baseUrl = `${v.server.replace(/\/+$/, '')}/api/v1`;
      const source = createHttpSource({ baseUrl, token: env['SPECDESK_TOKEN']! });
      return ok(told(route, await source.route!(route, values), v.json ?? false));
    }
    let ctx: Ctx;
    let clock = at;
    if (v.user === undefined) {
      ({ db, ctx } = await sampleDb(model));
      ctx = { ...ctx, roles: v.as === undefined ? model.app.roles : [v.as] };
      clock ??= SAMPLE_NOW;
    } else {
      db = v.pglite !== undefined ? await createPgliteDb(v.pglite) : createPgDb(url!);
      const old = v.apply ? undefined : await platformFits(db);
      if (old) return fail(old);
      if (v.apply) await ensurePlatformSchema(db);
      const who = await actingUser(createPlatform(db), v.user, v.tenant);
      if (typeof who === 'string') return fail(who);
      const behind = await behindSpec(db, model, dir);
      if (behind) return fail(behind);
      ctx = who;
    }
    const roles = ctx.roles ?? [];
    if (!route.roles.some((r) => roles.includes(r)))
      throw new DataError(name, 'PE001', `${roles.join(', ') || 'no role'} cannot call ${name}`, {
        hint: `allowed roles: ${route.roles.join(', ')}`,
      });
    const fn = (await loadRoutes(dir, model)).get(name)!;
    const hooks = await loadHooks(dir, model);
    const time = clock ? { clock: () => clock } : {};
    const call = (on: Db, notifier?: Notifier) =>
      runRoute({
        db: on,
        model,
        route,
        fn,
        ctx: { ...ctx, roles },
        raw: values,
        records: (tx) =>
          createRecordService(tx, model, { hooks, ...(notifier ? { notifier } : {}), ...time }),
        ...(notifier ? { notifier } : {}),
        ...time,
      });
    if (!writes || v.apply) return ok(told(route, await call(db), v.json ?? false));
    const { value, lines } = await trial(db, model, dir, call, env['PUBLIC_URL']);
    const answer = told(route, value, v.json ?? false);
    if (v.json) return ok(answer);
    return ok([
      ...answer,
      `tried and taken back${v.user === undefined ? ', on sample data' : ''}${at ? `, as of ${saidAt(at, zone)}` : ''}:`,
      ...lines,
    ]);
  } catch (e) {
    return refusedBy(e);
  } finally {
    await db?.close();
  }
}
