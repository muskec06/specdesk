// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Proposals (faz-15/05a, D-176, D-183): an agent proposes a change to real data; a person
 * who may make the change approves it (applied as that person) or rejects it with a note.
 */
import {
  access,
  amendBlocker,
  amendValues,
  deniedIn,
  seesLess,
  modelFor,
  type ObjectDef,
  type SpecModel,
} from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { PlatformError } from '../platform/service.js';
import { COMMENT_MAX, type Comment, type Comments } from './comments.js';
import { DataError } from './errors.js';
import { covers, withLinked } from './linked.js';
import { checkLimits, demand, seesHistory, withinLimits } from './permissions.js';
import { mayUpdate, readableRecord, recordTitle, userName } from './record-access.js';
import type { Notifier } from '../notify/notify.js';
import { proposedMessage, type Sendings } from '../notify/sendings.js';
import { withLeftOut } from './record-base.js';
import type { Ctx, Doc, RecordService } from './records.js';
import { isUuid, uuidv7 } from './uuid.js';
import { checkInput, validateRecord } from './validate.js';
import { publishLive, rowOf } from '../live/live.js';

export type ProposalOperation = 'insert' | 'update' | 'transition' | 'comment' | 'amend' | 'send';
export type ProposalStatus = 'open' | 'approved' | 'rejected';
export const PROPOSAL_OPERATIONS: readonly ProposalOperation[] = [
  'insert',
  'update',
  'transition',
  'comment',
  'amend',
  'send',
];
export const REASON_MAX = 1000;
export const PROPOSAL_LIMIT = { default: 50, max: 200 } as const;

export interface ProposalUser {
  id: string;
  email: string;
  name: string | null;
}

export interface Proposal {
  id: string;
  object: string;
  /** Null for an insert until it is approved (then see `result_id`). */
  record_id: string | null;
  operation: ProposalOperation;
  transition: string | null;
  /** The record version the change was made against (update, transition). */
  base_version: number | null;
  /** Field values, `{ body }` (comment) or `{ view, to, subject, text, lang }` (send). */
  values: Record<string, unknown>;
  reason: string;
  proposed_by: ProposalUser | null;
  status: ProposalStatus;
  decided_by: ProposalUser | null;
  decided_at: string | null;
  note: string | null;
  /** The record (insert, amend) or comment (comment) the approval made. */
  result_id: string | null;
  created_at: string;
}

export interface ProposeInput {
  object: string;
  operation: ProposalOperation;
  /** The record (update, transition, comment, amend). */
  id?: string;
  values?: Record<string, unknown>;
  /** Transition name. */
  transition?: string;
  /** Record version (update: required; transition, amend: optional). */
  version?: number;
  reason: string;
}

export interface ProposalQuery {
  object?: string;
  id?: string;
  /** Default `open`; `all` for every status. */
  status?: ProposalStatus | 'all';
  /** Only those the caller may decide (faz-17/03). */
  decidable?: boolean;
  limit?: number;
}

/** Services bound to a transaction, as the caller configures them (hooks, notifier). */
export interface ProposalServices {
  records(tx: Db): RecordService;
  comments(tx: Db): Comments;
  /** Emails a record (faz-25/05b); unset where no email is sent. */
  sendings?: (tx: Db) => Sendings;
  /** Tells the people who may decide a new proposal (faz-16/04a). */
  notifier?: Notifier;
}

const VERB: Record<ProposalOperation, string> = {
  insert: 'a new',
  update: 'a change to',
  transition: 'a transition of',
  amend: 'a correction of',
  comment: 'a comment on',
  send: 'an email with',
};

type Row = {
  id: string;
  object: string;
  record_id: string | null;
  operation: ProposalOperation;
  transition: string | null;
  base_version: number | null;
  values: Record<string, unknown>;
  reason: string;
  status: ProposalStatus;
  decided_at: string | Date | null;
  note: string | null;
  result_id: string | null;
  created_at: string | Date;
  p_id: string | null;
  p_email: string | null;
  p_name: string | null;
  d_id: string | null;
  d_email: string | null;
  d_name: string | null;
};

/** Operations whose values are not fields of the object. */
const ownValues = (op: ProposalOperation) => op === 'comment' || op === 'send';

const iso = (v: string | Date) => (v instanceof Date ? v : new Date(v)).toISOString();
const person = (id: string | null, email: string | null, name: string | null) =>
  id ? { id, email: email!, name } : null;

export function createProposals(db: Db, model: SpecModel, services: ProposalServices) {
  const app = model.app.name;

  const objectOf = (name: string): ObjectDef => {
    const def = model.objects.find((o) => o.name === name);
    if (!def) throw new DataError(name, 'DA001', `unknown object '${name}'`);
    return def;
  };
  const mayRead = (ctx: Ctx, def: ObjectDef) => {
    checkLimits(ctx, def.name, 'read');
    demand(def, ctx.roles, 'read');
  };
  const select = (where: ReturnType<typeof sql>) => sql`SELECT p.id, p.object, p.record_id,
      p.operation, p.transition, p.base_version, p."values", p.reason, p.status, p.decided_at,
      p.note, p.result_id, p.created_at,
      pu.id AS p_id, pu.email AS p_email, pu.full_name AS p_name,
      du.id AS d_id, du.email AS d_email, du.full_name AS d_name
    FROM sd_core.proposals p
    LEFT JOIN sd_core.users pu ON pu.id = p.proposed_by
    LEFT JOIN sd_core.users du ON du.id = p.decided_by
    WHERE ${where}`;
  const toProposal = (r: Row): Proposal => ({
    id: r.id,
    object: r.object,
    record_id: r.record_id,
    operation: r.operation,
    transition: r.transition,
    base_version: r.base_version,
    values: r.values,
    reason: r.reason,
    proposed_by: person(r.p_id, r.p_email, r.p_name),
    status: r.status,
    decided_by: person(r.d_id, r.d_email, r.d_name),
    decided_at: r.decided_at ? iso(r.decided_at) : null,
    note: r.note,
    result_id: r.result_id,
    created_at: iso(r.created_at),
  });
  type State = Record<string, unknown>;
  /** The record (its readers hear about it); for a new one the proposed values, as the proposer's. */
  async function recordOf(tx: Db, ctx: Ctx, r: Row): Promise<State> {
    if (!r.record_id) return { ...r.values, created_by: r.p_id };
    const def = objectOf(r.object);
    return readableRecord(tx, model, { tenantId: ctx.tenantId }, def, r.record_id);
  }

  /** Tells live clients (faz-15/05b): the record's id, or the proposal's for a new record. */
  async function announce(tx: Db, ctx: Ctx, r: Row, action: string, record: State) {
    await publishLive(tx, {
      tenant: ctx.tenantId,
      app,
      object: r.object,
      id: r.record_id ?? r.result_id ?? r.id,
      kind: 'proposal',
      action,
      by: ctx.userId ?? null,
      ...(await rowOf(tx, objectOf(r.object), [record])),
    });
  }
  const bad = (target: string, message: string) =>
    new PlatformError(`proposal.${target}`, 'PL008', message);

  /** An open proposal of the tenant and app that `ctx` may see, locked: it is decided once. */
  async function openOne(tx: Db, ctx: Ctx, id: string): Promise<Row> {
    const [r] = isUuid(id)
      ? await tx.query<Row>(
          select(sql`p.id = ${id} AND p.tenant_id = ${ctx.tenantId} AND p.app = ${app}
            FOR UPDATE OF p`),
        )
      : [];
    if (!r || !(await visible(tx, ctx, r)))
      throw new PlatformError('proposal', 'PL024', `proposal ${id} not found`);
    if (r.status !== 'open')
      throw new PlatformError('proposal', 'PL025', `proposal ${id} is already ${r.status}`);
    return r;
  }

  async function visible(tx: Db, ctx: Ctx, r: Row): Promise<boolean> {
    const def = model.objects.find((o) => o.name === r.object);
    if (!def) return false;
    try {
      mayRead(ctx, def);
      const id = r.record_id ?? (r.operation === 'insert' ? r.result_id : null);
      const doc = id ? await readableRecord(tx, model, ctx, def, id) : undefined;
      if (!ownValues(r.operation))
        if (deniedIn(def, ctx.roles, r.values) !== undefined) return false;
      if (ctx.userId && r.p_id === ctx.userId) return true;
      // The proposed values are not (yet) rows of someone with limited rows (D-195).
      if (doc) return await seesHistory(tx, def, ctx, doc);
      return access(def, ctx.roles, 'read') === 'all' || (await mayDecide(tx, ctx, def, r));
    } catch {
      return false;
    }
  }

  /** What an insert proposal would create, defaults included, for `where` rules on create. */
  function newRecord(def: ObjectDef, ctx: Ctx, values: State): State {
    const flow = def.workflow && { [def.workflow.field]: def.workflow.initial };
    return {
      ...validateRecord(def, values, 'insert').values,
      ...flow,
      created_by: ctx.userId,
    };
  }

  /** Whether `ctx` may make the proposed change (reject needs the same right). */
  async function mayDecide(tx: Db, ctx: Ctx, def: ObjectDef, r: Row): Promise<boolean> {
    if (ctx.agent) return false;
    if (!ownValues(r.operation))
      if (deniedIn(def, ctx.roles, r.values, 'write') !== undefined) return false;
    if (r.operation === 'insert')
      return withinLimits(ctx, def.name, 'create')
        ? covers(tx, def, access(def, ctx.roles, 'create'), newRecord(def, ctx, r.values), {
            userId: ctx.userId,
          })
        : false;
    const doc = await readableRecord(tx, model, ctx, def, r.record_id!);
    if (r.operation === 'amend')
      return (
        withinLimits(ctx, def.name, 'create') &&
        amendBlocker(def, doc, { ...ctx, linked: (await withLinked(tx, def, [doc]))[0]! })?.kind !==
          'role' &&
        (await covers(
          tx,
          def,
          access(def, ctx.roles, 'create'),
          newRecord(def, ctx, {
            ...amendValues(def, doc),
            ...r.values,
          }),
          { userId: ctx.userId },
        ))
      );
    return r.operation === 'comment'
      ? withinLimits(ctx, def.name, 'update')
      : mayUpdate(tx, def, ctx, doc);
  }

  /**
   * One notice per proposal to the active members who may decide it (faz-16/04a). The
   * proposer is left out unless it is an agent key: its owner may approve its work.
   */
  async function notifyDeciders(tx: Db, ctx: Ctx, def: ObjectDef, r: Row) {
    if (!services.notifier) return;
    const members = await tx.query<{ id: string; roles: string[] }>(sql`
      SELECT u.id, m.roles FROM sd_core.memberships m
      JOIN sd_core.users u ON u.id = m.user_id AND u.active
      WHERE m.tenant_id = ${ctx.tenantId} AND m.active ORDER BY u.id`);
    const ids: string[] = [];
    for (const m of members) {
      const mctx: Ctx = { tenantId: ctx.tenantId, userId: m.id, roles: m.roles };
      const may = await mayDecide(tx, mctx, def, r).catch(() => false);
      if (may) ids.push(m.id);
    }
    if (!ids.length) return;
    const who = (await userName(tx, ctx.userId)) ?? 'An agent';
    const what = r.record_id
      ? `${VERB[r.operation]} ${recordTitle(def, await readableRecord(tx, model, ctx, def, r.record_id), r.record_id)}`
      : `${VERB.insert} ${def.name}`;
    await services.notifier.notify(
      tx,
      {
        tenantId: ctx.tenantId,
        userIds: ids,
        app,
        object: def.name,
        ...(r.record_id ? { recordId: r.record_id } : {}),
        title: `${who} proposes ${what}`,
        link: '/_proposals',
      },
      ctx.agent ? undefined : ctx.userId,
    );
  }

  return {
    async propose(ctx: Ctx, input: ProposeInput): Promise<Proposal> {
      const def = objectOf(input.object);
      mayRead(ctx, def);
      const op = input.operation;
      if (!PROPOSAL_OPERATIONS.includes(op))
        throw bad('operation', `operation must be one of ${PROPOSAL_OPERATIONS.join(', ')}`);
      const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
      if (!reason || reason.length > REASON_MAX)
        throw bad('reason', `reason must be 1–${REASON_MAX} characters`);
      let values = input.values ?? {};
      if (typeof values !== 'object' || Array.isArray(values) || values === null)
        throw bad('values', 'values must be an object of field values');
      const unseen = deniedIn(def, ctx.roles, values);
      if (unseen !== undefined && !ownValues(op))
        throw new DataError(`${def.name}.${unseen}`, 'DA002', `unknown field '${unseen}'`);
      let transition: string | null = null;
      let version: number | null = null;
      let record: State = { ...values, created_by: ctx.userId };
      if (op === 'insert') {
        if (input.id !== undefined) throw bad('id', 'an insert has no id');
        checkInput(def, values, 'insert');
      } else {
        if (!input.id) throw bad('id', `${op} needs the record id`);
        const doc = await readableRecord(db, model, ctx, def, input.id);
        if (op === 'update') {
          if (!Number.isInteger(input.version))
            throw bad('version', 'update needs the version the change was made against');
          if (!Object.keys(values).length) throw bad('values', 'update needs values to change');
          checkInput(def, values, 'update');
        }
        if (op === 'transition') {
          const t = def.workflow?.transitions.find((x) => x.name === input.transition);
          if (!t)
            throw bad(
              'transition',
              `no transition '${input.transition ?? ''}' on ${def.name}` +
                (def.workflow
                  ? ` (${def.workflow.transitions.map((x) => x.name).join(', ')})`
                  : ''),
            );
          if (Object.keys(values).length) checkInput(def, values, 'update');
          transition = t.name;
        }
        if (op === 'amend') {
          const why = amendBlocker(def, doc, {});
          if (why) throw bad('operation', why.message);
          if (Object.keys(values).length) checkInput(def, values, 'update');
        }
        // What the person reads is what goes out: the default view and language are in it.
        if (op === 'send')
          values = { ...proposedMessage(modelFor(model, ctx.roles), def.name, values) };
        if (op === 'comment') {
          if (def.comments === false)
            throw new PlatformError(
              `${def.name}.comments`,
              'PL018',
              `${def.name} has comments: false`,
            );
          const body = values['body'];
          if (typeof body !== 'string' || !body.trim() || body.length > COMMENT_MAX)
            throw bad('values.body', `a comment needs body of 1–${COMMENT_MAX} characters`);
        }
        version = Number.isInteger(input.version) ? input.version! : (doc['version'] as number);
        record = seesLess(def, ctx.roles)
          ? await readableRecord(db, model, { tenantId: ctx.tenantId }, def, input.id)
          : doc;
      }
      const id = uuidv7();
      return db.transaction(async (tx) => {
        await tx.query(sql`INSERT INTO sd_core.proposals
          (id, tenant_id, app, object, record_id, operation, transition, base_version, "values",
           reason, proposed_by)
          VALUES (${id}, ${ctx.tenantId}, ${app}, ${def.name}, ${input.id ?? null}, ${op},
            ${transition}, ${version}::integer, ${JSON.stringify(values)}::jsonb, ${reason},
            ${ctx.userId ?? null})`);
        const row = (await tx.query<Row>(select(sql`p.id = ${id}`)))[0]!;
        await announce(tx, ctx, row, 'add', record);
        await notifyDeciders(tx, ctx, def, row);
        return toProposal(row);
      });
    },

    async list(ctx: Ctx, q: ProposalQuery = {}): Promise<Proposal[]> {
      if (q.object !== undefined) mayRead(ctx, objectOf(q.object));
      if (q.id !== undefined && !isUuid(q.id)) return [];
      const status = q.status ?? 'open';
      const limit = Math.min(
        Math.max(1, Math.trunc(q.limit ?? PROPOSAL_LIMIT.default)),
        PROPOSAL_LIMIT.max,
      );
      const rows = await db.query<Row>(
        select(sql`p.tenant_id = ${ctx.tenantId} AND p.app = ${app}
          ${q.object === undefined ? sql`` : sql`AND p.object = ${q.object}`}
          ${q.id === undefined ? sql`` : sql`AND (p.record_id = ${q.id} OR p.result_id = ${q.id})`}
          ${status === 'all' ? sql`` : sql`AND p.status = ${status}`}
          ORDER BY p.created_at DESC, p.id DESC LIMIT ${limit * 2}`),
      );
      const out: Proposal[] = [];
      for (const r of rows) {
        if (out.length === limit) break;
        if (!(await visible(db, ctx, r))) continue;
        if (!q.decidable || (await mayDecide(db, ctx, objectOf(r.object), r)))
          out.push(toProposal(r));
      }
      return out;
    },

    async get(ctx: Ctx, id: string): Promise<Proposal> {
      const [r] = isUuid(id)
        ? await db.query<Row>(
            select(sql`p.id = ${id} AND p.tenant_id = ${ctx.tenantId} AND p.app = ${app}`),
          )
        : [];
      if (!r || !(await visible(db, ctx, r)))
        throw new PlatformError('proposal', 'PL024', `proposal ${id} not found`);
      return toProposal(r);
    },

    /**
     * Applies the change as `ctx` (its permissions, hooks and the version check) and marks
     * the proposal approved, in one transaction. A record changed since: PL026.
     */
    async approve(
      ctx: Ctx,
      id: string,
    ): Promise<{ proposal: Proposal; record?: Doc; comment?: Comment }> {
      if (ctx.agent) checkLimits(ctx, '', 'update');
      return db.transaction(async (tx) => {
        const r = await openOne(tx, ctx, id);
        const actx: Ctx = { ...ctx, proposal: r.id };
        const records = services.records(tx);
        const doc =
          r.record_id && ['update', 'transition', 'amend'].includes(r.operation)
            ? await records.get(actx, r.object, r.record_id)
            : undefined;
        const values = doc ? withLeftOut(objectOf(r.object), r.values, doc) : r.values;
        let record: Doc | undefined;
        let comment: Comment | undefined;
        try {
          switch (r.operation) {
            case 'insert':
              record = await records.insert(actx, r.object, r.values);
              break;
            case 'update':
              record = await records.update(actx, r.object, r.record_id!, {
                ...values,
                version: r.base_version!,
              });
              break;
            case 'transition':
              record = await records.transition(
                actx,
                r.object,
                r.record_id!,
                r.transition!,
                r.base_version ?? undefined,
                { values },
              );
              break;
            case 'amend':
              record = await records.amend(
                actx,
                r.object,
                r.record_id!,
                r.base_version ?? undefined,
                { values },
              );
              break;
            case 'comment':
              comment = await services
                .comments(tx)
                .add(actx, r.object, r.record_id!, r.values['body']);
              break;
            case 'send':
              if (!services.sendings)
                throw new PlatformError('send', 'PL042', 'this server sends no email');
              await services.sendings(tx).send(actx, r.object, r.record_id!, {
                ...proposedMessage(model, r.object, r.values),
                version: r.base_version!,
              });
              break;
          }
        } catch (e) {
          if (e instanceof DataError && e.code === 'DA004')
            throw new PlatformError(
              'proposal',
              'PL026',
              `${r.object} ${r.record_id} changed after the proposal (version ${r.base_version})`,
            );
          throw e;
        }
        const result =
          r.operation === 'insert' || r.operation === 'amend' ? record!.id : (comment?.id ?? null);
        await tx.query(sql`UPDATE sd_core.proposals SET status = 'approved',
          decided_by = ${ctx.userId ?? null}, decided_at = clock_timestamp(),
          result_id = ${result} WHERE id = ${r.id}`);
        const row = (await tx.query<Row>(select(sql`p.id = ${r.id}`)))[0]!;
        await announce(tx, ctx, row, 'approve', record ?? (await recordOf(tx, ctx, r)));
        const proposal = toProposal(row);
        return { proposal, ...(record ? { record } : {}), ...(comment ? { comment } : {}) };
      });
    },

    /** Someone who may make the change rejects it; the proposal stays with the note. */
    async reject(ctx: Ctx, id: string, note?: unknown): Promise<Proposal> {
      const text = note === undefined || note === null ? null : String(note).trim() || null;
      if (text && text.length > REASON_MAX)
        throw bad('note', `note must be at most ${REASON_MAX} characters`);
      return db.transaction(async (tx) => {
        const r = await openOne(tx, ctx, id);
        const def = objectOf(r.object);
        if (!(await mayDecide(tx, ctx, def, r)))
          throw new DataError(def.name, 'PE001', `you may not decide this ${r.operation}`, {
            hint: 'a person who may make the change approves or rejects it',
          });
        await tx.query(sql`UPDATE sd_core.proposals SET status = 'rejected',
          decided_by = ${ctx.userId ?? null}, decided_at = clock_timestamp(), note = ${text}
          WHERE id = ${r.id}`);
        await announce(tx, ctx, r, 'reject', await recordOf(tx, ctx, r));
        return toProposal((await tx.query<Row>(select(sql`p.id = ${r.id}`)))[0]!);
      });
    },
  };
}
export type Proposals = ReturnType<typeof createProposals>;
