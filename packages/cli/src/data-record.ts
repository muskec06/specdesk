// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `specdesk data transition` and `data attach` (faz-35/06, D-351): one step or one file of a
 * record, with the rights of a user of the database or of an API key at a running server.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { parseArgs } from 'node:util';
import {
  createFileService,
  createPgDb,
  createPgliteDb,
  createPlatform,
  createRecordService,
  DataError,
  ensurePlatformSchema,
  formatQueryIssue,
  loadHooks,
  parseQuery,
  ValidationError,
  type Doc,
  type ListQuery,
} from '@specdesk/core';
import { formatDiagnostic, loadSpecDir, type ObjectDef, type SpecModel } from '@specdesk/spec';
import type { CliResult } from './index.js';
import { actingUser } from './acting-user.js';
import { fileStoreFor } from './serve.js';

export const RECORD_USAGE = [
  '       specdesk data transition <dir> <object> <record> <transition> --user <email> [--values <json>]',
  '       specdesk data send <dir> <signal> <record|key> <value> --server <url>   (a live value)',
  '       specdesk data attach <dir> <object> <record> <field> <file> --user <email> [--files <dir>]',
  '  record: its number, title, id or @n (the n-th of its list); in place of --user: --server <url>, with an API key in SPECDESK_TOKEN,',
  '  for a server that runs (a --pglite folder is open in one program at a time)',
  '  --tenant <id> with every data command: which organisation, for a user of several',
];

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const TYPES: Record<string, string> = {
  avif: 'image/avif',
  csv: 'text/csv',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  gif: 'image/gif',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  json: 'application/json',
  pdf: 'application/pdf',
  png: 'image/png',
  svg: 'image/svg+xml',
  txt: 'text/plain',
  webp: 'image/webp',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  zip: 'application/zip',
};
const typeOf = (file: string): string =>
  TYPES[extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream';

/** The record somebody means; a string says why it is not one. */
export async function find(at: Where, def: ObjectDef, ref: string): Promise<Doc | string> {
  const none = `${def.name} DA003 record ${ref} not found`;
  if (ID.test(ref)) return (await at.get(ref)) ?? none;
  // The n-th of the list, as `render` counts them.
  const n = /^@([1-9]\d*)$/.exec(ref);
  if (n) return (await at.list(`limit=1&offset=${Number(n[1]) - 1}`))[0] ?? none;
  const value = encodeURIComponent(ref);
  const [numbered] = await at.list(`limit=1&record_name=${value}`);
  if (numbered) return numbered;
  if (!def.title_field) return none;
  // Who may not read the title is told of no record, not of the field.
  const titled = await at.list(`limit=6&${def.title_field}=${value}`).catch((e: unknown) => {
    if (e instanceof DataError || e instanceof ValidationError || e instanceof Refused) return [];
    throw e;
  });
  if (titled.length < 2) return titled[0] ?? none;
  const names = titled.slice(0, 5).map((d) => d.record_name);
  return `${none.replace('not found', 'is not one alone')}\n  hint: ${names.join(', ')}${titled.length > 5 ? ', ...' : ''}`;
}

const usage = (message: string): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `data: ${message}\nusage:\n${RECORD_USAGE.join('\n')}`,
});
const fail = (line: string): CliResult => ({ code: 1, stdout: '', stderr: line });

/** What a command does, on a database or at a server. */
export interface Where {
  get(id: string): Promise<Doc | undefined>;
  /** By a list query as in the address of a list. */
  list(query: string): Promise<Doc[]>;
  transition(doc: Doc, name: string, values: Record<string, unknown>): Promise<Doc>;
  attach(doc: Doc, field: string, file: string): Promise<Doc>;
}

export class Refused extends Error {}

export function atServer(server: string, token: string, object: string): Where {
  const base = `${server.replace(/\/+$/, '')}/api/v1/${encodeURIComponent(object)}`;
  const call = async <T>(
    method: string,
    path: string,
    body?: string | Uint8Array<ArrayBuffer>,
    type = '',
  ) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(type ? { 'content-type': type } : {}) },
      ...(body === undefined ? {} : { body }),
    }).catch(() => {
      throw new Refused(`no answer from ${server}`);
    });
    const json = (await res.json().catch(() => ({}))) as {
      data?: T;
      errors?: { target: string; code: string; message: string }[];
    };
    if (res.ok && json.data !== undefined) return json.data;
    throw new Refused(
      json.errors?.map((e) => `${e.target} ${e.code} ${e.message}`).join('\n') ??
        `${server} answered ${res.status}`,
    );
  };
  return {
    get: (id) => call<Doc>('GET', `/${id}`),
    list: (query) => call<Doc[]>('GET', `?${query}`),
    transition: (doc, name, values) =>
      call(
        'POST',
        `/${doc.id}/_transition/${encodeURIComponent(name)}`,
        JSON.stringify({
          version: doc.version,
          ...(Object.keys(values).length ? { values } : {}),
        }),
        'application/json',
      ),
    attach: (doc, field, file) =>
      call(
        'POST',
        `/${doc.id}/files/${encodeURIComponent(field)}?name=${encodeURIComponent(basename(file))}`,
        new Uint8Array(readFileSync(file)),
        typeOf(file),
      ),
  };
}

/** What the record says after it: its number, and the state it is in. */
const said = (def: ObjectDef, doc: Doc): string => {
  const state = def.workflow && doc[def.workflow.field];
  return `${def.name} ${doc.record_name}${typeof state === 'string' ? ` is ${state}` : ''}`;
};

export async function recordCommand(
  sub: 'transition' | 'attach',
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
        values: { type: 'string' },
        files: { type: 'string' },
        server: { type: 'string' },
      },
    });
  } catch (e) {
    return usage((e as Error).message.split('\n')[0]!);
  }
  const { values: v, positionals } = parsed;
  const [dir, object, ref, what, file, ...extra] = positionals;
  if (!dir || !object || !ref || !what || extra.length || (sub === 'attach') !== !!file)
    return usage(
      sub === 'attach'
        ? 'data attach needs <dir> <object> <record> <field> <file>'
        : 'data transition needs <dir> <object> <record> <transition>',
    );
  if (sub === 'attach' && v.values !== undefined)
    return usage('--values goes with data transition');
  if (sub === 'transition' && v.files !== undefined) return usage('--files goes with data attach');
  let values: Record<string, unknown> = {};
  if (v.values !== undefined) {
    try {
      const x: unknown = JSON.parse(v.values);
      if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new Error();
      values = x as Record<string, unknown>;
    } catch {
      return usage(`--values takes an object in JSON: '{"reason":"broken"}'`);
    }
  }
  if (file && !(existsSync(file) && statSync(file).isFile())) return fail(`${file} no such file`);
  const url = env['DATABASE_URL'];
  const token = env['SPECDESK_TOKEN'];
  if (v.server !== undefined) {
    if (!/^https?:\/\/[^/]/.test(v.server)) return usage(`'${v.server}' is not an address`);
    if (!token) return usage('--server needs an API key in SPECDESK_TOKEN');
    if (v.user ?? v.tenant ?? v.pglite ?? v.files)
      return usage('the server knows the user by the key, and has the database and the files');
  } else if (!v.user) return usage(`pass --user <email>: data ${sub} acts as that user`);
  else if (v.pglite === undefined && !url)
    return usage('no database: pass --pglite <path>, set DATABASE_URL or pass --server <url>');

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
  const act = async (at: Where): Promise<CliResult> => {
    const doc = await find(at, def, ref);
    if (typeof doc === 'string') return fail(doc);
    const flow = sub === 'transition' ? def.workflow : undefined;
    const state = flow && String(doc[flow.field]);
    const step = flow?.transitions.find((t) => t.name === what);
    if (flow && step && !step.from.includes(state!)) {
      const now = flow.transitions.filter((t) => t.from.includes(state!)).map((t) => t.name);
      return fail(
        `${object}.${flow.field} DV015 '${what}' runs from ${step.from.join(', ')}, not ${state!}\n  hint: from ${state!}: ${now.join(', ') || 'none'}`,
      );
    }
    const now =
      sub === 'attach' ? await at.attach(doc, what, file!) : await at.transition(doc, what, values);
    const line = said(def, now);
    return {
      code: 0,
      stdout: sub === 'attach' ? `attached ${basename(file!)} to ${what} of ${line}` : line,
      stderr: '',
    };
  };
  try {
    return v.server !== undefined
      ? await act(atServer(v.server, token!, object))
      : await onDatabase(dir, model, def, { ...v, files: v.files ?? env['FILES_DIR'] }, url, act);
  } catch (e) {
    if (e instanceof DataError || e instanceof ValidationError) return fail(e.format());
    if (e instanceof Refused) return fail(e.message);
    throw e;
  }
}

async function onDatabase(
  dir: string,
  model: SpecModel,
  def: ObjectDef,
  v: {
    pglite?: string | undefined;
    user?: string | undefined;
    tenant?: string | undefined;
    files?: string | undefined;
  },
  url: string | undefined,
  act: (at: Where) => Promise<CliResult>,
): Promise<CliResult> {
  const object = def.name;
  const parsed = (query: string): ListQuery => {
    const q = parseQuery(def, new URLSearchParams(query), {}, model.objects);
    if (Array.isArray(q)) throw new Refused(q.map(formatQueryIssue).join('\n'));
    return q;
  };
  const db = v.pglite !== undefined ? await createPgliteDb(v.pglite) : createPgDb(url!);
  try {
    await ensurePlatformSchema(db);
    const ctx = await actingUser(createPlatform(db), v.user!, v.tenant);
    if (typeof ctx === 'string') return fail(ctx);
    const records = createRecordService(db, model, { hooks: await loadHooks(dir, model) });
    return await act({
      get: (id) => records.get(ctx, object, id),
      list: async (query) => (await records.list(ctx, object, parsed(query))).rows,
      transition: (doc, name, values) =>
        records.transition(ctx, object, doc.id, name, doc.version, {
          ...(Object.keys(values).length ? { values } : {}),
        }),
      attach: (doc, field, file) =>
        createFileService(model, records, fileStoreFor(v.files, v.pglite)).upload(
          ctx,
          object,
          doc.id,
          field,
          {
            name: basename(file),
            type: typeOf(file),
            data: readFileSync(file),
          },
        ),
    });
  } finally {
    await db.close();
  }
}
