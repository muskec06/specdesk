// SPDX-License-Identifier: AGPL-3.0-or-later
/** Parts of the source of the tests: filters, people, integrations, imports, the studio. */
import { periodStart, type DateUnit } from '@specdesk/spec';
import type { SpecModel } from '@specdesk/spec/browser';
import { isScalar, isSeq, parseDocument, type YAMLMap, type YAMLSeq } from 'yaml';
import type { PatchOp } from '../model/object-editor.js';
import type {
  AccountData,
  EmailRulesSource,
  ObjectAccess,
  PersonalSource,
  PersonItem,
  SignInRules,
  TakeOutSource,
} from '../model/source-people.js';
import {
  SourceError,
  type AppSource,
  type AuditEntry,
  type DemoInfo,
  type DocLike,
  type ImportChoices,
  type ImportResult,
  type IntegrationItem,
  type Member,
  type Organisation,
  type ProposalItem,
  type PublicForm,
  type RepeatItem,
  type ReportMailItem,
} from '../model/source.js';
import type {
  StudioCheck,
  StudioDiagnostic,
  StudioPlan,
  StudioWriteResult,
} from '../model/studio.js';

export interface FakeOptions {
  /** States a record was in before, by id (`_reached`). */
  was?: Record<string, string[]>;
  model: SpecModel;
  roles: string[];
  signedIn?: boolean;
  /** Other members of the tenant (the fake user is always one). */
  members?: Member[];
  records?: Record<string, DocLike[]>;
  /** Makes `list` fail with this error. */
  listError?: SourceError;
  /** Turns the studio on (`me.studio`) with these check results. */
  studio?: StudioCheck;
  /** Studio spec files by path; patches apply to them (yaml setIn/deleteIn). */
  studioFiles?: Record<string, string>;
  /** The model of the saved files, where it is ahead of the running one (faz-21/05). */
  studioModel?: SpecModel | null;
  /** Check messages a studio patch reports for the new text of a file. */
  studioDiagnose?: (path: string, text: string) => StudioDiagnostic[];
  /** Preview text for a route with a patched file (default: the route and the new text). */
  studioRender?: (path: string, text: string, route: string) => string;
  /** What a public form asks; `sent` gets what is sent, and may throw (faz-21/04b). */
  form?: PublicForm;
  sent?: (values: Record<string, unknown>, files: Record<string, File[]>, tenant?: string) => void;
  /** Migration plan the studio shows; apply turns it into the result and clears it. */
  studioPlan?: StudioPlan;
  /** What the records say about the rules of a draft. */
  studioBroken?: AppSource['studioBroken'];
  /** Model served after an apply (default: the same model). */
  appliedModel?: SpecModel;
  /** The language saved on the user (D-116). */
  userLang?: string | null;
  /** Demo mode (D-123): demo roles and next reset. */
  demo?: DemoInfo;
  /** The server sends email (faz-21/03); the caller's report emails. */
  reportMails?: ReportMailItem[];
  /** The records that come back (faz-23/03). */
  repeats?: RepeatItem[];
  /** Integrations of the tenant; turns on `me.admin` (faz-11/03b). */
  integrations?: IntegrationItem[];
  /** People of the tenant; turns on `me.admin` (faz-20/02b). Links read `sdl_fake<n>`. */
  people?: PersonItem[];
  /** The caller's second step (faz-26/01b); the code is 123456, a recovery code `aaaa-1`. */
  secondStep?: { on: boolean; codes?: number };
  /** Turns on the personal data screen (faz-26/03a), with an account page. */
  personal?: PersonalSource;
  /** Turns on the screen of automatic emails (faz-28/01). */
  emails?: EmailRulesSource;
  /** Everything of the organisation as a file (faz-26/05b), on its page. */
  takeOut?: TakeOutSource;
  /** Turns on the account page; the first session is the caller's. */
  account?: AccountData;
  signInRules?: SignInRules;
  /** Roles that need a second step. */
  secondStepRoles?: string[];
  /** Links are emailed instead of shown; also turns on "Forgot password?". */
  peopleMail?: boolean;
  /** Details of the organisation (faz-25/04); with `people` or `integrations` its page too. */
  organisation?: Organisation;
  /** Agent proposals (faz-15/05b); turns on the proposals screen. */
  proposals?: ProposalItem[];
  /** Turns on live changes (faz-15/04b): tests push them with `emitLive`. */
  live?: boolean;
}

export const fakeUser = { id: 'u1', email: 'rita@acme.test', full_name: 'Rita Requester' };

const SKIP = new Set([
  'sort',
  'limit',
  'offset',
  'group',
  '_stack',
  '_top',
  'by',
  'count',
  'sum',
  'avg',
  'min',
  'max',
  '_assigned',
  '_totals',
  '_reached',
  '_steps',
  '_points',
  '_across',
  'q',
]);

/** Numbers by value, other text (ISO dates) as text, like the database. */
function order(a: string, b: string): number {
  const [x, y] = [Number(a), Number(b)];
  if (!Number.isNaN(x) && !Number.isNaN(y)) return x - y;
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Rows matching the filter parameters (eq, ne, in, like, gt/gte/lt/lte as text) and `q=`
 * like the server (D-186): every word in one of `search` fields, no case; title starts first.
 */
export function matching(
  was: FakeOptions['was'],
  rows: DocLike[],
  p: URLSearchParams,
  search: string[] = [],
): DocLike[] {
  let out = [...rows];
  const words = (p.get('q') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length) {
    const low = (r: DocLike, f: string) => String(r[f] ?? '').toLowerCase();
    out = out.filter((r) => words.every((w) => search.some((f) => low(r, f).includes(w))));
    const phrase = words.join(' ');
    const rank = (r: DocLike) => {
      const t = low(r, search[0] ?? '');
      return t.startsWith(phrase) ? 0 : t.includes(phrase) ? 1 : 2;
    };
    if (!p.has('sort')) out.sort((a, b) => rank(a) - rank(b));
  }
  for (const [k, v] of p) {
    if (SKIP.has(k)) continue;
    const [, field = k, op = 'eq'] = /^(\w+)\[(\w+)\]$/.exec(k) ?? [];
    const text = (r: DocLike) => String(r[field] ?? '');
    out = out.filter((r) => {
      const t = text(r);
      switch (op) {
        case 'like':
          return t.toLowerCase().includes(v.toLowerCase());
        case 'ne':
          return t !== v;
        case 'was':
        case 'never':
          return (
            (v.split(',').includes(t) || v.split(',').some((x) => was?.[r.id]?.includes(x))) ===
            (op === 'was')
          );
        case 'weekday':
        case 'hour':
          return t !== '' && v.split(',').includes(dateKey(t, op));
        case 'has':
          return (
            Array.isArray(r[field]) && v.split(',').some((x) => (r[field] as string[]).includes(x))
          );
        case 'in':
          return v.split(',').includes(t);
        case 'gt':
          return t !== '' && order(t, v) > 0;
        case 'gte':
          return t !== '' && order(t, v) >= 0;
        case 'lt':
          return t !== '' && order(t, v) < 0;
        case 'null':
          return (t === '') === (v === 'true');
        case 'lte':
          return t !== '' && order(t, v) <= 0;
        default:
          return String(r[field]) === v;
      }
    });
  }
  return out;
}

/** Date group key of the fake aggregate: first day of the unit (week = as given). */
export const dateKey = (iso: string, by: string): string =>
  by === 'weekday'
    ? String(new Date(iso).getUTCDay() || 7)
    : by === 'hour'
      ? iso.slice(11, 13)
      : periodStart(new Date(`${iso.slice(0, 10)}T00:00:00Z`), by as DateUnit)
          .toISOString()
          .slice(0, 10);

export const blank = (v: unknown) => v === undefined || v === null;

export function compare(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (blank(a)) return 1;
  if (blank(b)) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a) < String(b) ? -1 : 1;
}

/** Integrations in memory: rotate issues `sdk_fake<n>`, revoke clears the live key. */
export function integrationsFake(items: IntegrationItem[]): Partial<AppSource> {
  let n = 0;
  const find = (name: string) => {
    const i = items.find((x) => x.name === name);
    if (!i)
      throw new SourceError(404, [
        { target: 'integration.name', code: 'PL012', message: `no integration '${name}'` },
      ]);
    return i;
  };
  return {
    integrations: () => Promise.resolve(items.map((i) => ({ ...i }))),
    rotateIntegration(name) {
      const i = find(name);
      i.key_id = `k${++n}`;
      i.use_count = 0;
      return Promise.resolve({ token: `sdk_fake${n}`, expires_at: null });
    },
    revokeIntegration(name) {
      find(name).key_id = null;
      return Promise.resolve();
    },
  };
}

/** People in memory with the server's rules the screens depend on. */
export function peopleFake(items: PersonItem[], o: FakeOptions): Partial<AppSource> {
  let n = 0;
  const log: (AuditEntry & { of: string })[] = [];
  const links = new Map<string, PersonItem>();
  const refuse = (status: number, code: string): never => {
    throw new SourceError(status, [{ target: 'person', code, message: code }]);
  };
  const find = (id: string) => items.find((p) => p.id === id) ?? refuse(404, 'PL027');
  const note = (of: string, action: 'insert' | 'update', changes: AuditEntry['changes']) =>
    log.unshift({
      of,
      id: `h${log.length + 1}`,
      at: '2026-12-23T10:00:00Z',
      user_id: fakeUser.id,
      action,
      changes,
    });
  const link = (p: PersonItem) => {
    const token = `sdl_fake${++n}`;
    const expires_at = '2026-12-30T10:00:00Z';
    links.set(token, p);
    p.link = { kind: p.status === 'invited' ? 'invite' : 'reset', expires_at };
    return o.peopleMail
      ? { sent: true, expires_at }
      : { sent: false, path: `/set-password#${token}`, expires_at };
  };
  return {
    people: {
      list: async () => ({
        people: items.map((p) => ({ ...p })),
        roles: [...o.model.app.roles, 'admin'],
        links: true,
      }),
      async add(input) {
        if (items.some((p) => p.email === input.email)) refuse(409, 'PL002');
        const p: PersonItem = {
          id: `p${items.length + 1}`,
          email: input.email,
          full_name: input.full_name ?? null,
          roles: input.roles,
          status: 'invited',
          last_seen_at: null,
          link: null,
        };
        items.push(p);
        note(p.id, 'insert', { email: [null, p.email], roles: [null, p.roles] });
        const made = link(p);
        return { person: { ...p }, link: made };
      },
      async update(id, next) {
        const p = find(id);
        const roles = next.roles ?? p.roles;
        const active = next.active ?? p.status !== 'deactivated';
        const admin = items.some(
          (x) => x !== p && x.status === 'active' && x.roles.includes('admin'),
        );
        if (p.roles.includes('admin') && !admin && !(active && roles.includes('admin')))
          refuse(409, 'PL030');
        note(id, 'update', {
          ...(next.roles ? { roles: [p.roles, roles] as [unknown, unknown] } : {}),
          ...(next.active === undefined ? {} : { active: [!active, active] as [unknown, unknown] }),
        });
        p.roles = roles;
        if (next.active !== undefined) p.status = active ? 'active' : 'deactivated';
        if (!active) p.link = null;
        return { ...p };
      },
      link: async (id) => link(find(id)),
      history: async (id) => log.filter((e) => e.of === id),
    },
    async openLink(token) {
      const p = links.get(token) ?? refuse(410, 'PL032');
      return { kind: p.link?.kind ?? 'reset', email: p.email, full_name: p.full_name };
    },
    async setPassword(token) {
      const p = links.get(token) ?? refuse(410, 'PL032');
      links.delete(token);
      p.status = 'active';
      p.link = null;
      return { email: p.email };
    },
    async forgotPassword() {},
    ...(o.peopleMail
      ? { brand: async () => ({ label: o.model.app.label, forgot: true as const }) }
      : {}),
  };
}

/** The model without configured views: tests of the D-043 defaults. */
/**
 * A small stand-in for the core import (D-106): comma cells without quotes, columns by name or
 * label, required fields and upsert keys checked; writes only when every row is clean.
 */
export function fakeImport(
  model: SpecModel,
  records: Record<string, DocLike[]>,
  object: string,
  csv: string,
  x: { dryRun: boolean; upsert?: string; file?: string; underWay?: boolean } & ImportChoices,
  next: () => number,
): ImportResult {
  const def = model.objects.find((d) => d.name === object)!;
  const [head = [], ...rows] = csv
    .replace(/^\ufeff/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => l.split(',').map((c) => c.trim()));
  const issues: ImportResult['issues'] = [];
  const unmatched: NonNullable<ImportResult['unmatched']> = [];
  const columns: ImportResult['columns'] = head.map((h) => {
    const to = x.columns?.[h];
    if (to === null) return { header: h, left: true };
    const k = to ?? h.toLowerCase();
    const f =
      k === 'record_name'
        ? { name: k }
        : def.fields.find(
            (f) => f.name === k || Object.values(f.label).some((l) => l.toLowerCase() === k),
          );
    if (!f)
      issues.push({ line: 1, target: h, code: 'IM001', message: `no field '${h}' in ${object}` });
    const set = f && 'type' in f && f.readonly && !f.computed;
    const skip =
      f && 'type' in f && (f.readonly || f.type === 'attachment') && !(set && x.underWay);
    const close = def.fields.find((f) => k.startsWith(f.name));
    if (!f && close) return { header: h, suggested: close.name };
    return {
      header: h,
      ...(f ? { field: f.name } : {}),
      ...(skip ? { skipped: true } : {}),
      ...(set && !x.underWay ? { could: true } : {}),
    };
  });
  const list = (records[object] ??= []);
  let inserted = 0;
  let updated = 0;
  const writes: (() => void)[] = [];
  rows.forEach((cells, i) => {
    const line = i + 2;
    const doc: DocLike = {} as DocLike;
    columns.forEach((c, j) => {
      const field = c.field;
      if (!field || c.skipped || !cells[j]) return;
      const options = def.fields.find((f) => f.name === field)?.options;
      const value = x.values?.[field]?.[cells[j]] ?? cells[j];
      (doc as Record<string, unknown>)[field] = value;
      if (!options || options.some((o) => o.value === value)) return;
      unmatched.push({ field, value });
      issues.push({ line, target: field, code: 'IM003', message: `'${value}' is not an option` });
    });
    const old = x.upsert
      ? list.find((r) => String(r[x.upsert!]) === String(doc[x.upsert!]))
      : undefined;
    if (!old)
      for (const f of def.fields)
        if (
          f.required &&
          (f.default ?? f.computed ?? f.worked) === undefined &&
          doc[f.name] === undefined
        )
          issues.push({ line, target: f.name, code: 'DV001', message: 'is required' });
    if (old) {
      updated++;
      writes.push(() => Object.assign(old, doc, { version: old.version + 1 }));
    } else {
      inserted++;
      const n = next();
      writes.push(() => list.push({ ...doc, id: `new${n}`, record_name: `NEW-${n}`, version: 1 }));
    }
  });
  const ok = issues.length === 0;
  if (ok && !x.dryRun) writes.forEach((w) => w());
  const file = x.file ?? 'import.csv';
  const text = ok
    ? x.dryRun
      ? `dry run ok: ${rows.length} row(s), ${inserted} to insert, ${updated} to update; nothing written`
      : `ok: ${rows.length} row(s), ${inserted} inserted, ${updated} updated`
    : [
        ...issues.map((s) => `${file}:${s.line} ${s.target} ${s.code} ${s.message}`),
        `${issues.length} problem(s) in ${rows.length} row(s); nothing written`,
      ].join('\n');
  return {
    ok,
    dryRun: x.dryRun,
    rows: rows.length,
    inserted: ok ? inserted : 0,
    updated: ok ? updated : 0,
    columns,
    unmatched,
    issues,
    text,
  };
}

/** Studio file methods over an in-memory file map; tags count writes (`v1`, `v2`, ...). */
export function studioFake(
  files: Record<string, string>,
  diagnose: (path: string, text: string) => StudioDiagnostic[] = () => [],
  renderFn: (path: string, text: string, route: string) => string = (_p, text, route) =>
    `${route}\n${text}`,
): Pick<
  AppSource,
  | 'studioFile'
  | 'studioPatch'
  | 'studioFiles'
  | 'studioCreateObject'
  | 'studioDeleteObject'
  | 'studioPreview'
  | 'studioWrite'
> & { studioExternalWrite: (path: string, text: string) => void } {
  const tags: Record<string, number> = {};
  const tag = (p: string) => (files[p] === undefined ? '' : `v${tags[p] ?? 1}`);
  const api = {
    studioExternalWrite(path: string, text: string) {
      files[path] = text;
      tags[path] = (tags[path] ?? 1) + 1;
    },
    studioWrite(
      path: string,
      yaml: string,
      opts: { dryRun: boolean; base?: string },
    ): Promise<StudioWriteResult> {
      if (opts.base !== undefined && opts.base !== tag(path))
        return Promise.reject(
          new SourceError(409, [{ target: path, code: 'ST002', message: 'file changed' }]),
        );
      const diagnostics = diagnose(path, yaml);
      if (!opts.dryRun) {
        files[path] = yaml;
        tags[path] = (tags[path] ?? 1) + 1;
      }
      return Promise.resolve({
        ok: diagnostics.length === 0,
        written: !opts.dryRun,
        tag: tag(path),
        text: yaml,
        changes: [`wrote ${path}`],
        diagnostics,
      });
    },
    async studioPreview(path: string, ops: PatchOp[], route: string, as?: string) {
      const r = await api.studioPatch(path, ops, { dryRun: true });
      return { code: 0, text: `${as ? `as ${as}: ` : ''}${renderFn(path, r.text, route)}` };
    },
    studioFiles: () =>
      Promise.resolve(
        Object.keys(files)
          .sort()
          .map((path) => ({ path, tag: tag(path) })),
      ),
    studioDeleteObject(name: string) {
      const deleted = [`objects/${name}.yaml`, `views/${name}.yaml`].filter((p) => p in files);
      for (const p of deleted) Reflect.deleteProperty(files, p);
      return Promise.resolve({ deleted });
    },
    studioCreateObject(name: string, fields: string, access?: ObjectAccess) {
      const path = `objects/${name}.yaml`;
      if (files[path] !== undefined)
        return Promise.reject(
          new SourceError(400, [
            { target: name, code: 'ST001', message: `object '${name}' already exists` },
          ]),
        );
      const lines = fields.split(',').map((f) => {
        const [n, type = 'text'] = f.split(':');
        const req = type.endsWith('!');
        return `  ${n}: { type: ${type.replace('!', '')}${req ? ', required: true' : ''} }`;
      });
      const rights = access
        ? `permissions:\n${access.change.map((r) => `  ${r}: all\n`).join('')}${access.read.map((r) => `  ${r}: [read]\n`).join('')}`
        : '';
      files[path] = `object: ${name}\nfields:\n${lines.join('\n')}\n${rights}`;
      return Promise.resolve({
        ok: true,
        written: true,
        tag: tag(path),
        text: files[path],
        changes: [`wrote ${path}`],
        diagnostics: [],
      });
    },
    studioFile: (path: string) =>
      files[path] === undefined
        ? Promise.reject(
            new SourceError(404, [{ target: path, code: 'ST004', message: 'no file' }]),
          )
        : Promise.resolve({ path, text: files[path]!, tag: tag(path) }),
    studioPatch(
      path: string,
      ops: PatchOp[],
      opts: { dryRun: boolean; base?: string },
    ): Promise<StudioWriteResult> {
      if (opts.base !== undefined && opts.base !== tag(path))
        return Promise.reject(
          new SourceError(409, [{ target: path, code: 'ST002', message: 'file changed' }]),
        );
      const doc = parseDocument(files[path] ?? '');
      const changes: string[] = [];
      for (const op of ops) {
        const at = op.at.split('.').map((x) => (/^\d+$/.test(x) ? Number(x) : x));
        if (at.at(-1) === '-') {
          const list = doc.getIn(at.slice(0, -1), true);
          at[at.length - 1] = isSeq(list) ? list.items.length : 0;
        }
        if (op.rename !== undefined || op.move !== undefined) {
          const parent = doc.getIn(at.slice(0, -1), true) as YAMLMap | YAMLSeq | undefined;
          const key = at.at(-1);
          const i = isSeq(parent)
            ? typeof key === 'number' && key < parent.items.length
              ? key
              : -1
            : (parent?.items.findIndex((p) => (isScalar(p.key) ? p.key.value : p.key) === key) ??
              -1);
          if (!parent || i < 0)
            return Promise.reject(
              new SourceError(400, [{ target: op.at, code: 'ST001', message: 'nothing there' }]),
            );
          if (op.rename !== undefined) {
            (parent as YAMLMap).items[i]!.key = doc.createNode(op.rename);
            changes.push(`renamed ${op.at} to ${op.rename}`);
          } else {
            const items = parent.items as unknown[];
            const [item] = items.splice(i, 1);
            items.splice(Math.max(0, Math.min(items.length, i + op.move!)), 0, item);
            changes.push(`moved ${op.at}`);
          }
        } else if (op.remove) {
          doc.deleteIn(at);
          changes.push(`removed ${op.at}`);
        } else {
          changes.push(`${doc.hasIn(at) ? 'replaced' : 'added'} ${op.at}`);
          doc.setIn(
            at,
            op.set !== null && typeof op.set === 'object' ? doc.createNode(op.set) : op.set,
          );
        }
      }
      const text = doc.toString();
      const diagnostics = diagnose(path, text);
      if (!opts.dryRun) {
        files[path] = text;
        tags[path] = (tags[path] ?? 1) + 1;
      }
      return Promise.resolve({
        ok: diagnostics.length === 0,
        written: !opts.dryRun,
        tag: tag(path),
        text,
        changes,
        diagnostics,
      });
    },
  };
  return api;
}
