// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What a person looks at every day, set up by command (faz-43/03b): saved lists, reports by email
 * and calendar addresses. Each belongs to the person of `--user` and is checked with their rights.
 */
import { parseArgs } from 'node:util';
import {
  createCalendarFeeds,
  createPgDb,
  createPgliteDb,
  createPlatform,
  createRecordService,
  createReportMails,
  createSavedFilters,
  DataError,
  dayOf,
  ensurePlatformSchema,
  formatQueryIssue,
  parseQuery,
  PlatformError,
  REPORT_EVERY,
  REPORT_FORMATS,
  runReport,
  type Ctx,
  type Db,
  type ReportEvery,
  type ReportFormat,
  type SavedFilter,
} from '@specdesk/core';
import {
  can,
  formatDiagnostic,
  isDay,
  loadSpecDir,
  modelFor,
  type SpecModel,
} from '@specdesk/spec';
import { reportBuilder } from './report-mails.js';
import { actingUser } from './acting-user.js';
import { oneLine, plainLines } from './email-text.js';
import type { CliResult } from './index.js';
import { objectHint } from './object-hint.js';
import { rolesOf } from './notice-words.js';

export const SAVED_USAGE = [
  '       specdesk data saved <dir> [<address>] --user <email> [--pglite <path>]   (without an address: what the person has)',
  '         "/<object>?<filter>" --name <text> [--shared] [--default] [--columns a,b]   a saved list; the same name again changes it',
  '         "/<object>/views/<report>?<filter>" --every day|week|month [--attach xlsx|pdf] [--skip-empty]   the report by email',
  '         "/<object>/views/<calendar>?<filter>"   an address for other calendar programs, shown once',
  '         --show <id> [--at <day>]   a report email as on its next day, or another, with the numbers of today; --remove <id>',
];

const usage = (message: string): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `data: ${message}\nusage:\n${SAVED_USAGE.join('\n')}`,
});
const fail = (line: string): CliResult => ({ code: 1, stdout: '', stderr: line });
const done = (...lines: string[]): CliResult => ({
  code: 0,
  stdout: plainLines(lines.join('\n')),
  stderr: '',
});

/** As people write it: brackets stay brackets. */
const QUERY_MAX = 2000;

const asked = (address: string, query: string) =>
  `${address}${query ? `?${query.replaceAll('%5B', '[').replaceAll('%5D', ']')}` : ''}`;
const listLine = (f: SavedFilter): string => {
  const more = [
    ...(f.mine ? [] : ['of a colleague']),
    ...(f.shared ? ['shared'] : []),
    ...(f.default ? ['opens first'] : []),
    ...(f.columns ? [`columns ${f.columns.map((c) => c.field).join(', ')}`] : []),
    ...(f.gone ? [`gone: ${f.gone.join(', ')}`] : []),
  ];
  // A colleague chose the name.
  return `${f.id} list "${oneLine(f.name)}" ${asked(`/${f.object}`, f.query)}${more.length ? `  (${more.join('; ')})` : ''}`;
};

export async function savedCommand(
  args: readonly string[],
  env: Record<string, string | undefined>,
): Promise<CliResult> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        pglite: { type: 'string' },
        user: { type: 'string' },
        tenant: { type: 'string' },
        name: { type: 'string' },
        shared: { type: 'boolean' },
        default: { type: 'boolean' },
        columns: { type: 'string' },
        every: { type: 'string' },
        attach: { type: 'string' },
        'skip-empty': { type: 'boolean' },
        remove: { type: 'string' },
        show: { type: 'string' },
        at: { type: 'string' },
      },
    });
  } catch (e) {
    return usage((e as Error).message.split('\n')[0]!);
  }
  const v = parsed.values;
  const [dir, address, ...extra] = parsed.positionals;
  if (dir === undefined || extra.length)
    return usage('data saved needs an app directory and at most one address, in quotes');
  if (!v.user) return usage('pass --user <email>: what is saved belongs to that user');
  const at =
    address === undefined
      ? undefined
      : /^\/?([a-z][a-z0-9_]*)(?:\/views\/([a-z][a-z0-9_]*))?\/?(?:\?(.*))?$/.exec(address);
  if (at === null)
    return usage(`'${address!}' is no address like "/rent?status=open" or "/rent/views/arrears"`);
  const list = [v.name, v.shared, v.default, v.columns].some((x) => x !== undefined);
  const mail = [v.every, v.attach, v['skip-empty']].some((x) => x !== undefined);
  if ((v.remove ?? v.show) !== undefined && (at || list || mail || (v.remove && v.show)))
    return usage('--remove <id> and --show <id> go alone');
  if (v.at !== undefined && (v.show === undefined || !isDay(v.at)))
    return usage('--at <YYYY-MM-DD> goes with --show <id>');
  if (!at && (list || mail)) return usage('say the address first: "/<object>?<filter>"');
  if (at && at[2] === undefined && v.name === undefined) return usage('a saved list needs --name');
  if (at?.[2] === undefined ? mail : list)
    return usage(
      at?.[2] === undefined
        ? '--every, --attach and --skip-empty go with a report: "/<object>/views/<report>"'
        : '--name, --shared, --default and --columns go with a list: "/<object>?<filter>"; a report has its name and columns from the spec',
    );
  if (v.every !== undefined && !REPORT_EVERY.includes(v.every as ReportEvery))
    return usage(`--every is ${REPORT_EVERY.join(', ')}`);
  if (v.attach !== undefined && !REPORT_FORMATS.includes(v.attach as ReportFormat))
    return usage(`--attach is ${REPORT_FORMATS.join(' or ')}`);
  const url = env['DATABASE_URL'];
  if (v.pglite === undefined && !url)
    return usage('no database: pass --pglite <path> or set DATABASE_URL');

  const { model, diagnostics } = await loadSpecDir(dir);
  if (!model) {
    const lines = diagnostics.map(formatDiagnostic);
    lines.push(`spec has ${diagnostics.length} error(s); run specdesk check`);
    return { code: 1, stdout: lines.join('\n'), stderr: '' };
  }
  const db: Db = v.pglite !== undefined ? await createPgliteDb(v.pglite) : createPgDb(url!);
  try {
    await ensurePlatformSchema(db);
    const ctx = await actingUser(createPlatform(db), v.user, v.tenant);
    if (typeof ctx === 'string') return fail(ctx);
    if (v.show !== undefined) return await show(db, model, dir, ctx, v.show, v.at);
    if (v.remove !== undefined) return await remove(db, model, ctx, v.remove);
    if (!at) return await all(db, model, ctx);
    const [, object, view, query = ''] = at;
    // What the person may not read is not there for them, as on the screen.
    const seen = modelFor(model, ctx.roles);
    if (!seen.objects.some((o) => o.name === object))
      return fail(
        `${object} DA001 object '${object}' is not in the spec\n  hint: ${objectHint(seen, object!)}`,
      );
    if (view === undefined) {
      const lists = createSavedFilters(db, model);
      const was = (await lists.list(ctx, object!)).find((f) => f.mine && f.name === v.name!.trim());
      const columns = v.columns?.split(',').flatMap((c) => c.trim() || []);
      const given = {
        query,
        ...(v.shared === undefined ? {} : { shared: v.shared }),
        ...(columns ? { columns } : {}),
      };
      const kept = was
        ? await lists.update(ctx, was.id, given)
        : await lists.create(ctx, { object: object!, name: v.name!, ...given });
      const now = v.default
        ? await lists.setDefault(ctx, kept.id)
        : { ...kept, default: was?.default ?? false };
      return done(`${was ? 'changed' : 'saved'} ${listLine(now)}`);
    }
    return await ofView(db, model, seen, ctx, { object: object!, view, query }, v, env);
  } catch (e) {
    if (e instanceof DataError) return fail(e.format());
    if (e instanceof PlatformError) return fail(e.message);
    throw e;
  } finally {
    await db.close();
  }
}

async function all(db: Db, model: SpecModel, ctx: Ctx): Promise<CliResult> {
  const lists = createSavedFilters(db, model);
  const lines: string[] = [];
  for (const o of model.objects)
    if (can(o, ctx.roles, 'read')) lines.push(...(await lists.list(ctx, o.name)).map(listLine));
  for (const m of await createReportMails(db, model.app).list(ctx))
    lines.push(
      `${m.id} email every ${m.every} ${asked(`/${m.object}/views/${m.view}`, m.query)}${m.attach ? `, with ${m.format ?? 'xlsx'}` : ''}${m.skip_empty ? ', not when empty' : ''}; next ${new Date(m.next_run_at).toISOString()}${m.problem ? `; not sent: ${m.problem}` : ''}`,
    );
  for (const c of await createCalendarFeeds(db, model.app.name).list(ctx))
    lines.push(
      `${c.id} calendar ${asked(`/${c.object}/views/${c.view}`, c.query)}; ${c.last_read_at ? `last asked for ${new Date(c.last_read_at).toISOString()}` : 'nobody asked for it yet'}`,
    );
  return done(...(lines.length ? lines : ['nothing saved']));
}

/** The email of a report as on its next day, with the numbers of today. */
async function show(
  db: Db,
  model: SpecModel,
  dir: string,
  ctx: Ctx,
  id: string,
  day?: string,
): Promise<CliResult> {
  const m = (await createReportMails(db, model.app).list(ctx)).find((x) => x.id === id);
  if (!m)
    return fail(
      `${id} PL036 no report email of this person\n  hint: data saved <dir> --user <email> lists the ids`,
    );
  const built = await reportBuilder(db, () => model, dir)(
    ctx,
    m,
    ctx.lang ?? null,
    day === undefined ? dayOf(m, new Date()) : new Date(`${day}T12:00:00Z`),
    new Date(),
  );
  if ('problem' in built) return fail(`${m.object}.${m.view} not sent: ${oneLine(built.problem)}`);
  const more = [
    ...(built.file ? [`with ${built.file.name}`] : []),
    ...(built.empty ? [m.skip_empty ? 'empty: it would not go out' : 'empty'] : []),
  ];
  return done(
    `Subject: ${oneLine(built.subject)}${more.length ? `  (${more.join('; ')})` : ''}`,
    '',
    built.text,
  );
}

/** An id is of one of the three; only what is the person's own goes. */
async function remove(db: Db, model: SpecModel, ctx: Ctx, id: string): Promise<CliResult> {
  for (const [what, of] of [
    ['list', createSavedFilters(db, model)],
    ['report email', createReportMails(db, model.app)],
    ['calendar address', createCalendarFeeds(db, model.app.name)],
  ] as const)
    try {
      await of.remove(ctx, id);
      return done(`removed ${what} ${id}`);
    } catch (e) {
      if (!(e instanceof PlatformError)) throw e;
    }
  return fail(
    `${id} PL006 nothing of this person is saved under it\n  hint: data saved <dir> --user <email> lists the ids`,
  );
}

async function ofView(
  db: Db,
  model: SpecModel,
  seen: SpecModel,
  ctx: Ctx,
  i: { object: string; view: string; query: string },
  v: { every?: string; attach?: string; 'skip-empty'?: boolean },
  env: Record<string, string | undefined>,
): Promise<CliResult> {
  const where = `${i.object}.${i.view}`;
  const fits = (seen.views ?? []).filter(
    (x) => x.object === i.object && (x.type === 'report' || x.type === 'calendar'),
  );
  const view = fits.find((x) => x.name === i.view);
  const hidden = model.views?.find((x) => x.object === i.object && x.name === i.view);
  if (!view && hidden && (hidden.type === 'report' || hidden.type === 'calendar'))
    return fail(`${where} PE001 ${i.view} is for ${rolesOf(hidden)}`);
  if (!view)
    return fail(
      `${where} AP003 no report or calendar '${i.view}' on ${i.object}\n  hint: ${fits.map((x) => x.name).join(', ') || 'it has none'}`,
    );
  const def = seen.objects.find((o) => o.name === i.object)!;
  const records = createRecordService(db, model);
  const query = new URLSearchParams(i.query);
  // As at the server.
  if (i.query.length > QUERY_MAX)
    return fail(`${where} AP001 a filter has at most ${QUERY_MAX} characters`);
  if (view.type === 'report') {
    if (v.every === undefined) return usage('a report by email needs --every day, week or month');
    // Run once, so that a wrong one is refused now and not on the first morning.
    const r = await runReport(records, ctx, def, view, query, undefined, seen.objects);
    if (Array.isArray(r)) return fail(r.map(formatQueryIssue).join('\n'));
    const m = await createReportMails(db, model.app).save(ctx, {
      ...i,
      every: v.every as ReportEvery,
      skip_empty: v['skip-empty'] ?? false,
      attach: v.attach !== undefined,
      ...(v.attach ? { format: v.attach as ReportFormat } : {}),
    });
    return done(
      `saved ${m.id} email every ${m.every}, next ${new Date(m.next_run_at).toISOString()}; to see it: data saved <dir> --show ${m.id} --user <email>`,
      ...(env['SMTP_URL'] ? [] : ['the server sends it when it has a mail server (SMTP_URL)']),
    );
  }
  if (v.every !== undefined || v.attach !== undefined || v['skip-empty'] !== undefined)
    return usage('--every, --attach and --skip-empty go with a report, not a calendar');
  const q = parseQuery(def, query, ctx, seen.objects);
  if (Array.isArray(q)) return fail(q.map(formatQueryIssue).join('\n'));
  await records.list(ctx, i.object, { ...q, limit: 1 });
  const { feed, key } = await createCalendarFeeds(db, model.app.name).create(ctx, i);
  const site = env['PUBLIC_URL']?.replace(/\/+$/, '') ?? '<address of the server>';
  return done(
    `saved ${feed.id} calendar`,
    `${site}/api/v1/_calendar.ics?key=${key}`,
    `(shown once; whoever has it sees what ${i.view} shows this person)`,
  );
}
