// SPDX-License-Identifier: AGPL-3.0-or-later
import { createWriteStream, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';
import {
  createPgDb,
  createPgliteDb,
  createPlatform,
  createRecordService,
  DataError,
  ensurePlatformSchema,
  EXPORT_FORMATS,
  exportRows,
  exportXlsx,
  formatImport,
  formatMove,
  formatQueryIssue,
  importFile,
  loadHooks,
  moveRows,
  parseQuery,
  seedBulk,
  type Db,
} from '@specdesk/core';
import { formatDiagnostic, loadSpecDir } from '@specdesk/spec';
import { sayImport } from '@specdesk/ui/node';
import { objectHint } from './object-hint.js';
import type { ObjectDef } from '@specdesk/spec';
import type { CliResult } from './index.js';
import { actingUser, behindSpec } from './acting-user.js';
import { RECORD_COMMANDS, RECORD_USAGE, recordCommand } from './data-record.js';
import {
  badServer,
  exportFromServer,
  importAtServer,
  sendCommand,
  silenceCommand,
} from './data-server.js';
import { oneLine, plainLines } from './email-text.js';
import { SAVED_USAGE, savedCommand } from './data-saved.js';
import { IMPORTS_USAGE, importsCommand } from './data-imports.js';
import { lateLines } from './late.js';
import { withSource } from './scaffold-db.js';

export const DATA_USAGE = [
  'usage: specdesk data export <dir> <object> --user <email> [--filter <query>] [--format csv|json|xlsx]',
  '         [--columns a,b] [--lines <table>] [--names] [--lang tr] [--out <file>] [--pglite <path>]',
  '         or --server <url> in place of --user, with an API key in SPECDESK_TOKEN',
  '  export: every row the user may read (filter: list query, e.g. "status=draft&sort=-order_date");',
  '  CSV headers are field labels (--names: field names); without --out the rows go to stdout',
  '  --lines: a row for each row of that table field, its record in front (--columns name,items.qty); json: a list in the record',
  '       specdesk data import <dir> <object> <file.csv|.xlsx> --user <email> [--upsert <field>] [--sheet <name>] [--under-way] [--leave <column>] [--dry-run]',
  '  --leave: a column of the file that no field has (again for each one)',
  '  --under-way (an admin): new records in the state the file says, with what steps fill in; no step runs',
  '         or --server <url> in place of --user, with an API key in SPECDESK_TOKEN',
  '  import: columns by field name or label; all rows or none (problems as file:line field CODE)',
  '       specdesk data import <dir> --from-db <postgresql://...|VARIABLE> --user <email>',
  '         [--schema public] [--tables a,b] [--map <table>[.<column>]=<object|field>,...] [--dry-run]',
  '  --from-db: the rows of a PostgreSQL database whose tables the app was made from (scaffold --from-db);',
  '  each object whole or not at all; a row that was moved before is not moved again',
  '       specdesk data seed <dir> <object> --count <n> --user <email> [--pool <n>] [--pglite <path>]',
  '  seed: n generated records written in bulk (performance checks; no hooks, audit or naming)',
  ...IMPORTS_USAGE,
  ...SAVED_USAGE,
  ...RECORD_USAGE,
].join('\n');

const usage = (message: string): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `data: ${message}\n${DATA_USAGE}`,
});
const fail = (line: string): CliResult => ({ code: 1, stdout: '', stderr: line });

/** `specdesk data export`, `import` and `seed` (D-105); the rest: data-record.ts, data-server.ts. */
export async function dataCommand(
  args: readonly string[],
  env: Record<string, string | undefined> = process.env,
): Promise<CliResult> {
  const one = RECORD_COMMANDS.find((c) => c === args[0]);
  if (one) return recordCommand(one, args.slice(1), env);
  if (args[0] === 'imports' || args[0] === 'undo')
    return importsCommand(args[0], args.slice(1), env);
  if (args[0] === 'saved') return savedCommand(args.slice(1), env);
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        pglite: { type: 'string' },
        user: { type: 'string' },
        tenant: { type: 'string' },
        filter: { type: 'string' },
        format: { type: 'string' },
        columns: { type: 'string' },
        lines: { type: 'string' },
        names: { type: 'boolean' },
        lang: { type: 'string' },
        out: { type: 'string' },
        upsert: { type: 'string' },
        sheet: { type: 'string' },
        'from-db': { type: 'string' },
        schema: { type: 'string' },
        tables: { type: 'string' },
        map: { type: 'string' },
        'dry-run': { type: 'boolean' },
        'under-way': { type: 'boolean' },
        leave: { type: 'string', multiple: true },
        count: { type: 'string' },
        pool: { type: 'string' },
        server: { type: 'string' },
        hours: { type: 'string' },
      },
    });
  } catch (e) {
    return usage((e as Error).message.split('\n')[0]!);
  }
  const token = env['SPECDESK_TOKEN'];
  if (parsed.positionals[0] === 'send')
    return sendCommand(parsed.positionals.slice(1), parsed.values.server, token);
  if (parsed.positionals[0] === 'silence')
    return silenceCommand(parsed.positionals.slice(1), parsed.values.server, token);
  if (parsed.values.hours !== undefined) return usage('--hours goes with data silence');
  const [sub, dir, object, ...extra] = parsed.positionals;
  if (sub !== 'export' && sub !== 'import' && sub !== 'seed')
    return usage(`unknown data command '${sub ?? ''}'`);
  const source = parsed.values['from-db'];
  const moves = sub === 'import' && source !== undefined;
  if (
    !moves &&
    (source ?? parsed.values.schema ?? parsed.values.tables ?? parsed.values.map) !== undefined
  )
    return usage('--schema, --tables and --map go with data import --from-db');
  if (moves && (object !== undefined || parsed.values.upsert || parsed.values.sheet))
    return usage('--from-db moves all tables: no object, file, --upsert or --sheet');
  if (parsed.values['under-way'] && (sub !== 'import' || moves || parsed.values.upsert))
    return usage(
      '--under-way goes with data import of a file, for new records: no --upsert; --from-db takes states by itself',
    );
  if (parsed.values.leave && (sub !== 'import' || moves))
    return usage('--leave goes with data import of a file');
  const columns = Object.fromEntries((parsed.values.leave ?? []).map((h) => [h, null]));
  const csvFile = sub === 'import' && !moves ? extra.shift() : undefined;
  if (
    dir === undefined ||
    (!moves && (object === undefined || (sub === 'import' && !csvFile))) ||
    extra.length
  )
    return usage(
      sub === 'import'
        ? 'data import needs an app directory, an object and a CSV or Excel file'
        : 'data export needs an app directory and an object',
    );
  const v = parsed.values;
  const count = Number(v.count ?? NaN);
  if (sub === 'seed' && !(Number.isInteger(count) && count > 0))
    return usage('data seed needs --count <n> (a positive whole number)');
  const format = v.format ?? 'csv';
  if (!(EXPORT_FORMATS as readonly string[]).includes(format))
    return usage(`unknown format '${format}'`);
  if (format === 'xlsx' && !v.out) return usage('data export --format xlsx needs --out <file>');
  if (v.server !== undefined) {
    if (sub === 'seed' || moves)
      return usage(
        `data ${moves ? 'import --from-db' : sub} works on the database, not at a server`,
      );
    if (v.user ?? v.tenant ?? v.pglite)
      return usage('the server knows the user by the key, and has the database');
    const bad = badServer(v.server, token);
    if (bad) return usage(bad);
    if (csvFile !== undefined)
      return importAtServer(v.server, token!, object!, csvFile, {
        dryRun: v['dry-run'] ?? false,
        ...(v.upsert ? { upsert: v.upsert } : {}),
        ...(v.sheet ? { sheet: v.sheet } : {}),
        ...(v['under-way'] ? { underWay: true } : {}),
        ...(v.leave ? { columns } : {}),
      });
    return exportFromServer(v.server, token!, object!, {
      filter: v.filter ?? '',
      format,
      names: v.names === true,
      lang: v.lang ?? 'en',
      ...(v.columns ? { columns: v.columns } : {}),
      ...(v.lines ? { lines: v.lines } : {}),
      ...(v.out ? { out: v.out } : {}),
    });
  }
  if (!v.user) return usage(`pass --user <email>: the ${sub} acts as that user`);
  const url = env['DATABASE_URL'];
  if (v.pglite === undefined && !url)
    return usage('no database: pass --pglite <path> or set DATABASE_URL');

  const { model, diagnostics } = await loadSpecDir(dir);
  if (!model) {
    const lines = diagnostics.map(formatDiagnostic);
    lines.push(`spec has ${diagnostics.length} error(s); run specdesk check`);
    return { code: 1, stdout: lines.join('\n'), stderr: '' };
  }
  const def = model.objects.find((o) => o.name === object);
  if (!def && !moves)
    return fail(
      `${object} DA001 object '${object}' is not in the spec\n  hint: ${objectHint(model, object!)}`,
    );
  const names = new Map<string, string>();
  for (const pair of v.map?.split(',') ?? []) {
    const m = /^([^=]+)=(\w*)$/.exec(pair.trim());
    if (!m) return usage(`--map: '${pair.trim()}' is not table=object or table.column=field`);
    names.set(m[1]!.trim(), m[2]!);
  }
  const q = def ? parseQuery(def, new URLSearchParams(v.filter ?? ''), {}, model.objects) : {};
  if (Array.isArray(q)) return fail(q.map(formatQueryIssue).join('\n'));

  const db: Db = v.pglite !== undefined ? await createPgliteDb(v.pglite) : createPgDb(url!);
  try {
    await ensurePlatformSchema(db);
    const ctx = await actingUser(createPlatform(db), v.user, v.tenant);
    if (typeof ctx === 'string') return fail(ctx);
    const behind = sub === 'export' ? undefined : await behindSpec(db, model, dir);
    if (behind) return fail(behind);
    if (moves) {
      const hooks = await loadHooks(dir, model);
      const list = v.tables?.split(',').map((t) => t.trim());
      const r = await withSource(
        {
          source,
          ...(v.schema === undefined ? {} : { schema: v.schema }),
          ...(list ? { tables: list.filter(Boolean) } : {}),
        },
        (from, tables) =>
          moveRows(
            from,
            tables,
            db,
            model,
            (tx) => createRecordService(tx, model, { hooks }),
            ctx,
            {
              dryRun: v['dry-run'] ?? false,
              names: Object.fromEntries(names),
              ...(v.schema === undefined ? {} : { schema: v.schema }),
            },
          ),
      );
      if ('code' in r) return r;
      return { code: r.ok ? 0 : 1, stdout: formatMove(r), stderr: '' };
    }
    if (!def) return usage('name an object');
    if (sub === 'seed') {
      const r = await seedBulk(db, createRecordService(db, model), model, ctx, def.name, {
        count,
        ...(v.pool ? { pool: Number(v.pool) } : {}),
        now: new Date(),
      });
      const kids = Object.entries(r.children).map(([t, n]) => `, ${n} ${t} rows`);
      return {
        code: 0,
        stdout: `seeded ${r.rows} ${def.name} records${kids.join('')} in ${(r.ms / 1000).toFixed(1)} s`,
        stderr: '',
      };
    }
    if (sub === 'import') {
      let bytes: Buffer;
      try {
        bytes = readFileSync(csvFile!);
      } catch {
        return fail(`${csvFile} IM006 cannot read the file`);
      }
      const hooks = await loadHooks(dir, model);
      const r = await importFile(
        db,
        model,
        (tx) => createRecordService(tx, model, { hooks }),
        ctx,
        def.name,
        bytes,
        {
          dryRun: v['dry-run'] ?? false,
          file: basename(csvFile!),
          ...(v['under-way'] ? { underWay: true } : {}),
          ...(v.leave ? { columns } : {}),
          ...(v.upsert ? { key: v.upsert } : {}),
          ...(v.sheet ? { sheet: v.sheet } : {}),
        },
      );
      // Nobody hears by itself of what was due before the rows came.
      const late =
        r.ok && !v['dry-run']
          ? await lateLines(db, model, dir, new Date(), {
              object: def.name,
              tenantId: ctx.tenantId,
            })
          : [];
      const name = basename(csvFile!);
      const lang = ctx.lang === 'tr' ? 'tr' : 'en';
      // For the person of `--user` in the language they chose, with the code at the end.
      const said = ctx.lang
        ? sayImport(r.issues, name, def.name, lang, model).map((l, i) => {
            const at = r.issues[i];
            return oneLine(at ? `${l} (${at.target} ${at.code})` : l);
          })
        : [];
      const out = plainLines(said.length ? said.join('\n') : formatImport(r, name));
      return {
        code: r.ok ? 0 : 1,
        stdout: [out, ...skippedHint(r, def, lang, dir!), ...late].join('\n'),
        stderr: '',
      };
    }
    const query = { ...q };
    delete query.limit;
    delete query.offset;
    const how = {
      headers: v.names ? 'names' : 'labels',
      lang: v.lang ?? 'en',
      ...(v.columns ? { columns: v.columns.split(',').filter(Boolean) } : {}),
      ...(v.lines ? { lines: v.lines } : {}),
    } as const;
    const records = createRecordService(db, model);
    if (format === 'xlsx') {
      const file = await exportXlsx(records, model, ctx, def.name, query, how);
      await pipeline(file, createWriteStream(v.out!));
      return { code: 0, stdout: `wrote ${v.out}`, stderr: '' };
    }
    const rows = exportRows(records, model, ctx, def.name, query, {
      ...how,
      format: format === 'json' ? 'json' : 'csv',
    });
    if (!v.out) {
      let text = '';
      for await (const c of rows) text += c;
      return { code: 0, stdout: text.replace(/^\ufeff/, '').trimEnd(), stderr: '' };
    }
    const file = createWriteStream(v.out);
    let lines = 0;
    for await (const c of rows) {
      lines += format === 'csv' ? c.split('\r\n').length - 1 : 0;
      if (!file.write(c)) await once(file, 'drain');
    }
    file.end();
    await once(file, 'finish');
    return {
      code: 0,
      stdout: `wrote ${v.out}${format === 'csv' ? ` (${lines - 1} row(s))` : ''}`,
      stderr: '',
    };
  } catch (e) {
    if (e instanceof DataError) return fail(e.format());
    throw e;
  } finally {
    await db.close();
  }
}

/** Where the values are set that an import left out, for the person in their language. */
function skippedHint(
  r: Awaited<ReturnType<typeof importFile>>,
  def: ObjectDef,
  lang: 'en' | 'tr',
  dir: string,
): string[] {
  const left = new Set(r.columns.filter((c) => c.skipped).map((c) => c.field));
  if (!r.ok || !left.size) return [];
  const flow = def.workflow;
  const moves = flow && left.has(flow.field) ? `specdesk data transition ${dir} ${def.name}` : '';
  const along = r.columns.some((c) => c.could);
  const tr = [
    `  yazılamayan sütunlar atlandı: ${[...left].join(', ')}`,
    ...(along ? ['  --under-way: süren kayıtlar bunlarla birlikte gelir (yönetici)'] : []),
    ...(moves ? [`  ${flow!.field}, bir adımla değişir: ${moves} <kayıt> <adım>`] : []),
  ];
  const en = [
    ...(along ? ['  hint: --under-way brings them along for records under way (an admin)'] : []),
    ...(moves ? [`  hint: a step moves ${flow!.field}: ${moves} <record> <step>`] : []),
  ];
  return lang === 'tr' ? tr : en;
}
