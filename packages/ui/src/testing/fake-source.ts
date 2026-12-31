// SPDX-License-Identifier: AGPL-3.0-or-later
/** An in-memory AppSource for UI tests: canned records, simple eq filters, sort and paging. */
import { periodStart, type DateUnit } from '@specdesk/spec';
import {
  acceptsFile,
  can,
  formatSize,
  resolveFilter,
  searchFields,
  type SpecModel,
  parseMeasure,
  reportColumns,
} from '@specdesk/spec/browser';
import { isScalar, isSeq, parseDocument, type YAMLMap, type YAMLSeq } from 'yaml';
import type { PatchOp } from '../model/object-editor.js';
import type {
  StudioCheck,
  StudioDiagnostic,
  StudioPlan,
  StudioWriteResult,
} from '../model/studio.js';
import type {
  AccountData,
  EmailRulesSource,
  PersonalSource,
  TakeOutSource,
  SignInRules,
  ObjectAccess,
  PersonItem,
} from '../model/source-people.js';
import {
  type Organisation,
  SourceError,
  type AppSource,
  type AggregateRow,
  type PublicForm,
  type AuditEntry,
  type CommentItem,
  type AssignmentItem,
  type Member,
  type TimelineEvent,
  type LiveChange,
  type ProposalItem,
  type SearchGroupItem,
  type LiveHandlers,
  type DocLike,
  type RepeatItem,
  type ReportMailItem,
  type ImportChoices,
  type ImportEntry,
  type ImportResult,
  type UndoImportResult,
  type Me,
  type IntegrationItem,
  type NotificationItem,
  type SavedFilter,
  type DemoInfo,
  type Session,
} from '../model/source.js';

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

export type FakeSource = AppSource & {
  /** Proposals, newest first; approve and reject change them. */
  proposalStore: ProposalItem[];
  /** Sends a live change to every subscriber (needs `live: true`). */
  emitLive: (e: LiveChange) => void;
  /** Reports a reopened live stream (`open(true)`) to every subscriber. */
  reopenLive: () => void;
  /** Live subscribers now listening. */
  liveSubs: Set<LiveHandlers>;
  /** The language saved on the user; setLang changes it. */
  userLang: string | null;
  /** A write to a studio file by someone else (an agent, git): new text and a new tag. */
  studioExternalWrite?: (path: string, text: string) => void;
  /** Records by object; tests may change them behind the UI's back. */
  records: Record<string, DocLike[]>;
  /** Every write as `insert|update|remove object id? json`. */
  writes: string[];
  audit: AuditEntry[];
  /** Comments by `object/id` (the fake user writes them). */
  commentStore: Record<string, CommentItem[]>;
  /** Assignments by `object/id`; `_assigned=me` lists the fake user's open ones. */
  assignmentStore: Record<string, AssignmentItem[]>;
  /** Every `list` call as `object?query`. */
  calls: string[];
  signedIn: boolean;
  listError: SourceError | undefined;
  /** Saved filters of all users; `mine` is as the fake user sees them. */
  saved: SavedFilter[];
  /** Record ids whose update or remove fails with this error (bulk action tests). */
  failures: Map<string, SourceError>;
  /** Deleted records, last first. */
  trash: { object: string; doc: DocLike }[];
  /** Earlier imports by object, and what taking one back answers (absent: it works). */
  importEntries: Record<string, ImportEntry[]>;
  undoAnswer: UndoImportResult | undefined;
  /** The signed-in user's notifications. */
  notes: NotificationItem[];
};

export const fakeUser = { id: 'u1', email: 'rita@acme.test', full_name: 'Rita Requester' };

export const unauthorized = (): SourceError =>
  new SourceError(401, [{ target: 'token', code: 'AU001', message: 'no token' }]);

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
function matching(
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
const dateKey = (iso: string, by: string): string =>
  by === 'weekday'
    ? String(new Date(iso).getUTCDay() || 7)
    : by === 'hour'
      ? iso.slice(11, 13)
      : periodStart(new Date(`${iso.slice(0, 10)}T00:00:00Z`), by as DateUnit)
          .toISOString()
          .slice(0, 10);

const blank = (v: unknown) => v === undefined || v === null;
function compare(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (blank(a)) return 1;
  if (blank(b)) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a) < String(b) ? -1 : 1;
}

/** Integrations in memory: rotate issues `sdk_fake<n>`, revoke clears the live key. */
function integrationsFake(items: IntegrationItem[]): Partial<AppSource> {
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
function peopleFake(items: PersonItem[], o: FakeOptions): Partial<AppSource> {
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

export function fakeSource(o: FakeOptions): FakeSource {
  const user = (uid: string | null) =>
    uid === fakeUser.id
      ? { id: fakeUser.id, email: fakeUser.email, name: fakeUser.full_name }
      : null;
  const kinds = {
    insert: 'create',
    update: 'update',
    delete: 'delete',
    restore: 'restore',
    transition: 'transition',
    amend: 'amend',
    approval: 'approval',
    erase: 'erase',
  };
  /** Audit (for every record), comments and assignments of a record as timeline events. */
  const eventsOf = (object: string, id: string): TimelineEvent[] => [
    ...src.audit.map((e): TimelineEvent => ({
      id: e.id,
      at: e.at,
      kind: kinds[e.action] as TimelineEvent['kind'],
      record_id: id,
      user: user(e.user_id),
      ...(e.transition ? { transition: e.transition } : {}),
      ...(e.action === 'delete' ? {} : { changes: e.changes }),
    })),
    ...(src.commentStore[`${object}/${id}`] ?? []).map((c): TimelineEvent => ({
      id: c.id,
      at: c.created_at,
      kind: 'comment',
      record_id: id,
      user: c.author,
      body: c.body,
    })),
    ...(src.assignmentStore[`${object}/${id}`] ?? []).flatMap((a): TimelineEvent[] => {
      const base = { record_id: id, assignee: a.user, due_date: a.due_date };
      const out: TimelineEvent[] = [
        {
          ...base,
          id: `${a.id}:assigned`,
          at: a.created_at,
          kind: 'assigned',
          user: user(a.assigned_by),
        },
      ];
      if (a.done_at)
        out.push({
          ...base,
          id: `${a.id}:done`,
          at: a.done_at,
          kind: 'assignment_done',
          user: a.user,
        });
      return out;
    }),
    ...src.proposalStore
      .filter((p) => p.object === object && (p.record_id ?? p.result_id) === id)
      .flatMap((p): TimelineEvent[] => {
        const proposal = {
          id: p.id,
          operation: p.operation,
          status: p.status,
          values: p.values,
          reason: p.reason,
          note: p.note,
        };
        const base = {
          record_id: id,
          proposal,
          ...(p.transition ? { transition: p.transition } : {}),
        };
        const out: TimelineEvent[] = [
          {
            ...base,
            id: `${p.id}:proposed`,
            at: p.created_at,
            kind: 'proposed',
            user: p.proposed_by,
          },
        ];
        if (p.decided_at)
          out.push({
            ...base,
            id: `${p.id}:${p.status}`,
            at: p.decided_at,
            kind: p.status === 'approved' ? 'proposal_approved' : 'proposal_rejected',
            user: p.decided_by,
          });
        return out;
      }),
  ];
  const pageOf = (all: TimelineEvent[], o: { limit?: number; before?: string }) => {
    const sorted = [...all].sort((a, b) => (b.at + b.id).localeCompare(a.at + a.id));
    const from = o.before ? sorted.findIndex((e) => e.at + e.id < o.before!) : 0;
    const rest = from < 0 ? [] : sorted.slice(from);
    const limit = o.limit ?? 50;
    const data = rest.slice(0, limit);
    const last = data.at(-1);
    return { data, next: rest.length > limit && last ? last.at + last.id : null };
  };

  const records = o.records ?? {};
  const searchOf = (object: string): string[] => {
    const def = o.model.objects.find((d) => d.name === object);
    return def ? searchFields(def) : [];
  };
  let org = o.organisation;
  let step = o.secondStep;
  let account: AccountData | undefined =
    o.account ?? (step ? { sessions: [], events: [], password: true } : undefined);
  let rules = o.signInRules ?? { new_device_mail: true, mail: false };
  let stepRoles = o.secondStepRoles ?? [];
  const stepRequired = () => stepRoles.some((r) => r === '*' || o.roles.includes(r));
  const refuse = (status: number, target: string, code: string) =>
    Promise.reject(new SourceError(status, [{ target, code, message: `${target} refused` }]));
  const recovery = (n: number) => Array.from({ length: n }, (_, i) => `aaaa-${i + 1}`);
  const me = (): Me => ({
    user: fakeUser,
    tenant_id: 't1',
    tenant: { id: 't1', name: org?.name ?? 'Acme', ...(org ? { logo: org.logo } : {}) },
    roles: o.roles,
    lang: src.userLang,
    ...(o.studio ? { studio: true } : {}),
    ...(o.reportMails ? { mail: true } : {}),
    ...(o.integrations || o.people ? { admin: true } : {}),
    ...(account ? { account: true } : {}),
    ...(step
      ? {
          second_step: {
            available: true,
            on: step.on,
            ...(stepRequired() ? { required: true } : {}),
          },
        }
      : {}),
  });
  let seq = 0;
  let plan = o.studioPlan;
  let applied = false;
  const conflict = () =>
    new SourceError(409, [
      { target: 'version', code: 'DA004', message: 'the record was changed by someone else' },
    ]);
  const decide = (p: ProposalItem, status: 'approved' | 'rejected', more = {}) => {
    const user = { id: fakeUser.id, email: fakeUser.email, name: fakeUser.full_name };
    Object.assign(p, { status, decided_by: user, decided_at: '2026-12-20T10:00:00.000Z' }, more);
    return { ...p };
  };
  const openProposal = (id: string): ProposalItem => {
    const p = src.proposalStore.find((x) => x.id === id);
    if (!p)
      throw new SourceError(404, [{ target: 'proposal', code: 'PL024', message: 'not found' }]);
    if (p.status !== 'open')
      throw new SourceError(409, [
        { target: 'proposal', code: 'PL025', message: `proposal ${id} is already ${p.status}` },
      ]);
    return p;
  };
  /** Dynamic filter values as the server resolves them (D-194). */
  const filtered = (rows: DocLike[], p: URLSearchParams, search?: string[]) =>
    matching(o.was, rows, p, search);
  const resolved = (object: string, p: URLSearchParams) => {
    const def = o.model.objects.find((x) => x.name === object);
    return def ? resolveFilter(def, p, { userId: fakeUser.id }) : p;
  };
  /** What a field sorts by: a select by the place of its option (D-214). */
  const ranked = (object: string, field: string) => {
    const f = o.model.objects.find((x) => x.name === object)?.fields.find((x) => x.name === field);
    return (r: DocLike): unknown => {
      if (f?.type !== 'select') return r[field];
      const at = f.options!.findIndex((x) => x.value === r[field]);
      return at < 0 ? null : at;
    };
  };
  const src: FakeSource = {
    search(q: string, limit = 5) {
      src.calls.push(`_search?q=${q}`);
      const p = new URLSearchParams({ q });
      const out: SearchGroupItem[] = [];
      for (const def of o.model.objects) {
        if (!searchFields(def).length || !can(def, o.roles, 'read')) continue;
        const rows = filtered(records[def.name] ?? [], p, searchOf(def.name));
        if (!rows.length) continue;
        out.push({
          object: def.name,
          total: rows.length,
          hits: rows.slice(0, limit).map((d) => ({
            id: d.id,
            title: String((def.title_field && d[def.title_field]) || d.record_name || d.id),
            record_name: String(d.record_name ?? d.id),
          })),
        });
      }
      return Promise.resolve(out);
    },
    /** The fake user's open assignments, and every open proposal. */
    work() {
      const mine = Object.entries(src.assignmentStore).flatMap(([key, list]) => {
        const [object, record_id] = key.split('/') as [string, string];
        const def = o.model.objects.find((x) => x.name === object);
        const doc = src.records[object]?.find((r) => r.id === record_id);
        return list
          .filter((a) => a.mine && !a.done_at)
          .map((a) => ({
            ...a,
            object,
            record_id,
            title: String(doc?.[def?.title_field ?? ''] ?? doc?.record_name ?? record_id),
          }));
      });
      return Promise.resolve({
        assignments: mine.sort((a, b) =>
          (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'),
        ),
        proposals: src.proposalStore.filter((p) => p.status === 'open').map((p) => ({ ...p })),
        more: false,
      });
    },
    proposalStore: o.proposals ?? [],
    ...(o.proposals
      ? {
          proposals(q: { object?: string; id?: string; status?: string } = {}) {
            const status = q.status ?? 'open';
            return Promise.resolve(
              src.proposalStore
                .filter((p) => status === 'all' || p.status === status)
                .filter((p) => !q.object || p.object === q.object)
                .filter((p) => !q.id || p.record_id === q.id || p.result_id === q.id)
                .map((p) => ({ ...p })),
            );
          },
          async approveProposal(id: string) {
            const p = openProposal(id);
            src.writes.push(`approve ${id}`);
            try {
              let result: string | null = null;
              if (p.operation === 'insert') result = (await src.insert(p.object, p.values)).id;
              if (p.operation === 'update')
                await src.update(p.object, p.record_id!, { ...p.values, version: p.base_version! });
              if (p.operation === 'transition')
                await src.transition(p.object, p.record_id!, p.transition!, p.base_version!);
              if (p.operation === 'comment')
                result = (await src.addComment!(p.object, p.record_id!, String(p.values['body'])))
                  .id;
              return decide(p, 'approved', { result_id: result });
            } catch (e) {
              if (e instanceof SourceError && e.status === 409)
                throw new SourceError(409, [
                  {
                    target: 'proposal',
                    code: 'PL026',
                    message: `${p.object} ${p.record_id} changed after the proposal`,
                    hint: 'the record changed after it was proposed; reject it and propose again from the current record',
                  },
                ]);
              throw e;
            }
          },
          rejectProposal(id: string, note?: string) {
            const p = openProposal(id);
            src.writes.push(`reject ${id} ${note ?? ''}`.trim());
            return Promise.resolve(decide(p, 'rejected', { note: note?.trim() || null }));
          },
        }
      : {}),
    liveSubs: new Set(),
    emitLive(e) {
      for (const h of src.liveSubs) h.change(e);
    },
    reopenLive() {
      for (const h of src.liveSubs) h.open?.(true);
    },
    ...(o.live
      ? {
          live(h: LiveHandlers) {
            src.liveSubs.add(h);
            h.open?.(false);
            return () => {
              src.liveSubs.delete(h);
            };
          },
        }
      : {}),
    userLang: o.userLang ?? null,
    setLang(lang) {
      src.userLang = lang;
      return Promise.resolve();
    },
    records,
    writes: [],
    audit: [],
    commentStore: {},
    assignmentStore: {},
    calls: [],
    signedIn: o.signedIn ?? false,
    listError: o.listError,
    saved: [],
    failures: new Map(),
    trash: [],
    importEntries: {},
    undoAnswer: undefined,
    notes: [],
    me: () => (src.signedIn ? Promise.resolve(me()) : Promise.reject(unauthorized())),
    spec: () =>
      stepRequired() && !step?.on
        ? refuse(403, 'sign-in', 'AU017')
        : Promise.resolve(applied && o.appliedModel ? o.appliedModel : o.model),
    brand: () =>
      Promise.resolve({
        label: o.model.app.label,
        ...(o.model.app.theme ? { theme: o.model.app.theme } : {}),
      }),
    form: async (name: string) => {
      if (o.form?.name === name) return o.form;
      throw new SourceError(404, [{ target: 'form', code: 'AP003', message: 'no such form' }]);
    },
    sendForm: async (
      _name: string,
      values: Record<string, unknown>,
      files: Record<string, File[]>,
      tenant?: string,
    ) => o.sent?.(values, files, tenant),
    ...(org
      ? {
          organisation: () => Promise.resolve(org!),
          saveOrganisation: (texts) => {
            if (texts.email && !texts.email.includes('@'))
              return Promise.reject(
                new SourceError(422, [
                  { target: 'email', code: 'PL041', message: 'not an email address' },
                ]),
              );
            org = { ...org!, ...texts, filled: true };
            return Promise.resolve(org);
          },
          setOrganisationLogo: (file: Blob | null) => {
            org = { ...org!, filled: true, logo: file ? `tag${file.size}` : null };
            return Promise.resolve(org);
          },
          organisationLogoUrl: (tag: string) => `/logo/${tag}`,
        }
      : {}),
    ...(o.studioBroken ? { studioBroken: o.studioBroken } : {}),
    ...(o.studioPlan
      ? {
          studioPlan: () => Promise.resolve(plan!),
          studioApply: (allow: boolean) => {
            const refused = !plan!.ok && plan!.pending && !allow;
            if (refused)
              return Promise.resolve({ ...plan!, ok: false, summary: 'nothing applied' });
            const n = plan!.lines.length;
            const r = {
              ok: true,
              pending: false,
              applied: n > 0,
              lines: plan!.lines,
              summary: `${n} changes applied`,
            };
            applied = true;
            plan = { ok: true, pending: false, applied: false, lines: [], summary: 'no changes' };
            return Promise.resolve(r);
          },
        }
      : {}),
    ...(o.studio ? { studioCheck: () => Promise.resolve(o.studio!) } : {}),
    ...(o.studioModel === undefined
      ? {}
      : { studioModel: () => Promise.resolve(o.studioModel ?? null) }),
    ...(o.integrations ? integrationsFake(o.integrations) : {}),
    ...(o.people ? peopleFake(o.people, o) : {}),
    ...(o.studioFiles ? studioFake(o.studioFiles, o.studioDiagnose, o.studioRender) : {}),
    ...(o.personal ? { personal: o.personal } : {}),
    ...(o.emails ? { emails: o.emails } : {}),
    ...(o.takeOut ? { takeOut: o.takeOut } : {}),
    ...(account
      ? {
          account: {
            get: () => Promise.resolve(account!),
            endSession(id: string) {
              account = { ...account!, sessions: account!.sessions.filter((s) => s.id !== id) };
              return Promise.resolve();
            },
            endOthers() {
              account = { ...account!, sessions: account!.sessions.filter((s) => s.current) };
              return Promise.resolve();
            },
            changePassword(password: string, next: string) {
              if (password !== 'secret') return refuse(400, 'password', 'AP001');
              if (next.length < 10) return refuse(422, 'password', 'PL034');
              account = { ...account!, sessions: account!.sessions.filter((s) => s.current) };
              return Promise.resolve();
            },
            signIns: () => Promise.resolve(account!.events),
            rules: () => Promise.resolve(rules),
            setRules(on: boolean) {
              rules = { ...rules, new_device_mail: on };
              return Promise.resolve();
            },
          },
        }
      : {}),
    ...(step
      ? {
          secondStep: {
            state: () =>
              Promise.resolve({
                available: true,
                on: step!.on,
                since: step!.on ? '2026-12-01T00:00:00.000Z' : null,
                recovery_codes: step!.codes ?? 0,
                ...(stepRequired() ? { required: true } : {}),
              }),
            begin: (password: string) =>
              password === 'secret'
                ? Promise.resolve({
                    secret: 'JBSWY3DPEHPK3PXP',
                    uri: 'otpauth://totp/Acme:rita?secret=JBSWY3DPEHPK3PXP&issuer=Acme',
                  })
                : refuse(422, 'password', 'AP001'),
            confirm(code: string) {
              if (code !== '123456') return refuse(422, 'code', 'AP001');
              step = { on: true, codes: 10 };
              return Promise.resolve(recovery(10));
            },
            renewCodes(password: string, code: string) {
              if (password !== 'secret') return refuse(422, 'password', 'AP001');
              if (code !== '123456') return refuse(422, 'code', 'AP001');
              step = { on: true, codes: 10 };
              return Promise.resolve(recovery(10));
            },
            turnOff(password: string, code: string) {
              if (password !== 'secret') return refuse(422, 'password', 'AP001');
              if (code !== '123456') return refuse(422, 'code', 'AP001');
              step = { on: false };
              return Promise.resolve();
            },
            policy: () => Promise.resolve({ available: true, roles: [...stepRoles] }),
            setPolicy(roles: string[]) {
              stepRoles = roles;
              return Promise.resolve();
            },
            reset(id: string) {
              const p = o.people?.find((x) => x.id === id);
              if (p) delete p.second_step;
              return Promise.resolve();
            },
          },
        }
      : {}),
    login(email, password, _tenant, code) {
      if (password !== 'secret') {
        return Promise.reject(
          new SourceError(401, [
            { target: 'password', code: 'AU002', message: 'wrong email or password' },
          ]),
        );
      }
      if (step?.on && !code) return refuse(401, 'code', 'AU015');
      if (step?.on && code !== '123456') return refuse(401, 'code', 'AU016');
      src.signedIn = true;
      const session: Session = {
        token: 'x',
        user: { ...fakeUser, email },
        tenant: { id: 't1', name: 'Acme' },
        roles: o.roles,
      };
      return Promise.resolve(session);
    },
    ...(o.demo
      ? {
          demo: () => Promise.resolve(o.demo!),
          demoLogin: (role: string) => {
            src.signedIn = true;
            return Promise.resolve({
              token: 'demo',
              user: { ...fakeUser, email: `${role}@demo.example` },
              tenant: { id: 't1', name: 'Acme' },
              roles: [role],
            });
          },
        }
      : {}),
    logout() {
      src.signedIn = false;
      return Promise.resolve();
    },
    list(object, query = '') {
      src.calls.push(`${object}?${query}`);
      if (src.listError) return Promise.reject(src.listError);
      const p = new URLSearchParams(query);
      let rows = filtered(records[object] ?? [], resolved(object, p), searchOf(object));
      if (p.get('_assigned') === 'me')
        rows = rows.filter((r) =>
          (src.assignmentStore[`${object}/${r.id}`] ?? []).some(
            (a) => a.user.id === fakeUser.id && !a.done_at,
          ),
        );
      const sort = p.get('sort');
      if (sort) {
        const keys = sort.split(',').map((k) => ({
          desc: k.startsWith('-'),
          rank: ranked(object, k.replace(/^-/, '')),
        }));
        rows.sort((a, b) => {
          for (const { desc, rank } of keys) {
            const [x, y] = [rank(a), rank(b)];
            const c = compare(x, y);
            // Empty values are last in both directions, as in the database.
            if (c) return desc && !blank(x) && !blank(y) ? -c : c;
          }
          return 0;
        });
      }
      const limit = Number(p.get('limit') ?? 50);
      const offset = Number(p.get('offset') ?? 0);
      return Promise.resolve({
        rows: rows.slice(offset, offset + limit),
        total: rows.length,
        limit,
        offset,
        ...(p.get('_totals')
          ? {
              totals: Object.fromEntries(
                p
                  .get('_totals')!
                  .split(',')
                  .map((f) => [f, rows.reduce((n, r) => n + Number(r[f] ?? 0), 0).toFixed(2)]),
              ),
            }
          : {}),
      });
    },
    async tree(object, field, query, under) {
      const p = new URLSearchParams(query);
      const [limit, offset] = [Number(p.get('limit') ?? 50), Number(p.get('offset') ?? 0)];
      p.set('limit', '500');
      p.delete('offset');
      const all = (await src.list(object, p.toString())).rows;
      const shown = new Set<unknown>(all.map((r) => r.id));
      const above = new Map(all.map((r) => [r.id, r[field] as string | undefined]));
      const loops = all
        .map((r) => r.id)
        .filter((id) => {
          let at = above.get(id);
          for (let i = 0; at && at !== id && i < all.length; i++) at = above.get(at);
          return at === id;
        });
      const inLoop = new Set(loops);
      const rows = all.filter((r) =>
        under ? r[field] === under && !inLoop.has(r.id) : !shown.has(r[field]) || inLoop.has(r.id),
      );
      const page = rows.slice(offset, offset + limit);
      const children: Record<string, number> = {};
      for (const r of all)
        if (!inLoop.has(r.id) && page.some((x) => x.id === r[field]))
          children[String(r[field])] = (children[String(r[field])] ?? 0) + 1;
      return { rows: page, total: rows.length, limit, offset, children, loops };
    },
    aggregate(object, query) {
      src.calls.push(`${object}/_aggregate?${query}`);
      const p = new URLSearchParams(query);
      const rows = filtered(records[object] ?? [], resolved(object, p), searchOf(object));
      const measures = [...p].filter(([k]) => ['count', 'sum', 'avg', 'min', 'max'].includes(k));
      if (!measures.length) measures.push(['count', '']);
      const reached = p.get('_reached');
      if (reached) {
        // The state now, and those `was` names before it.
        const n = new Map<string, number>();
        const steps = p.get('_steps')?.split(',') ?? [];
        const final = o.model.objects.find((x) => x.name === object)?.workflow?.final ?? [];
        const last = new Map<string, [open: number, ended: number]>();
        for (const r of rows) {
          const past = o.was?.[r.id] ?? [];
          for (const s of new Set([r[reached], ...past]))
            if (typeof s === 'string') n.set(s, (n.get(s) ?? 0) + 1);
          const far = steps.findLast((s) => r[reached] === s || past.includes(s));
          if (far === undefined) continue;
          const got = last.get(far) ?? [0, 0];
          got[final.includes(String(r[reached])) ? 1 : 0]++;
          last.set(far, got);
        }
        return Promise.resolve(
          [...n].map(([key, v]) => ({
            key,
            values: [v, ...(steps.length ? (last.get(key) ?? [0, 0]) : [])],
          })),
        );
      }
      const xy = p.get('_points')?.split(',');
      if (xy)
        return Promise.resolve(
          rows
            .filter((r) => xy.every((f) => r[f] != null))
            .map((r) => ({
              key: r.id,
              title: String(r['name'] ?? r.record_name),
              values: xy.map((f) => String(r[f])),
            })),
        );
      const group = p.get('group');
      const by = p.get('by');
      const top = Number(p.get('_top'));
      if (top) {
        const plain = new URLSearchParams(p);
        plain.delete('_top');
        const got = src.aggregate(object, plain.toString());
        src.calls.pop();
        const val = (r: AggregateRow) => Number(r.values[0] ?? 0);
        return got.then((all) => {
          const sum = new Map<string | null, number>();
          for (const r of all) sum.set(r.key, (sum.get(r.key) ?? 0) + val(r));
          const keys = [...sum].sort((a, b) => b[1] - a[1]).map(([k]) => k);
          const at = (r: AggregateRow) => keys.indexOf(r.key);
          const others = all.filter((r) => at(r) >= top);
          const parts = [...new Set(others.map((r) => r.stack))];
          return [
            ...all.filter((r) => at(r) < top).sort((a, b) => at(a) - at(b)),
            ...parts.map((s) => ({
              key: null,
              others: true as const,
              ...(s === undefined ? {} : { stack: s }),
              values: [others.filter((r) => r.stack === s).reduce((n, r) => n + val(r), 0)],
            })),
          ];
        });
      }
      const across = p.get('_across');
      if (across) {
        // One key of the second group at a time.
        const [f = '', unit] = across.split(':');
        const plain = new URLSearchParams(p);
        plain.delete('_across');
        const keyOf = (r: DocLike) =>
          r[f] == null ? null : unit ? dateKey(String(r[f]), unit) : String(r[f]);
        const keep = records[object]!;
        const cells = [...new Set(rows.map(keyOf))].map((k) => {
          records[object] = keep.filter((r) => keyOf(r) === k);
          const got = src.aggregate(object, plain.toString());
          src.calls.pop();
          return got.then((all) => all.map((x) => ({ ...x, keys: [x.key, k] })));
        });
        records[object] = keep;
        return Promise.all(cells).then((x) => x.flat());
      }
      const stack = p.get('_stack');
      if (stack) {
        // One part at a time; no more than eight in the tests that use it.
        const plain = new URLSearchParams(p);
        plain.delete('_stack');
        const values = [...new Set(rows.map((r) => (r[stack] as string | null) ?? null))];
        const keep = records[object]!;
        const parts = values.map((v) => {
          records[object] = keep.filter((r) => (r[stack] ?? null) === v);
          const got = src.aggregate(object, plain.toString());
          src.calls.pop();
          return got.then((all) => all.map((x) => ({ ...x, stack: v })));
        });
        records[object] = keep;
        return Promise.all(parts).then((x) => x.flat());
      }
      const groups = new Map<string | null, DocLike[]>();
      for (const r of rows) {
        const raw = group ? r[group] : null;
        const key =
          raw === null || raw === undefined || raw === ''
            ? null
            : by
              ? dateKey(String(raw), by)
              : String(raw);
        groups.set(key, [...(groups.get(key) ?? []), r]);
      }
      if (!group && !groups.size) groups.set(null, []);
      const keys = [...groups.keys()].sort((a, b) =>
        a === null ? 1 : b === null ? -1 : a.localeCompare(b),
      );
      return Promise.resolve(
        keys.map((key) => {
          const g = groups.get(key)!;
          return {
            key,
            values: measures.map(([fn, f]) => {
              if (fn === 'count') return g.length;
              const nums = g.map((r) => Number(r[f])).filter((n) => !Number.isNaN(n));
              if (!nums.length) return null;
              const v =
                fn === 'sum' || fn === 'avg'
                  ? nums.reduce((a, b) => a + b, 0) / (fn === 'avg' ? nums.length : 1)
                  : fn === 'min'
                    ? Math.min(...nums)
                    : Math.max(...nums);
              return v.toFixed(2);
            }),
          };
        }),
      );
    },
    repeats: (object) => Promise.resolve((o.repeats ?? []).filter((r) => r.object === object)),
    repeat: (object, id) =>
      Promise.resolve(o.repeats?.find((r) => r.object === object && r.record_id === id) ?? null),
    setRepeat(object, id, input) {
      src.writes.push(`repeat ${object} ${id} ${JSON.stringify(input)}`);
      const fail = src.failures.get(id);
      if (fail) return Promise.reject(fail);
      const r: RepeatItem = {
        id: `r-${id}`,
        object,
        record_id: id,
        title: id,
        starts_on: input.next_on,
        by: { id: fakeUser.id, name: fakeUser.email },
        last_id: null,
        problem: null,
        ...input,
      };
      o.repeats = [...(o.repeats ?? []).filter((x) => x.record_id !== id), r];
      return Promise.resolve(r);
    },
    endRepeat(object, id) {
      src.writes.push(`no repeat ${object} ${id}`);
      o.repeats = (o.repeats ?? []).filter((x) => x.record_id !== id);
      return Promise.resolve();
    },
    reportMails: () => Promise.resolve([...(o.reportMails ?? [])]),
    saveReportMail(input) {
      src.writes.push(`email ${input.object}.${input.view}?${input.query} ${input.every}`);
      const list = o.reportMails!;
      const same = (m: ReportMailItem) =>
        m.object === input.object && m.view === input.view && m.query === input.query;
      const old = list.find(same);
      const m = {
        id: old?.id ?? `m${list.length + 1}`,
        next_run_at: '2026-12-28T05:00:00.000Z',
        last_sent_at: null,
        problem: null,
        ...input,
      };
      if (old) list[list.indexOf(old)] = m;
      else list.push(m);
      return Promise.resolve(m);
    },
    removeReportMail(id) {
      src.writes.push(`no email ${id}`);
      o.reportMails = o.reportMails!.filter((m) => m.id !== id);
      return Promise.resolve();
    },
    report(object, view, query) {
      src.calls.push(`_reports/${object}/${view}?${query}`);
      const v = o.model.views?.find((x) => x.object === object && x.name === view);
      if (v?.type !== 'report') return Promise.reject(new SourceError(404, []));
      const runtime = new URLSearchParams(query);
      const names = new Set([...runtime.keys()].map((k) => k.replace(/\[.*$/, '')));
      const p = new URLSearchParams();
      for (const [k, x] of new URLSearchParams(v.filter ?? ''))
        if (!names.has(k.replace(/\[.*$/, ''))) p.append(k, x);
      for (const [k, x] of runtime) p.append(k, x);
      const rows = filtered(records[object] ?? [], resolved(object, p));
      const measure = (group: DocLike[]) =>
        reportColumns(v.measures).map(({ measure: m, part }) => {
          // The years are the server's work; here only the columns stand.
          if (part) return null;
          const { fn, field: f = '', where, of } = parseMeasure(m)!;
          const only = (list: DocLike[], q: string | undefined) =>
            q ? filtered(list, resolved(object, new URLSearchParams(q))) : list;
          if (fn === 'share') {
            const all = only(group, of);
            const pct = (100 * only(all, where).length) / all.length;
            return all.length ? pct.toFixed(1) : null;
          }
          const hit = only(group, where);
          if (fn === 'count') return hit.length;
          const n = hit
            .filter((r) => r[f] !== null && r[f] !== undefined && r[f] !== '')
            .map((r) => Number(r[f]));
          if (!n.length) return null;
          const x =
            fn === 'sum' || fn === 'avg'
              ? n.reduce((a, b) => a + b, 0) / (fn === 'avg' ? n.length : 1)
              : fn === 'min'
                ? Math.min(...n)
                : Math.max(...n);
          return x.toFixed(2);
        });
      const by = (group_by: typeof v.group_by) => {
        const groups = new Map<string, { keys: (string | null)[]; rows: DocLike[] }>();
        for (const r of rows) {
          const keys = group_by.map((g) => {
            const raw = r[g.field];
            if (raw === null || raw === undefined || raw === '') return null;
            return g.by ? dateKey(String(raw), g.by) : String(raw);
          });
          const id = JSON.stringify(keys);
          groups.set(id, { keys, rows: [...(groups.get(id)?.rows ?? []), r] });
        }
        return [...groups.values()]
          .sort((a, b) => {
            for (let i = 0; i < a.keys.length; i++) {
              const c = compare(a.keys[i], b.keys[i]);
              if (c) return c;
            }
            return 0;
          })
          .map((g) => ({ keys: g.keys, values: measure(g.rows) }));
      };
      const column = v.group_by.findIndex((g) => g.field === v.columns);
      return Promise.resolve({
        object,
        view,
        filter: decodeURIComponent(p.toString()),
        rows: by(v.group_by),
        ...(column >= 0
          ? {
              cross: {
                column,
                rows: by(v.group_by.toSpliced(column, 1)),
                columns: by([v.group_by[column]!]),
              },
            }
          : {}),
        ...(v.totals ? { totals: measure(rows) } : {}),
        truncated: false,
      });
    },
    get: (object, id) => Promise.resolve(records[object]?.find((r) => r.id === id)),
    insert(object, input) {
      src.writes.push(`insert ${object} ${JSON.stringify(input)}`);
      const doc: DocLike = { ...input, id: `new${++seq}`, record_name: `NEW-${seq}`, version: 1 };
      (records[object] ??= []).push(doc);
      return Promise.resolve(doc);
    },
    update(object, id, patch) {
      src.writes.push(`update ${object} ${id} ${JSON.stringify(patch)}`);
      const fail = src.failures.get(id);
      if (fail) return Promise.reject(fail);
      const list = records[object] ?? [];
      const i = list.findIndex((r) => r.id === id);
      if (i < 0) return Promise.reject(new SourceError(404, []));
      if (list[i]!.version !== patch.version) return Promise.reject(conflict());
      const doc: DocLike = { ...list[i]!, ...patch, version: list[i]!.version + 1 };
      list[i] = doc;
      return Promise.resolve(doc);
    },
    async uploadFile(object, id, field, file, name) {
      src.writes.push(`upload ${object} ${id} ${field} ${name}`);
      const f = o.model.objects
        .find((x) => x.name === object)
        ?.fields.find((x) => x.name === field);
      const list = records[object] ?? [];
      const i = list.findIndex((r) => r.id === id);
      if (!f || i < 0) throw new SourceError(404, []);
      const max = f.max_size ?? 25 * 1024 * 1024;
      if (file.size > max)
        throw new SourceError(422, [
          {
            target: `${object}.${field}`,
            code: 'DA013',
            message: `file is ${formatSize(file.size)}, the limit is ${formatSize(max)}`,
          },
        ]);
      if (!acceptsFile(f.accept ?? [], name, file.type))
        throw new SourceError(422, [
          {
            target: `${object}.${field}`,
            code: 'DA013',
            message: `'${name}' (${file.type}) is not accepted`,
          },
        ]);
      const ref = { id: `file${++seq}`, name, size: file.size, type: file.type };
      const old = list[i]![field];
      const value = f.multiple ? [...(Array.isArray(old) ? old : []), ref] : ref;
      const doc: DocLike = { ...list[i]!, [field]: value, version: list[i]!.version + 1 };
      list[i] = doc;
      return doc;
    },
    async removeFile(object, id, field, fileId) {
      src.writes.push(`unfile ${object} ${id} ${field} ${fileId ?? ''}`.trimEnd());
      const list = records[object] ?? [];
      const i = list.findIndex((r) => r.id === id);
      if (i < 0) throw new SourceError(404, []);
      const old = list[i]![field];
      const value = Array.isArray(old)
        ? old.filter((x) => (x as { id: string }).id !== fileId)
        : null;
      const doc: DocLike = { ...list[i]!, [field]: value, version: list[i]!.version + 1 };
      list[i] = doc;
      return doc;
    },
    importFile(object, file, x) {
      // An Excel file is read by the server only.
      const csv = typeof file === 'string' ? file : '';
      src.writes.push(
        `import ${object}${x.dryRun ? ' dry' : ''}${x.upsert ? ` by ${x.upsert}` : ''}`,
      );
      return Promise.resolve(fakeImport(o.model, records, object, csv, x, () => ++seq));
    },
    imports: (object) => Promise.resolve((src.importEntries[object] ?? []).map((i) => ({ ...i }))),
    undoImport(object, id) {
      src.writes.push(`undo import ${object} ${id}`);
      const answer = src.undoAnswer ?? { ok: true, deleted: 1, reset: 0, problems: [] };
      const entry = src.importEntries[object]?.find((i) => i.id === id);
      if (entry && answer.ok)
        Object.assign(entry, {
          undone_at: '2026-12-25T10:00:00.000Z',
          undone_by: { id: fakeUser.id, name: 'Test' },
        });
      return Promise.resolve(answer);
    },
    exportUrl: (object, query, x) =>
      `/export/${object}?${[query, `format=${x.format}`, x.columns ? `columns=${x.columns.join(',')}` : '', x.lang ? `lang=${x.lang}` : ''].filter(Boolean).join('&')}`,
    reportUrl: (object, view, query, lang, format = 'xlsx') =>
      `/report/${object}/${view}?${query}&format=${format}&lang=${lang}`,
    pdfUrl: (object, id, o) =>
      `/pdf/${object}/${id}${o.view ? `/${o.view}` : ''}?lang=${o.lang}&paper=${o.paper}${o.zpl ? `&zpl=${o.zpl}` : ''}`,
    assetUrl: (path) => `/_app-assets/${path.replace(/^assets\//, '')}`,
    fileUrl: (object, id, field, fileId, small) =>
      `/files/${object}/${id}/${field}${fileId ? `/${fileId}` : ''}${small ? `?small=${small}` : ''}`,
    remove(object, id, version) {
      src.writes.push(`remove ${object} ${id} ${version}`);
      const fail = src.failures.get(id);
      if (fail) return Promise.reject(fail);
      const list = records[object] ?? [];
      const i = list.findIndex((r) => r.id === id);
      if (i >= 0 && version !== undefined && list[i]!.version !== version) {
        return Promise.reject(conflict());
      }
      if (i >= 0) {
        const [doc] = list.splice(i, 1);
        const gone = { deleted_at: '2026-12-23T10:00:00.000Z', deleted_by: fakeUser.id };
        src.trash.unshift({ object, doc: { ...doc!, ...gone } });
      }
      return Promise.resolve();
    },
    deleted(object, query = '') {
      src.calls.push(`${object}/_deleted?${query}`);
      const p = new URLSearchParams(query);
      const words = (p.get('q') ?? '').toLowerCase();
      const all = src.trash
        .filter((x) => x.object === object && JSON.stringify(x.doc).toLowerCase().includes(words))
        .map((x) => x.doc);
      const [limit, offset] = [Number(p.get('limit') ?? 50), Number(p.get('offset') ?? 0)];
      const rows = all.slice(offset, offset + limit);
      return Promise.resolve({ rows, total: all.length, limit, offset });
    },
    restore(object, id) {
      src.writes.push(`restore ${object} ${id}`);
      const fail = src.failures.get(id);
      if (fail) return Promise.reject(fail);
      const i = src.trash.findIndex((x) => x.object === object && x.doc.id === id);
      if (i < 0) return Promise.reject(new SourceError(404, []));
      const doc = { ...src.trash.splice(i, 1)[0]!.doc };
      doc.version++;
      delete doc['deleted_at'];
      delete doc['deleted_by'];
      (records[object] ??= []).push(doc);
      return Promise.resolve(doc);
    },
    transition(object, id, name, version) {
      src.writes.push(`transition ${object} ${id} ${name} ${version}`);
      const fail = src.failures.get(id);
      if (fail) return Promise.reject(fail);
      const def = o.model.objects.find((x) => x.name === object);
      const t = def?.workflow?.transitions.find((x) => x.name === name);
      const list = records[object] ?? [];
      const i = list.findIndex((r) => r.id === id);
      if (!t || i < 0) return Promise.reject(new SourceError(404, []));
      if (list[i]!.version !== version) return Promise.reject(conflict());
      const doc: DocLike = { ...list[i]!, [def!.workflow!.field]: t.to, version: version + 1 };
      list[i] = doc;
      return Promise.resolve(doc);
    },
    amend(object, id, version) {
      src.writes.push(`amend ${object} ${id} ${version}`);
      const fail = src.failures.get(id);
      if (fail) return Promise.reject(fail);
      const def = o.model.objects.find((x) => x.name === object)!;
      const list = records[object] ?? [];
      const i = list.findIndex((r) => r.id === id);
      if (i < 0) return Promise.reject(new SourceError(404, []));
      const old = list[i]!;
      const doc: DocLike = {
        ...old,
        id: `${id}-1`,
        record_name: `${old.record_name}-1`,
        version: 1,
        [def.workflow!.field]: def.workflow!.initial,
        amends: id,
      };
      list[i] = { ...old, replaced_by: doc.id, version: version + 1 };
      list.push(doc);
      return Promise.resolve(doc);
    },
    history: () => Promise.resolve(src.audit),
    comments: (object, id) => Promise.resolve([...(src.commentStore[`${object}/${id}`] ?? [])]),
    addComment(object, id, body) {
      src.writes.push(`comment ${object} ${id} ${body}`);
      const c: CommentItem = {
        id: `c${Object.values(src.commentStore).flat().length + 1}`,
        author: { id: fakeUser.id, email: fakeUser.email, name: fakeUser.full_name },
        body: body.trim(),
        mentions: [...body.matchAll(/@([\w.+-]+@[\w.-]+)/g)].map((m) => m[1]!.toLowerCase()),
        created_at: '2026-12-20T09:00:00.000Z',
        edited_at: null,
        mine: true,
      };
      (src.commentStore[`${object}/${id}`] ??= []).push(c);
      return Promise.resolve(c);
    },
    editComment(object, id, comment, body) {
      src.writes.push(`edit comment ${object} ${id} ${comment} ${body}`);
      const list = src.commentStore[`${object}/${id}`] ?? [];
      const i = list.findIndex((x) => x.id === comment);
      if (i < 0) return Promise.reject(new SourceError(404, []));
      const c = { ...list[i]!, body: body.trim(), edited_at: '2026-12-20T10:00:00.000Z' };
      list[i] = c;
      return Promise.resolve(c);
    },
    deleteComment(object, id, comment) {
      src.writes.push(`delete comment ${object} ${id} ${comment}`);
      const list = src.commentStore[`${object}/${id}`] ?? [];
      const i = list.findIndex((x) => x.id === comment);
      if (i >= 0) list.splice(i, 1);
      return Promise.resolve();
    },
    assignments: (object, id) =>
      Promise.resolve([...(src.assignmentStore[`${object}/${id}`] ?? [])]),
    assign(object, id, input) {
      src.writes.push(`assign ${object} ${id} ${input.user} ${input.due_date ?? '-'}`);
      const m = [fakeUser, ...(o.members ?? [])].find(
        (x) => x.email === input.user.toLowerCase() || x.id === input.user,
      );
      const list = (src.assignmentStore[`${object}/${id}`] ??= []);
      if (!m)
        return Promise.reject(
          new SourceError(422, [{ target: 'assignment.user', code: 'PL019', message: 'unknown' }]),
        );
      if (list.some((a) => a.user.id === m.id && !a.done_at))
        return Promise.reject(
          new SourceError(409, [{ target: 'assignment.user', code: 'PL021', message: 'twice' }]),
        );
      const a: AssignmentItem = {
        id: `a${Object.values(src.assignmentStore).flat().length + 1}`,
        user: { id: m.id, email: m.email, name: m.full_name },
        assigned_by: fakeUser.id,
        due_date: input.due_date ?? null,
        created_at: '2026-12-20T09:00:00.000Z',
        done_at: null,
        mine: m.id === fakeUser.id,
      };
      list.push(a);
      return Promise.resolve(a);
    },
    updateAssignment(object, id, assignment, patch) {
      src.writes.push(`update assignment ${object} ${id} ${assignment} ${JSON.stringify(patch)}`);
      const list = src.assignmentStore[`${object}/${id}`] ?? [];
      const i = list.findIndex((x) => x.id === assignment);
      if (i < 0) return Promise.reject(new SourceError(404, []));
      const a = {
        ...list[i]!,
        ...(patch.due_date !== undefined ? { due_date: patch.due_date } : {}),
        ...(patch.done ? { done_at: '2026-12-20T10:00:00.000Z' } : {}),
      };
      list[i] = a;
      return Promise.resolve(a);
    },
    removeAssignment(object, id, assignment) {
      src.writes.push(`remove assignment ${object} ${id} ${assignment}`);
      const list = src.assignmentStore[`${object}/${id}`] ?? [];
      const i = list.findIndex((x) => x.id === assignment);
      if (i >= 0) list.splice(i, 1);
      return Promise.resolve();
    },
    timeline(object, id, opts = {}) {
      return Promise.resolve(pageOf(eventsOf(object, id), opts));
    },
    activity(object, opts = {}) {
      const all = (records[object] ?? []).flatMap((r) => eventsOf(object, r.id));
      return Promise.resolve(pageOf(all, opts));
    },
    lookup: (object, ids) =>
      Promise.resolve((records[object] ?? []).filter((r) => ids.includes(r.id))),
    members: () => Promise.resolve([fakeUser, ...(o.members ?? [])]),
    notifications: (opts = {}) =>
      Promise.resolve(
        [...src.notes]
          .filter((n) => !opts.unread || n.read_at === null)
          .sort((a, b) => Number(a.read_at !== null) - Number(b.read_at !== null)),
      ),
    unreadCount: () => Promise.resolve(src.notes.filter((n) => n.read_at === null).length),
    markRead(id) {
      src.writes.push(`read ${id}`);
      const n = src.notes.find((x) => x.id === id);
      if (n) n.read_at ??= '2026-01-01T00:00:00Z';
      return Promise.resolve();
    },
    markAllRead() {
      src.writes.push('read all');
      for (const n of src.notes) n.read_at ??= '2026-01-01T00:00:00Z';
      return Promise.resolve();
    },
    filters: (object) =>
      Promise.resolve(
        src.saved
          .filter((f) => f.object === object && (f.mine || f.shared))
          .sort((a, b) => a.name.localeCompare(b.name)),
      ),
    saveFilter(input) {
      src.writes.push(`saveFilter ${JSON.stringify(input)}`);
      if (src.saved.some((f) => f.mine && f.object === input.object && f.name === input.name)) {
        return Promise.reject(
          new SourceError(409, [
            {
              target: 'filter.name',
              code: 'PL002',
              message: `a filter named '${input.name}' exists`,
            },
          ]),
        );
      }
      const { columns, density, ...rest } = input;
      const f: SavedFilter = {
        shared: false,
        ...rest,
        ...(columns ? { columns } : {}),
        ...(density ? { density } : {}),
        id: `sf${++seq}`,
        mine: true,
      };
      src.saved.push(f);
      return Promise.resolve(f);
    },
    updateFilter(id, patch) {
      const f = src.saved.find((x) => x.id === id && x.mine);
      if (!f) return Promise.reject(new SourceError(404, []));
      src.writes.push(`updateFilter ${id} ${JSON.stringify(patch)}`);
      Object.assign(f, patch);
      if (patch.columns === null) delete f.columns;
      if (patch.density === null) delete f.density;
      return Promise.resolve(f);
    },
    setDefaultFilter(id) {
      src.writes.push(`setDefaultFilter ${id}`);
      const f = src.saved.find((x) => x.id === id && (x.mine || x.shared));
      if (!f) return Promise.reject(new SourceError(404, []));
      for (const x of src.saved) if (x.object === f.object) x.default = x === f;
      return Promise.resolve(f);
    },
    clearDefaultFilter(object) {
      src.writes.push(`clearDefaultFilter ${object}`);
      for (const x of src.saved) if (x.object === object) x.default = false;
      return Promise.resolve();
    },
    deleteFilter(id) {
      src.writes.push(`deleteFilter ${id}`);
      src.saved = src.saved.filter((x) => !(x.id === id && x.mine));
      return Promise.resolve();
    },
  };
  return src;
}

/** The model without configured views: tests of the D-043 defaults. */
/**
 * A small stand-in for the core import (D-106): comma cells without quotes, columns by name or
 * label, required fields and upsert keys checked; writes only when every row is clean.
 */
function fakeImport(
  model: SpecModel,
  records: Record<string, DocLike[]>,
  object: string,
  csv: string,
  x: { dryRun: boolean; upsert?: string; file?: string } & ImportChoices,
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
    const skip = f && 'type' in f && (f.readonly || f.type === 'attachment');
    const close = def.fields.find((f) => k.startsWith(f.name));
    if (!f && close) return { header: h, suggested: close.name };
    return { header: h, ...(f ? { field: f.name } : {}), ...(skip ? { skipped: true } : {}) };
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

export function withoutViews(model: SpecModel): SpecModel {
  return { specVersion: model.specVersion, app: model.app, objects: model.objects };
}

/** Studio file methods over an in-memory file map; tags count writes (`v1`, `v2`, ...). */
function studioFake(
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
