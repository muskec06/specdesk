// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  access,
  farField,
  hiddenColumns,
  hiddenFields,
  modelFor,
  type Field,
  type ObjectDef,
  type SpecModel,
} from '@specdesk/spec';
import { ident, join, sql, unsafeRaw, type Sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { PlatformError } from '../platform/service.js';
import { COPY_OF, knownKeys, type Changes, type LineChange } from './audit.js';
import { ADMIN_ROLE } from '../platform/service.js';
import { auditMisfits, type AuditMisfit } from './audit-chain.js';
import { DataError } from './errors.js';
import { oldNames, type OldNames } from './old-names.js';
import { rowCondition } from './conditions.js';
import { checkLimits, demand, historyAccess, seesHistory, type Access } from './permissions.js';
import { readableRecord } from './record-access.js';
import type { ProposalOperation } from './proposals.js';
import { physicalOf, type Ctx } from './records.js';

const unsafeCol = (alias: string) => unsafeRaw(alias);

export type TimelineKind =
  | 'create'
  | 'update'
  | 'delete'
  | 'restore'
  | 'transition'
  | 'amend'
  | 'approval'
  | 'erase'
  | 'comment'
  | 'assigned'
  | 'assignment_done'
  | 'unassigned'
  | 'sent'
  | 'proposed'
  | 'proposal_approved'
  | 'proposal_rejected';

/** A proposal on a timeline event (faz-15/05b). */
export interface TimelineProposal {
  id: string;
  operation: ProposalOperation;
  status: 'open' | 'approved' | 'rejected';
  /** Proposed values the reader may see (a comment: `{ body }`). */
  values: Record<string, unknown>;
  reason: string;
  /** Rejection note. */
  note: string | null;
}

export interface TimelineUser {
  id: string;
  email: string;
  name: string | null;
}

/** One thing that happened to a record (faz-15/03a). */
export interface TimelineEvent {
  /** Audit, comment or assignment id; assignment events add `:assigned|:done|:removed`. */
  id: string;
  at: string;
  kind: TimelineKind;
  record_id: string;
  /** Who did it; null for the system, a removed user or an unknown remover. */
  user: TimelineUser | null;
  /** Workflow transition name (kinds 'transition' and 'approval'). */
  transition?: string;
  /** What steps and options were called that the spec does not have any more. */
  names?: OldNames;
  /** Who the user stood in for (faz-24/03c). */
  behalf_of?: TimelineUser;
  /** The file of the import that did it, or that was taken back (faz-25/02b). */
  import?: string;
  /** Field → [old, new] of the fields the reader may see (create, update, transition). */
  changes?: Changes;
  /** Comment text as it reads now (kind 'comment'). */
  body?: string;
  /** The assigned person (assignment kinds). */
  assignee?: TimelineUser | null;
  due_date?: string | null;
  /** To whom the record went by email, as which file, and whether it left (kind 'sent'). */
  sending?: {
    to: string[];
    file: string;
    status: 'queued' | 'sent' | 'failed';
    /** The email of the spec that went by itself; the user is who made it go. */
    rule?: string;
  };
  /** The proposal (proposal kinds). */
  proposal?: TimelineProposal;
}

export interface TimelinePage {
  data: TimelineEvent[];
  /** Pass as `before` for the next (older) page; null on the last page. */
  next: string | null;
  /** Of one record, first page: somebody changed its history in the database itself (D-325). */
  tampered?: Pick<AuditMisfit, 'fault' | 'id' | 'at'>;
}

export const TIMELINE_LIMIT = { default: 50, max: 200 } as const;

const KIND: Record<string, TimelineKind> = {
  insert: 'create',
  update: 'update',
  delete: 'delete',
  restore: 'restore',
  transition: 'transition',
  amend: 'amend',
  approval: 'approval',
  erase: 'erase',
};

type Row = {
  id: string;
  us: string;
  at: string | Date;
  record_id: string;
  kind: string;
  user_id: string | null;
  email: string | null;
  full_name: string | null;
  transition: string | null;
  changes: Changes | string | null;
  body: string | null;
  assignee_id: string | null;
  a_email: string | null;
  a_name: string | null;
  b_id: string | null;
  b_email: string | null;
  b_name: string | null;
  file: string | null;
  due_date: string | Date | null;
  proposal: TimelineProposal | string | null;
};

/** The changed rows of a table, with the columns in `inside` alone. */
function linesOf(
  inside: readonly Field[],
  lines: readonly (LineChange | { more: number })[],
): (LineChange | { more: number })[] {
  const seen = (r: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(r).filter(([n]) => inside.some((f) => f.name === n)));
  return lines.flatMap((l): (LineChange | { more: number })[] => {
    if ('more' in l) return [l];
    const { n, was, is } = l;
    const row = { n, ...(was ? { was: seen(was) } : {}), ...(is ? { is: seen(is) } : {}) };
    // The name of a row alone is no change.
    const same = (k: string) => JSON.stringify(row.was![k]) === JSON.stringify(row.is![k]);
    return was && is && Object.keys(row.is!).every(same) ? [] : [row];
  });
}

/** Changes without the columns of tables that are not in `def`, the object as its reader sees it. */
export function seenLines(def: ObjectDef, changes: Changes): Changes {
  return Object.fromEntries(
    Object.entries(changes).flatMap(([k, c]): [string, Changes[string]][] => {
      const inside = def.fields.find((f) => f.name === k)?.fields;
      if (!inside || !Array.isArray(c) || !Array.isArray(c[2])) return [[k, c]];
      const rows = linesOf(inside, c[2]);
      return c[2].length && !rows.length ? [] : [[k, [c[0], c[1], rows]]];
    }),
  );
}

/** Field changes a reader may see: fields of the current spec that are not hidden, and the number. */
export function visibleChanges(
  def: ObjectDef,
  changes: Changes,
  /** Whether a name is of a field that has gone, for who sees those. */
  gone: (name: string) => boolean = () => false,
): Changes {
  const shown = new Set(['record_name', ...def.fields.filter((f) => !f.hidden).map((f) => f.name)]);
  const out: Changes = {};
  for (const [k, c] of Object.entries(changes)) {
    if (k === COPY_OF || (!shown.has(k) && !gone(k))) continue;
    const inside = def.fields.find((f) => f.name === k)?.fields?.filter((f) => !f.hidden);
    // Entries of a proposal are values, and those of before had the numbers of rows only.
    if (!inside || !Array.isArray(c) || !Array.isArray(c[2])) {
      out[k] = c;
      continue;
    }
    const rows = linesOf(inside, c[2]);
    // Only what is not shown changed.
    if (c[2].length && !rows.length) continue;
    out[k] = [c[0], c[1], rows];
  }
  return out;
}

/**
 * The activity of a record or of a whole object, newest first: audit rows (create, update,
 * delete, transition), comments and assignment events, paged by an opaque cursor.
 */
export function createTimeline(db: Db, model: SpecModel) {
  const app = model.app.name;
  const physical = physicalOf(model);
  const defOf = (object: string): ObjectDef => {
    const d = model.objects.find((o) => o.name === object);
    if (!d) throw new DataError(object, 'DA001', `object '${object}' is not in the spec`);
    return d;
  };

  async function page(
    ctx: Ctx,
    def: ObjectDef,
    /** Condition on `record_id` of each source. */
    records: (col: Sql) => Sql,
    opts: { limit?: number; before?: string },
    /** Records whose changes and proposals the caller sees (`seesHistory`); absent: all. */
    history?: (col: Sql) => Sql,
  ): Promise<TimelinePage> {
    const limit = Math.min(
      Math.max(1, Math.trunc(opts.limit ?? TIMELINE_LIMIT.default) || TIMELINE_LIMIT.default),
      TIMELINE_LIMIT.max,
    );
    // Each source gives its newest events only (faz-27/02): an object may have a million. `at` comes
    // once more on its own, because the comparison with two values does not use the index.
    let before: (at: Sql, id: Sql) => Sql = () => sql``;
    if (opts.before !== undefined) {
      const m = /^(\d{1,20})~([\w:-]{1,80})$/.exec(opts.before);
      if (!m) throw new PlatformError('timeline.before', 'PL023', `bad cursor '${opts.before}'`);
      const then = sql`('epoch'::timestamptz + ${m[1]!}::bigint * interval '1 microsecond')`;
      before = (at, id) => sql` AND ${at} <= ${then} AND (${at}, ${id}) < (${then}, ${m[2]!})`;
    }
    const newest = (at: Sql, id: Sql) =>
      sql`${before(at, id)} ORDER BY ${at} DESC, ${id} DESC LIMIT ${limit + 1}`;
    const hidden = hiddenFields(def, ctx.roles);
    const columns = [...hiddenColumns(def, ctx.roles)].flatMap(([t, all]) =>
      [...all].map((c) => `$."${t}"[*]."${c}"`),
    );
    const of = (a: string) =>
      sql`${unsafeCol(a)}.tenant_id = ${ctx.tenantId} AND ${unsafeCol(a)}.app = ${app}
        AND ${unsafeCol(a)}.object = ${def.name} AND ${records(sql`${unsafeCol(a)}.record_id`)}`;
    // Proposals on the record, or the insert proposal that made it (faz-15/05b).
    const ofProposal = sql`p.tenant_id = ${ctx.tenantId} AND p.app = ${app}
      AND p.object = ${def.name} AND ${records(sql`coalesce(p.record_id, p.result_id)`)}
      ${history ? sql`AND ${history(sql`coalesce(p.record_id, p.result_id)`)}` : sql``}
      ${
        // A proposal for a field the caller cannot read is not theirs to see (D-196).
        hidden.length || columns.length
          ? sql`AND (p.operation IN ('comment', 'send') OR NOT (jsonb_exists_any(p."values", ${hidden}::text[])
              ${join(
                columns.map((c) => sql` OR jsonb_path_exists(p."values", ${c}::jsonpath)`),
                '',
              )}))`
          : sql``
      }`;
    const changes = history
      ? sql`CASE WHEN ${history(sql`a.record_id`)} THEN a.changes END`
      : sql`a.changes`;
    const proposalJson = sql`jsonb_build_object('id', p.id, 'operation', p.operation,
      'status', p.status, 'values', p."values", 'reason', p.reason, 'note', p.note)`;
    const comments =
      def.comments === false
        ? sql``
        : sql` UNION ALL
      (SELECT c.id::text, c.created_at, c.record_id, 'comment', c.author_id, NULL, NULL::jsonb,
        c.body, NULL::uuid, NULL::date, NULL::jsonb
      FROM sd_core.comments c WHERE ${of('c')} AND c.deleted_at IS NULL
      ${newest(sql`c.created_at`, sql`c.id::text`)})`;
    const rows = await db.query<Row>(sql`
      WITH raw AS (
        (SELECT a.id::text AS id, a.at, a.record_id, a.action AS kind, a.user_id, a.transition,
          ${changes} AS changes, NULL::text AS body, NULL::uuid AS assignee_id, NULL::date AS due_date,
          NULL::jsonb AS proposal
        FROM sd_core.audit a WHERE ${of('a')} ${newest(sql`a.at`, sql`a.id::text`)})${comments}
        UNION ALL
        (SELECT s.id::text || ':assigned', s.created_at, s.record_id, 'assigned', s.assigned_by,
          NULL, NULL::jsonb, NULL, s.user_id, s.due_date, NULL::jsonb
        FROM sd_core.assignments s WHERE ${of('s')}
        ${newest(sql`s.created_at`, sql`(s.id::text || ':assigned')`)})
        UNION ALL
        (SELECT s.id::text || ':done', s.done_at, s.record_id, 'assignment_done', s.done_by,
          NULL, NULL::jsonb, NULL, s.user_id, s.due_date, NULL::jsonb
        FROM sd_core.assignments s WHERE ${of('s')} AND s.done_at IS NOT NULL
        ${newest(sql`s.done_at`, sql`(s.id::text || ':done')`)})
        UNION ALL
        (SELECT s.id::text || ':removed', s.removed_at, s.record_id, 'unassigned', NULL::uuid,
          NULL, NULL::jsonb, NULL, s.user_id, s.due_date, NULL::jsonb
        FROM sd_core.assignments s WHERE ${of('s')} AND s.removed_at IS NOT NULL
        ${newest(sql`s.removed_at`, sql`(s.id::text || ':removed')`)})
        UNION ALL
        (SELECT m.id::text, m.created_at, m.record_id, 'sent', m.user_id, NULL,
          jsonb_build_object('to', m.recipients, 'file', m.file_name, 'status', m.status, 'rule', m.rule),
          NULL, NULL::uuid, NULL::date, NULL::jsonb
        FROM sd_core.sendings m
          WHERE ${of('m')} AND m.status <> 'due'${history ? sql` AND ${history(sql`m.record_id`)}` : sql``}
        ${newest(sql`m.created_at`, sql`m.id::text`)})
        UNION ALL
        (SELECT p.id::text || ':proposed', p.created_at, coalesce(p.record_id, p.result_id),
          'proposed', p.proposed_by, p.transition, NULL::jsonb, NULL, NULL::uuid, NULL::date,
          ${proposalJson}
        FROM sd_core.proposals p WHERE ${ofProposal}
        ${newest(sql`p.created_at`, sql`(p.id::text || ':proposed')`)})
        UNION ALL
        (SELECT p.id::text || ':' || p.status, p.decided_at, coalesce(p.record_id, p.result_id),
          'proposal_' || p.status, p.decided_by, p.transition, NULL::jsonb, NULL, NULL::uuid,
          NULL::date, ${proposalJson}
        FROM sd_core.proposals p WHERE ${ofProposal} AND p.decided_at IS NOT NULL
        ${newest(sql`p.decided_at`, sql`(p.id::text || ':' || p.status)`)})
      ), ev AS (
        SELECT raw.*, (extract(epoch FROM raw.at) * 1000000)::bigint AS us FROM raw
      )
      SELECT ev.id, ev.us::text AS us, ev.at, ev.record_id, ev.kind, ev.user_id, ev.transition,
        ev.changes, ev.body, ev.assignee_id, ev.due_date, ev.proposal, u.email, u.full_name,
        w.email AS a_email, w.full_name AS a_name,
        b.id AS b_id, b.email AS b_email, b.full_name AS b_name,
        i.file
      FROM ev
      LEFT JOIN sd_core.users u ON u.id = ev.user_id
      LEFT JOIN sd_core.users w ON w.id = ev.assignee_id
      LEFT JOIN sd_core.audit x ON x.id = CASE
        WHEN ev.kind IN ('insert', 'update', 'delete', 'transition', 'approval') THEN ev.id::uuid END
      LEFT JOIN sd_core.users b ON b.id = x.behalf_of
      LEFT JOIN sd_core.imports i ON i.id = x.import_id
      ORDER BY ev.us DESC, ev.id DESC LIMIT ${limit + 1}`);
    const mine = modelFor(model, ctx.roles).objects;
    const seen = mine.find((o) => o.name === def.name)!;
    /** Whether the reader may see where the addresses of an email of the spec come from. */
    const seesTo = (rule: string): boolean =>
      (def.emails?.find((e) => e.name === rule)?.to ?? []).every((ref) => {
        if (!ref.includes('.')) return seen.fields.some((x) => x.name === ref);
        return (
          farField(mine, seen, ref)?.links.every(({ to }) => {
            const target = mine.find((o) => o.name === to);
            // Some of its records only: this one may not be among them.
            return target !== undefined && access(target, ctx.roles, 'read') === 'all';
          }) ?? false
        );
      });
    const more = rows.length > limit;
    const shown = rows.slice(0, limit);
    const last = shown.at(-1);
    const known = new Set(knownKeys(def));
    const gone = ctx.roles?.includes(ADMIN_ROLE) ? (k: string) => !known.has(k) : undefined;
    const events = shown.flatMap((r) => event(seen, r, seesTo, gone));
    const names = await oldNames(
      db,
      app,
      seen,
      events.map((e) => ({ ...e, ...(e.proposal ? { values: e.proposal.values } : {}) })),
    );
    return {
      data: events.map((e, i) => (names[i] ? { ...e, names: names[i] } : e)),
      next: more && last ? `${last.us}~${last.id}` : null,
    };
  }

  function event(
    def: ObjectDef,
    r: Row,
    seesTo: (rule: string) => boolean,
    gone?: (name: string) => boolean,
  ): TimelineEvent[] {
    const kind = KIND[r.kind] ?? (r.kind as TimelineKind);
    const user = (id: string | null, email: string | null, name: string | null) =>
      id && email ? { id, email, name } : null;
    const e: TimelineEvent = {
      id: r.id,
      at: (r.at instanceof Date ? r.at : new Date(r.at)).toISOString(),
      kind,
      record_id: r.record_id,
      user: user(r.user_id, r.email, r.full_name),
    };
    if (r.transition) e.transition = r.transition;
    if (r.file) e.import = r.file;
    if (r.b_id && r.b_email) e.behalf_of = { id: r.b_id, email: r.b_email, name: r.b_name };
    if (kind === 'create' || kind === 'update' || kind === 'transition' || kind === 'amend') {
      const raw = typeof r.changes === 'string' ? (JSON.parse(r.changes) as Changes) : r.changes;
      e.changes = kind === 'amend' ? (raw ?? {}) : visibleChanges(def, raw ?? {}, gone);
      // An update of hidden fields only tells the reader nothing.
      if (kind === 'update' && !Object.keys(e.changes).length) return [];
    }
    if (kind === 'comment') e.body = r.body ?? '';
    if (kind === 'sent') {
      const { rule, ...sent } = (
        typeof r.changes === 'string' ? JSON.parse(r.changes) : r.changes
      ) as Omit<NonNullable<TimelineEvent['sending']>, 'rule'> & { rule: string | null };
      e.sending = rule === null ? sent : { ...sent, to: seesTo(rule) ? sent.to : [], rule };
    }
    if (r.proposal) {
      const p = (
        typeof r.proposal === 'string' ? JSON.parse(r.proposal) : r.proposal
      ) as TimelineProposal;
      const values =
        p.operation === 'comment' || p.operation === 'send'
          ? p.values
          : visibleChanges(def, p.values as Changes);
      e.proposal = { ...p, values };
    }
    if (kind === 'assigned' || kind === 'assignment_done' || kind === 'unassigned') {
      e.assignee = user(r.assignee_id, r.a_email, r.a_name);
      e.due_date =
        r.due_date === null
          ? null
          : r.due_date instanceof Date
            ? r.due_date.toISOString().slice(0, 10)
            : String(r.due_date).slice(0, 10);
    }
    return [e];
  }

  return {
    /** Activity of one record the caller may read (DA003 otherwise), newest first. */
    async record(
      ctx: Ctx,
      object: string,
      id: string,
      opts: { limit?: number; before?: string } = {},
    ): Promise<TimelinePage> {
      const def = defOf(object);
      const doc = await readableRecord(db, model, ctx, def, id);
      const history = (await seesHistory(db, def, ctx, doc)) ? undefined : () => sql`false`;
      const shown = await page(ctx, def, (col) => sql`${col} = ${id}`, opts, history);
      if (opts.before !== undefined) return shown;
      const [bad] = await auditMisfits(
        db,
        sql`tenant_id = ${ctx.tenantId} AND app = ${app} AND object = ${object} AND record_id = ${id}`,
      );
      return bad ? { ...shown, tampered: { fault: bad.fault, id: bad.id, at: bad.at } } : shown;
    },

    /** Recent activity of the object's records the caller may read (live records only). */
    async object(
      ctx: Ctx,
      object: string,
      opts: { limit?: number; before?: string } = {},
    ): Promise<TimelinePage> {
      const def = defOf(object);
      checkLimits(ctx, object, 'read');
      const read = demand(def, ctx.roles, 'read');
      const table = physical.tables.find((t) => t.name === object && !t.parent)!;
      const within = (levels: Access[]) => {
        const conds = levels.map((a) => rowCondition(def, table, a, { userId: ctx.userId }));
        const any = conds.includes(undefined) ? sql`` : sql` AND (${join(conds as Sql[], ' OR ')})`;
        return (col: Sql) => sql`${col} IN (SELECT id FROM ${ident(physical.schema, object)}
          WHERE tenant_id = ${ctx.tenantId} AND deleted_at IS NULL${any})`;
      };
      const limited = Array.isArray(read) && read.some((r) => r.where !== undefined);
      return page(
        ctx,
        def,
        within([read]),
        opts,
        limited ? within(historyAccess(def, ctx.roles)) : undefined,
      );
    },
  };
}

export type Timeline = ReturnType<typeof createTimeline>;
