// SPDX-License-Identifier: AGPL-3.0-or-later
import { createWriteStream } from 'node:fs';
import { once } from 'node:events';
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
  formatQueryIssue,
  parseQuery,
  type Ctx,
  type Db,
  type ExportFormat,
} from '@specdesk/core';
import { formatDiagnostic, loadSpecDir } from '@specdesk/spec';
import type { CliResult } from './index.js';

export const DATA_USAGE = [
  'usage: specdesk data export <dir> <object> --user <email> [--filter <query>] [--format csv|json]',
  '         [--columns a,b] [--names] [--lang tr] [--out <file>] [--pglite <path>]',
  '  export: every row the user may read (filter: list query, e.g. "status=draft&sort=-order_date");',
  '  CSV headers are field labels (--names: field names); without --out the rows go to stdout',
].join('\n');

const usage = (message: string): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `data: ${message}\n${DATA_USAGE}`,
});
const fail = (line: string): CliResult => ({ code: 1, stdout: '', stderr: line });

/** `specdesk data export` (D-105). */
export async function dataCommand(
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
        user: { type: 'string' },
        filter: { type: 'string' },
        format: { type: 'string' },
        columns: { type: 'string' },
        names: { type: 'boolean' },
        lang: { type: 'string' },
        out: { type: 'string' },
      },
    });
  } catch (e) {
    return usage((e as Error).message.split('\n')[0]!);
  }
  const [sub, dir, object, ...extra] = parsed.positionals;
  if (sub !== 'export') return usage(`unknown data command '${sub ?? ''}'`);
  if (dir === undefined || object === undefined || extra.length)
    return usage('data export needs an app directory and an object');
  const v = parsed.values;
  const format = v.format ?? 'csv';
  if (!(EXPORT_FORMATS as readonly string[]).includes(format))
    return usage(`unknown format '${format}'`);
  if (!v.user) return usage('pass --user <email>: the export reads as that user');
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
  if (!def)
    return fail(
      `${object} DA001 object '${object}' is not in the spec\n  hint: objects: ${model.objects.map((o) => o.name).join(', ')}`,
    );
  const q = parseQuery(def, new URLSearchParams(v.filter ?? ''));
  if (Array.isArray(q)) return fail(q.map(formatQueryIssue).join('\n'));

  const db: Db = v.pglite !== undefined ? await createPgliteDb(v.pglite) : createPgDb(url!);
  try {
    await ensurePlatformSchema(db);
    const pf = createPlatform(db);
    const user = await pf.findUserByEmail(v.user);
    const tenant = user ? (await pf.tenantsOf(user.id))[0] : undefined;
    if (!user || !tenant)
      return fail(
        `user PL004 no user '${v.user}' with a tenant\n  hint: create it with specdesk admin`,
      );
    const ctx: Ctx = { tenantId: tenant.id, userId: user.id, roles: tenant.roles };
    const query = { ...q };
    delete query.limit;
    delete query.offset;
    const rows = exportRows(createRecordService(db, model), model, ctx, def.name, query, {
      format: format as ExportFormat,
      headers: v.names ? 'names' : 'labels',
      lang: v.lang ?? 'en',
      ...(v.columns ? { columns: v.columns.split(',').filter(Boolean) } : {}),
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
