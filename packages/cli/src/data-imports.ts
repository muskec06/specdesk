// SPDX-License-Identifier: AGPL-3.0-or-later
/** `specdesk data imports` and `data undo` (faz-45/05): the files read into an object, and one taken back. */
import { parseArgs } from 'node:util';
import {
  createImports,
  createPgDb,
  createPgliteDb,
  createPlatform,
  createRecordService,
  DataError,
  ensurePlatformSchema,
  loadHooks,
  type ImportEntry,
  type UndoResult,
} from '@specdesk/core';
import { formatDiagnostic, loadSpecDir } from '@specdesk/spec';
import { actingUser, behindSpec } from './acting-user.js';
import { originOf, Refused } from './data-record.js';
import { badServer } from './data-server.js';
import { oneLine } from './email-text.js';
import type { CliResult } from './index.js';

export const IMPORTS_USAGE = [
  '       specdesk data imports <dir> <object> --user <email>   (the files read into it, newest first)',
  '       specdesk data undo <dir> <object> <import|last> --user <email>',
  '  undo: deletes what the import added and puts back what it changed, all or nothing; what was changed since is in the way',
  '  both also with --server <url> in place of --user, with an API key in SPECDESK_TOKEN',
];

const usage = (message: string): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `data: ${message}\nusage:\n${IMPORTS_USAGE.join('\n')}`,
});
const fail = (line: string): CliResult => ({ code: 1, stdout: '', stderr: line });

/** The two things asked of imports, on a database or at a server. */
interface Imports {
  list(): Promise<ImportEntry[]>;
  undo(id: string): Promise<UndoResult>;
}

const when = (at: unknown) => new Date(String(at)).toISOString().slice(0, 16).replace('T', ' ');

function lineOf(i: ImportEntry): string {
  const back = i.undone_at
    ? `; taken back ${when(i.undone_at)}${i.undone_by ? ` by ${i.undone_by.name}` : ''}`
    : '';
  return oneLine(
    `${i.id} ${when(i.at)} UTC ${i.file}: ${i.inserted} inserted, ${i.updated} updated${i.by ? ` by ${i.by.name}` : ''}${back}`,
  );
}

async function run(sub: 'imports' | 'undo', object: string, which: string, at: Imports) {
  const all = sub === 'imports' || which === 'last' ? await at.list() : [];
  if (sub === 'imports')
    return {
      code: 0,
      stdout: all.map(lineOf).join('\n') || `nothing was imported into ${object}`,
      stderr: '',
    };
  const id = which === 'last' ? all.find((i) => !i.undone_at)?.id : which;
  if (!id) return fail(`${object} DA003 no import to take back`);
  const r = await at.undo(id);
  if (r.ok)
    return {
      code: 0,
      stdout: `took the import back: ${r.deleted} ${object} deleted, ${r.reset} put back`,
      stderr: '',
    };
  const lines = r.problems.map((p) => oneLine(`${object} ${p.title}: ${p.code} ${p.message}`));
  return { code: 1, stdout: [...lines, 'nothing was taken back'].join('\n'), stderr: '' };
}

function atServer(server: string, token: string, object: string): Imports {
  const base = `${server.replace(/\/+$/, '')}/api/v1/${encodeURIComponent(object)}/_imports`;
  const call = async <T>(path: string, method: string): Promise<T> => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}` },
    }).catch(() => {
      throw new Refused(`no answer from ${originOf(server)}`);
    });
    const body = (await res.json().catch(() => ({}))) as {
      data?: T;
      errors?: { target: string; code: string; message: string }[];
    };
    if (res.ok && body.data !== undefined) return body.data;
    const e = body.errors?.[0];
    throw new Refused(
      oneLine(e ? `${e.target} ${e.code} ${e.message}` : `the server answered ${res.status}`),
    );
  };
  return {
    list: () => call<ImportEntry[]>('', 'GET'),
    undo: (id) => call<UndoResult>(`/${encodeURIComponent(id)}/_undo`, 'POST'),
  };
}

export async function importsCommand(
  sub: 'imports' | 'undo',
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
        server: { type: 'string' },
      },
    });
  } catch (e) {
    return usage((e as Error).message.split('\n')[0]!);
  }
  const { values: v, positionals } = parsed;
  const [dir = '', object = '', which = ''] = positionals;
  if (positionals.length !== (sub === 'undo' ? 3 : 2) || positionals.includes(''))
    return usage(`data ${sub} needs <dir> <object>${sub === 'undo' ? ' <import|last>' : ''}`);
  const token = env['SPECDESK_TOKEN'];
  const url = env['DATABASE_URL'];
  try {
    if (v.server !== undefined) {
      const bad = badServer(v.server, token);
      if (bad) return usage(bad);
      if (v.user ?? v.tenant ?? v.pglite)
        return usage('the server knows the user by the key, and has the database');
      return await run(sub, object, which, atServer(v.server, token!, object));
    }
    if (!v.user) return usage(`pass --user <email>: data ${sub} acts as that user`);
    if (v.pglite === undefined && !url)
      return usage('no database: pass --pglite <path>, set DATABASE_URL or pass --server <url>');
    const { model, diagnostics } = await loadSpecDir(dir);
    if (!model)
      return {
        code: 1,
        stdout: [
          ...diagnostics.map(formatDiagnostic),
          `spec has ${diagnostics.length} error(s); run specdesk check`,
        ].join('\n'),
        stderr: '',
      };
    const db = v.pglite !== undefined ? await createPgliteDb(v.pglite) : createPgDb(url!);
    try {
      await ensurePlatformSchema(db);
      const ctx = await actingUser(createPlatform(db), v.user, v.tenant);
      if (typeof ctx === 'string') return fail(ctx);
      const behind = sub === 'undo' ? await behindSpec(db, model, dir) : undefined;
      if (behind) return fail(behind);
      const hooks = await loadHooks(dir, model);
      const imports = createImports(db, model, (tx) => createRecordService(tx, model, { hooks }));
      return await run(sub, object, which, {
        list: () => imports.list(ctx, object),
        undo: (id) => imports.undo(ctx, object, id),
      });
    } finally {
      await db.close();
    }
  } catch (e) {
    if (e instanceof DataError) return fail(e.format());
    if (e instanceof Refused) return fail(e.message);
    throw e;
  }
}
