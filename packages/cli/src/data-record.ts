// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `specdesk data insert`, `update` (faz-37/03), `transition` and `attach` (faz-35/06, D-351): one
 * record, one step or one file of it, with the rights of a user of the database or of an API key at a running server.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { parseArgs } from 'node:util';
import {
  createFileService,
  storeWithNames,
  createPgDb,
  createPgliteDb,
  createPlatform,
  createRecordService,
  DataError,
  ensurePlatformSchema,
  formatQueryIssue,
  HookError,
  HookFailure,
  loadHooks,
  nameOf,
  parseQuery,
  ValidationError,
  type Db,
  type Doc,
  type ListQuery,
  type Notifier,
} from '@specdesk/core';
import {
  copyValues,
  formatDiagnostic,
  loadSpecDir,
  modelFor,
  type ObjectDef,
  type SpecModel,
} from '@specdesk/spec';
import { SourceError } from '@specdesk/ui/node';
import { objectHint } from './object-hint.js';
import type { CliResult } from './index.js';
import { actingUser, behindSpec } from './acting-user.js';
import { plainLines } from './email-text.js';
import { inWords } from './notice-words.js';
import { fileStoreFor } from './serve.js';
import { asMeant } from './option-labels.js';
import { parseAt, platformFits, saidAt, trial } from './trial.js';

export const RECORD_USAGE = [
  '       specdesk data insert <dir> <object> --values <json> --user <email>',
  '       specdesk data update <dir> <object> <record> --values <json> --user <email>',
  '       specdesk data copy <dir> <object> <record> --user <email> [--values <json>]   (a new one from it, as the button does)',
  '       specdesk data amend <dir> <object> <record> --user <email> [--values <json>]   (a correction in place of a closed one)',
  '  values: by field name; a link by number, title or unique value of its record: {"machine":"Lathe"}; an option by value or label; a time without an offset is on the clock of the app, a day also as 05.01.2027, an amount as 1.250,50',
  '       specdesk data remove <dir> <object> <record> --user <email>   (with its parts)',
  '       specdesk data restore <dir> <object> <record> --user <email>   (a deleted one, with its parts)',
  '       specdesk data transition <dir> <object> <record> <transition> --user <email> [--values <json>]',
  '       specdesk data send <dir> <signal> <record|key> <value> --server <url>   (a live value)',
  '       specdesk data attach <dir> <object> <record> <field> <file> --user <email> [--files <dir>]',
  '       specdesk data silence <dir> <signal|object> <record|key> [--server <url>]   (where a person silences its alerts)',
  '  record: its number, title, unique value, id or @n (the n-th of its list); in place of --user: --server <url>, with an API key in SPECDESK_TOKEN,',
  '  for a server that runs (a --pglite folder is open in one program at a time)',
  '  --dry-run: tried and taken back: what would change, who would hear of it; --at <2026-10-05T07:00> as if it were then (without --dry-run: --pglite only)',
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
export async function find(
  at: Pick<Where, 'get' | 'list'>,
  def: ObjectDef,
  ref: string,
): Promise<Doc | string> {
  const none = `${def.name} DA003 record ${ref} not found`;
  if (ID.test(ref)) return (await at.get(ref)) ?? none;
  // The n-th of the list, as `render` counts them.
  const n = /^@([1-9]\d*)$/.exec(ref);
  if (n) return (await at.list(`limit=1&offset=${Number(n[1]) - 1}`))[0] ?? none;
  const value = encodeURIComponent(ref);
  const [numbered] = await at.list(`limit=1&record_name=${value}`);
  if (numbered) return numbered;
  // Who may not read the field is told of no record, not of the field.
  const by = (field: string) =>
    at.list(`limit=6&${field}=${value}`).catch((e: unknown) => {
      if (
        e instanceof DataError ||
        e instanceof ValidationError ||
        e instanceof Refused ||
        e instanceof SourceError
      )
        return [];
      throw e;
    });
  // A value that only one record can have, as a code.
  for (const f of def.fields) {
    if (!f.unique || f.type !== 'text' || f.hidden) continue;
    const [one, ...more] = await by(f.name);
    if (one && !more.length) return one;
  }
  if (!def.title_field) return none;
  const titled = await by(def.title_field);
  if (titled.length < 2) return titled[0] ?? none;
  const names = titled.slice(0, 5).map((d) => clean(d.record_name));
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
  /** What the person or the key may do. */
  roles(): Promise<readonly string[] | undefined>;
  /** By a list query as in the address of a list. */
  list(query: string): Promise<Doc[]>;
  transition(doc: Doc, name: string, values: Record<string, unknown>): Promise<Doc>;
  attach(doc: Doc, field: string, file: string): Promise<Doc>;
  insert(values: Record<string, unknown>): Promise<Doc>;
  update(doc: Doc, values: Record<string, unknown>): Promise<Doc>;
  amend(doc: Doc, values: Record<string, unknown>): Promise<Doc>;
  remove(doc: Doc): Promise<unknown>;
  /** The deleted ones, last deleted first. */
  deleted(query: string): Promise<Doc[]>;
  restore(id: string): Promise<Doc>;
}

export class Refused extends Error {}

/** Shown in a terminal: it does not get to steer it. */
const clean = (s: string) => s.replace(/\p{Cc}/gu, ' ');
/** A server as messages name it: without the name and password an address can carry. */
export const originOf = (server: string) => {
  try {
    return new URL(server).origin;
  } catch {
    return 'the server';
  }
};

export function atServer(server: string, token: string, object: string): Where {
  const root = `${server.replace(/\/+$/, '')}/api/v1`;
  const base = `${root}/${encodeURIComponent(object)}`;
  const call = async <T>(
    method: string,
    path: string,
    body?: string | Uint8Array<ArrayBuffer>,
    type = '',
    at = base,
    more: Record<string, string> = {},
  ) => {
    const res = await fetch(`${at}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(type ? { 'content-type': type } : {}),
        ...more,
      },
      ...(body === undefined ? {} : { body }),
    }).catch(() => {
      throw new Refused(`no answer from ${originOf(server)}`);
    });
    // A record that is gone has nothing to say.
    if (res.status === 204) return undefined as T;
    const json = (await res.json().catch(() => ({}))) as {
      data?: T;
      errors?: { target: string; code: string; message: string }[];
    };
    if (res.ok && json.data !== undefined) return json.data;
    throw new Refused(
      json.errors?.map((e) => clean(`${e.target} ${e.code} ${e.message}`)).join('\n') ??
        `${originOf(server)} answered ${res.status}`,
    );
  };
  return {
    get: (id) => call<Doc>('GET', `/${id}`),
    roles: async () =>
      (await call<{ roles?: string[] }>('GET', '', undefined, '', `${root}/_auth/me`)).roles,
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
    remove: (doc) =>
      call('DELETE', `/${doc.id}`, undefined, '', base, { 'if-match': String(doc.version) }),
    deleted: (query) => call<Doc[]>('GET', `/_deleted?${query}`),
    restore: (id) => call('POST', `/${id}/_restore`),
    insert: (values) => call('POST', '', JSON.stringify(values), 'application/json'),
    amend: (doc, values) =>
      call(
        'POST',
        `/${doc.id}/_amend`,
        JSON.stringify({ version: doc.version, values }),
        'application/json',
      ),
    update: (doc, values) =>
      call(
        'PATCH',
        `/${doc.id}?same=keep`,
        JSON.stringify({ ...values, version: doc.version }),
        'application/json',
      ),
  };
}

/** Its number; without one its title, and the id beside it. */
const called = (def: ObjectDef, doc: Doc): string => {
  const name = nameOf(def, doc);
  return name === doc.record_name ? name : `${name} (${doc.id})`;
};

/** What the record says after it: its number, and the state it is in. */
const said = (def: ObjectDef, doc: Doc): string => {
  const state = def.workflow && doc[def.workflow.field];
  return clean(`${def.name} ${called(def, doc)}${typeof state === 'string' ? ` is ${state}` : ''}`);
};

export const RECORD_COMMANDS = [
  'insert',
  'update',
  'copy',
  'amend',
  'remove',
  'restore',
  'transition',
  'attach',
] as const;
type RecordCommand = (typeof RECORD_COMMANDS)[number];
const NEEDS: Record<RecordCommand, string> = {
  insert: "<dir> <object> --values '<json>'",
  update: "<dir> <object> <record> --values '<json>'",
  copy: '<dir> <object> <record>',
  amend: '<dir> <object> <record>',
  remove: '<dir> <object> <record>',
  restore: '<dir> <object> <record>',
  transition: '<dir> <object> <record> <transition>',
  attach: '<dir> <object> <record> <field> <file>',
};

export async function recordCommand(
  sub: RecordCommand,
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
        'dry-run': { type: 'boolean' },
        at: { type: 'string' },
      },
    });
  } catch (e) {
    return usage((e as Error).message.split('\n')[0]!);
  }
  const { values: v, positionals } = parsed;
  const [dir = '', object = '', ref = '', what = '', file] = positionals;
  const many = {
    insert: 2,
    update: 3,
    copy: 3,
    amend: 3,
    remove: 3,
    restore: 3,
    transition: 4,
    attach: 5,
  }[sub];
  const writes = sub === 'insert' || sub === 'update';
  if (positionals.length !== many || positionals.includes('') || (writes && v.values === undefined))
    return usage(`data ${sub} needs ${NEEDS[sub]}`);
  if (['attach', 'remove', 'restore'].includes(sub) && v.values !== undefined)
    return usage('--values goes with data insert, update, copy, amend and transition');
  if (sub !== 'attach' && v.files !== undefined) return usage('--files goes with data attach');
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
  if (sub === 'update' && !Object.keys(values).length) return usage('--values names no field');
  if (file && !(existsSync(file) && statSync(file).isFile())) return fail(`${file} no such file`);
  const { 'dry-run': dryRun, at: atText } = v;
  if (sub === 'attach' && (dryRun || atText !== undefined))
    return usage(
      '--dry-run and --at go with data insert, update, copy, amend, remove, restore and transition',
    );
  const url = env['DATABASE_URL'];
  const token = env['SPECDESK_TOKEN'];
  if (v.server !== undefined) {
    if (!/^https?:\/\/[^/]/.test(v.server)) return usage(`'${v.server}' is not an address`);
    if (!token) return usage('--server needs an API key in SPECDESK_TOKEN');
    if (dryRun || atText !== undefined)
      return usage('--dry-run and --at need the database, not --server');
    if (v.user ?? v.tenant ?? v.pglite ?? v.files)
      return usage('the server knows the user by the key, and has the database and the files');
  } else if (!v.user) return usage(`pass --user <email>: data ${sub} acts as that user`);
  else if (v.pglite === undefined && !url)
    return usage('no database: pass --pglite <path>, set DATABASE_URL or pass --server <url>');
  else if (atText !== undefined && !dryRun && v.pglite === undefined)
    return usage('--at without --dry-run is for a database of its own: --pglite <path>');

  const { model, diagnostics } = await loadSpecDir(dir);
  if (!model) {
    const lines = diagnostics.map(formatDiagnostic);
    lines.push(`spec has ${diagnostics.length} error(s); run specdesk check`);
    return { code: 1, stdout: lines.join('\n'), stderr: '' };
  }
  const at = atText === undefined ? undefined : parseAt(atText, model.app.timezone);
  if (atText !== undefined && !at)
    return usage(`--at takes a time like 2026-10-05T07:00, not '${atText}'`);
  const def = model.objects.find((o) => o.name === object);
  if (!def)
    return fail(
      `${object} DA001 object '${object}' is not in the spec\n  hint: ${objectHint(model, object)}`,
    );
  try {
    values = asMeant(def, values, model.app.timezone, model.app.currency);
  } catch (e) {
    if (e instanceof DataError) return fail(e.format());
    throw e;
  }
  const act = async (at: Where): Promise<CliResult> => {
    if (sub === 'insert')
      return { code: 0, stdout: `added ${said(def, await at.insert(values))}`, stderr: '' };
    if (sub === 'restore') {
      const gone = await find(
        { list: at.deleted, get: async (id) => (await at.deleted(`limit=1&id=${id}`))[0] },
        def,
        ref,
      );
      if (typeof gone === 'string')
        return fail(gone.replace('not found', 'is not among the deleted ones'));
      return {
        code: 0,
        stdout: `brought back ${said(def, await at.restore(gone.id))}`,
        stderr: '',
      };
    }
    const doc = await find(at, def, ref);
    if (typeof doc === 'string') return fail(doc);
    if (sub === 'copy') {
      // A record found in a list comes without the rows of its tables.
      const seen = modelFor(model, await at.roles()).objects.find((o) => o.name === object);
      const { values: same, left } = copyValues(seen ?? def, (await at.get(doc.id)) ?? doc);
      const made = await at.insert({ ...same, ...values });
      const not = [...new Set(left.map((f) => f.name))].filter((n) => !(n in values));
      return {
        code: 0,
        stdout: `added ${said(def, made)}, a copy of ${clean(called(def, doc))}${not.length ? `; not copied: ${not.join(', ')}` : ''}`,
        stderr: '',
      };
    }
    if (sub === 'remove') {
      await at.remove(doc);
      return { code: 0, stdout: `deleted ${clean(`${def.name} ${called(def, doc)}`)}`, stderr: '' };
    }
    if (sub === 'amend') {
      const made = await at.amend(doc, values);
      return {
        code: 0,
        stdout: `added ${said(def, made)}, a correction of ${clean(called(def, doc))}`,
        stderr: '',
      };
    }
    if (sub === 'update') {
      const now = await at.update(doc, values);
      const line = said(def, now);
      return {
        code: 0,
        stdout:
          now.version === doc.version
            ? `nothing to change: ${line}, and as given`
            : `updated ${line}`,
        stderr: '',
      };
    }
    const flow = sub === 'transition' ? def.workflow : undefined;
    const state = flow && String(doc[flow.field]);
    const step = flow && stepOf(flow, what);
    if (flow && !step) {
      const on = flow.transitions.filter((t) => t.from.includes(state!)).map((t) => t.name);
      return fail(
        `${object}.${flow.field} DA007 no step '${clean(what)}'\n  hint: from ${state!}: ${on.join(', ') || 'none'}; steps: ${flow.transitions.map((t) => t.name).join(', ')}`,
      );
    }
    if (flow && step && !step.from.includes(state!)) {
      const now = flow.transitions.filter((t) => t.from.includes(state!)).map((t) => t.name);
      return fail(
        `${object}.${flow.field} DV015 '${step.name}' runs from ${step.from.join(', ')}, not ${state!}\n  hint: from ${state!}: ${now.join(', ') || 'none'}`,
      );
    }
    const now =
      sub === 'attach'
        ? await at.attach(doc, what, file!)
        : await at.transition(doc, step?.name ?? what, values);
    const line = said(def, now);
    return {
      code: 0,
      stdout: sub === 'attach' ? `attached ${basename(file!)} to ${what} of ${line}` : line,
      stderr: '',
    };
  };
  const asked: { lang?: string } = {};
  try {
    return v.server !== undefined
      ? await act(atServer(v.server, token!, object))
      : await onDatabase(
          dir,
          model,
          def,
          { ...v, files: v.files ?? env['FILES_DIR'], at, dryRun, publicUrl: env['PUBLIC_URL'] },
          url,
          act,
          asked,
        );
  } catch (e) {
    if (e instanceof HookFailure || e instanceof HookError) return fail(e.message);
    if (e instanceof DataError || e instanceof ValidationError)
      return fail(plainLines([...inWords(model, e, asked.lang), e.format()].join('\n')));
    if (e instanceof Refused) return fail(e.message);
    throw e;
  }
}

/** A step by its name, or by a label that is of one step only, as people read it on the button. */
function stepOf(flow: NonNullable<ObjectDef['workflow']>, what: string) {
  const same = (s: string) => s.trim().toLocaleLowerCase('en');
  const named = flow.transitions.filter((t) =>
    Object.values(t.label).some((l) => same(l) === same(what)),
  );
  return (
    flow.transitions.find((t) => t.name === what) ?? (named.length === 1 ? named[0] : undefined)
  );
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
    at?: Date | undefined;
    dryRun?: boolean | undefined;
    publicUrl?: string | undefined;
  },
  url: string | undefined,
  act: (at: Where) => Promise<CliResult>,
  asked: { lang?: string },
): Promise<CliResult> {
  const object = def.name;
  const parsed = (query: string): ListQuery => {
    const q = parseQuery(def, new URLSearchParams(query), {}, model.objects);
    if (Array.isArray(q)) throw new Refused(q.map(formatQueryIssue).join('\n'));
    return q;
  };
  const db = v.pglite !== undefined ? await createPgliteDb(v.pglite) : createPgDb(url!);
  try {
    const old = v.dryRun ? await platformFits(db) : undefined;
    if (old) return fail(old);
    if (!v.dryRun) await ensurePlatformSchema(db);
    const who = await actingUser(createPlatform(db), v.user!, v.tenant);
    if (typeof who === 'string') return fail(who);
    const behind = await behindSpec(db, model, dir);
    if (behind) return fail(behind);
    if (who.lang) asked.lang = who.lang;
    const ctx = who;
    const hooks = await loadHooks(dir, model);
    const { at } = v;
    const clock = at ? { clock: () => at } : {};
    if (!v.dryRun) return await act(where(createRecordService(db, model, { hooks, ...clock })));
    const work = (tx: Db, notifier: Notifier) =>
      act(where(createRecordService(tx, model, { hooks, notifier, ...clock })));
    const { value, lines } = await trial(db, model, dir, work, v.publicUrl);
    if (value.code !== 0) return value;
    const zone = model.app.timezone;
    const head = `dry run: ${value.stdout}${at ? ` as of ${saidAt(at, zone)}` : ''}`;
    return { ...value, stdout: [head, ...lines].join('\n') };

    function where(records: ReturnType<typeof createRecordService>): Where {
      return {
        get: (id) => records.get(ctx, object, id),
        roles: () => Promise.resolve(ctx.roles),
        list: async (query) => (await records.list(ctx, object, parsed(query))).rows,
        transition: (doc, name, values) =>
          records.transition(ctx, object, doc.id, name, doc.version, {
            ...(Object.keys(values).length ? { values } : {}),
          }),
        insert: (values) => records.insert(ctx, object, values),
        deleted: async (query) =>
          (await records.list(ctx, object, { ...parsed(query), deleted: true })).rows,
        restore: (id) => records.restore(ctx, object, id),
        remove: (doc) => records.remove(ctx, object, doc.id, doc.version),
        amend: (doc, values) => records.amend(ctx, object, doc.id, doc.version, { values }),
        update: (doc, values) =>
          records.update(
            ctx,
            object,
            doc.id,
            { ...values, version: doc.version },
            { keepSame: true },
          ),
        attach: (doc, field, file) =>
          createFileService(
            model,
            records,
            storeWithNames(db, fileStoreFor(v.files, v.pglite)),
          ).upload(ctx, object, doc.id, field, {
            name: basename(file),
            type: typeOf(file),
            data: readFileSync(file),
          }),
      };
    }
  } finally {
    await db.close();
  }
}
