// SPDX-License-Identifier: AGPL-3.0-or-later
import { localDate, type ObjectDef, type SpecModel } from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { SystemJob } from '../jobs/runner.js';
import { createNotifier, type Notifier } from '../notify/notify.js';
import { PlatformError } from '../platform/service.js';
import { DataError } from './errors.js';
import { can } from './permissions.js';
import {
  mayUpdate,
  memberWhoCanRead,
  readableRecord,
  recordTitle,
  userName,
  announce,
} from './record-access.js';
import { checkLimits, withinLimits } from './permissions.js';
import { createRecordService, type Ctx } from './records.js';
import { isUuid, uuidv7 } from './uuid.js';

export interface Assignment {
  id: string;
  object: string;
  record_id: string;
  user: { id: string; email: string; name: string | null };
  assigned_by: string | null;
  /** YYYY-MM-DD or null. */
  due_date: string | null;
  created_at: string;
  done_at: string | null;
  /** The assignment is the caller's. */
  mine: boolean;
}

/** An assignment of the caller with its record's title (faz-17/03). */
export interface MyAssignment extends Assignment {
  title: string;
}

export interface AssignInput {
  /** The assignee: email or user id. */
  user: string;
  due_date?: string | null;
}

export interface AssignmentPatch {
  due_date?: string | null;
  done?: true;
}

type Row = {
  id: string;
  object: string;
  record_id: string;
  user_id: string;
  email: string;
  full_name: string | null;
  assigned_by: string | null;
  due_date: string | Date | null;
  created_at: string | Date;
  done_at: string | Date | null;
};

const MINE_PAGE = 200;
const iso = (v: string | Date) => (v instanceof Date ? v : new Date(v)).toISOString();
const day = (v: string | Date) =>
  v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);

function dueDate(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  const text = String(v);
  const d = new Date(`${text}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(d.getTime()) || day(d) !== text)
    throw new PlatformError('assignment.due_date', 'PL008', `'${text}' is not a date YYYY-MM-DD`);
  return text;
}

/**
 * Assignments of records to members (faz-15/02a): whoever may update a record assigns,
 * changes due dates and removes; the assignee or an updater marks one done. An assignee
 * must be a member who may read the record (PL019); one open assignment per person.
 * Expects ensurePlatformSchema to have run.
 */
export function createAssignments(db: Db, model: SpecModel, opts: { notifier?: Notifier } = {}) {
  const app = model.app.name;
  const notifier = opts.notifier ?? createNotifier();
  const objectOf = (name: string): ObjectDef => {
    const def = model.objects.find((o) => o.name === name);
    if (!def) throw new DataError(name, 'DA001', `unknown object '${name}'`);
    return def;
  };
  const select = (where: ReturnType<typeof sql>) => sql`SELECT a.id, a.object, a.record_id,
      a.user_id, u.email, u.full_name, a.assigned_by, a.due_date, a.created_at, a.done_at
    FROM sd_core.assignments a JOIN sd_core.users u ON u.id = a.user_id
    WHERE a.removed_at IS NULL AND ${where}`;
  const toAssignment = (ctx: Ctx, r: Row): Assignment => ({
    id: r.id,
    object: r.object,
    record_id: r.record_id,
    user: { id: r.user_id, email: r.email, name: r.full_name },
    assigned_by: r.assigned_by,
    due_date: r.due_date ? day(r.due_date) : null,
    created_at: iso(r.created_at),
    done_at: r.done_at ? iso(r.done_at) : null,
    mine: !!ctx.userId && r.user_id === ctx.userId,
  });
  const mustUpdate = async (tx: Db, def: ObjectDef, ctx: Ctx, doc: Record<string, unknown>) => {
    if (!(await mayUpdate(tx, def, ctx, doc)))
      throw new PlatformError(
        'assignment',
        'PL022',
        `assigning needs update permission on this ${def.name}`,
      );
  };
  async function one(tx: Db, ctx: Ctx, def: ObjectDef, id: string, aid: string): Promise<Row> {
    const [r] = isUuid(aid)
      ? await tx.query<Row>(
          select(sql`a.id = ${aid} AND a.tenant_id = ${ctx.tenantId} AND a.app = ${app}
            AND a.object = ${def.name} AND a.record_id = ${id}`),
        )
      : [];
    if (!r) throw new PlatformError('assignment', 'PL020', `assignment ${aid} not found`);
    return r;
  }

  return {
    /** Open and done assignments of a record, open first, then by due date. */
    async list(ctx: Ctx, object: string, id: string): Promise<Assignment[]> {
      const def = objectOf(object);
      await readableRecord(db, model, ctx, def, id);
      const rows = await db.query<Row>(
        select(sql`a.tenant_id = ${ctx.tenantId} AND a.app = ${app} AND a.object = ${def.name}
          AND a.record_id = ${id}
          ORDER BY a.done_at IS NOT NULL, a.due_date NULLS LAST, a.created_at, a.id`),
      );
      return rows.map((r) => toAssignment(ctx, r));
    },

    /**
     * The caller's open assignments on records they may (still) read, across objects: by due
     * date, those without one last.
     */
    async mine(ctx: Ctx, limit: number): Promise<MyAssignment[]> {
      if (!ctx.userId) return [];
      const objects = model.objects
        .filter((o) => can(o, ctx.roles, 'read'))
        .filter((o) => withinLimits(ctx, o.name, 'read'))
        .map((o) => o.name);
      const records = createRecordService(db, model);
      const out: MyAssignment[] = [];
      // Records may be gone or out of reach, so pages are read until the limit is full.
      for (let offset = 0; out.length < limit; offset += MINE_PAGE) {
        const rows = await db.query<Row>(
          select(sql`a.tenant_id = ${ctx.tenantId} AND a.app = ${app} AND a.user_id = ${ctx.userId}
            AND a.done_at IS NULL AND a.object = ANY(${objects}::text[])
            ORDER BY a.due_date NULLS LAST, a.created_at, a.id LIMIT ${MINE_PAGE} OFFSET ${offset}`),
        );
        const titles = new Map<string, string>();
        for (const name of new Set(rows.map((r) => r.object))) {
          const def = objectOf(name);
          const ids = [...new Set(rows.filter((r) => r.object === name).map((r) => r.record_id))];
          const found = await records.list(ctx, name, {
            where: [{ field: 'id', op: 'in', value: ids }],
            limit: MINE_PAGE,
          });
          for (const d of found.rows) titles.set(`${name}/${d.id}`, recordTitle(def, d, d.id));
        }
        for (const r of rows) {
          const title = titles.get(`${r.object}/${r.record_id}`);
          if (title !== undefined) out.push({ ...toAssignment(ctx, r), title });
        }
        if (rows.length < MINE_PAGE) break;
      }
      return out.slice(0, limit);
    },

    async assign(ctx: Ctx, object: string, id: string, input: AssignInput): Promise<Assignment> {
      const def = objectOf(object);
      checkLimits(ctx, def.name, 'update');
      const due = dueDate(input.due_date);
      const who = String(input.user ?? '').trim();
      if (!who) throw new PlatformError('assignment.user', 'PL008', 'give the assignee email');
      return db.transaction(async (tx) => {
        const doc = await readableRecord(tx, model, ctx, def, id);
        await mustUpdate(tx, def, ctx, doc);
        const u = await memberWhoCanRead(
          tx,
          model,
          ctx,
          def,
          id,
          who.includes('@') ? { email: who } : { id: who },
        );
        if (!u)
          throw new PlatformError(
            'assignment.user',
            'PL019',
            `${who} cannot read this ${def.name}`,
          );
        const [open] = await tx.query(sql`SELECT 1 FROM sd_core.assignments
          WHERE tenant_id = ${ctx.tenantId} AND app = ${app} AND object = ${def.name}
            AND record_id = ${id} AND user_id = ${u.id} AND done_at IS NULL AND removed_at IS NULL`);
        if (open)
          throw new PlatformError('assignment.user', 'PL021', `${u.email} is already assigned`);
        const aid = uuidv7();
        await tx.query(sql`INSERT INTO sd_core.assignments
          (id, tenant_id, app, object, record_id, user_id, assigned_by, due_date)
          VALUES (${aid}, ${ctx.tenantId}, ${app}, ${def.name}, ${id}, ${u.id},
            ${ctx.userId ?? null}, ${due}::date)`);
        const by = await userName(tx, ctx.userId);
        await notifier.notify(
          tx,
          {
            tenantId: ctx.tenantId,
            userIds: [u.id],
            app,
            object: def.name,
            recordId: id,
            title: `${by ?? 'Someone'} assigned ${recordTitle(def, doc, id)} to you${due ? ` (due ${due})` : ''}`,
            link: `/${def.name}/${id}`,
          },
          ctx.userId,
        );
        await announce(tx, model, ctx, def, doc, id, 'assignment', 'add');
        return toAssignment(ctx, (await tx.query<Row>(select(sql`a.id = ${aid}`)))[0]!);
      });
    },

    /** Due date: updaters. Done: the assignee or an updater. */
    async update(ctx: Ctx, object: string, id: string, aid: string, patch: AssignmentPatch) {
      const def = objectOf(object);
      checkLimits(ctx, def.name, 'update');
      const hasDue = Object.prototype.hasOwnProperty.call(patch, 'due_date');
      const due = hasDue ? dueDate(patch.due_date) : undefined;
      if (patch.done !== undefined && patch.done !== true)
        throw new PlatformError('assignment.done', 'PL008', 'done can only be true');
      return db.transaction(async (tx) => {
        const doc = await readableRecord(tx, model, ctx, def, id);
        const r = await one(tx, ctx, def, id, aid);
        const updater = await mayUpdate(tx, def, ctx, doc);
        if (hasDue && !updater) await mustUpdate(tx, def, ctx, doc);
        if (patch.done && !updater && r.user_id !== ctx.userId)
          throw new PlatformError(
            'assignment',
            'PL022',
            'only the assignee or whoever may update the record marks it done',
          );
        if (hasDue)
          await tx.query(sql`UPDATE sd_core.assignments SET due_date = ${due ?? null}::date,
            reminded_at = NULL WHERE id = ${r.id}`);
        if (patch.done && !r.done_at)
          await tx.query(sql`UPDATE sd_core.assignments SET done_at = clock_timestamp(),
            done_by = ${ctx.userId ?? null} WHERE id = ${r.id}`);
        await announce(tx, model, ctx, def, doc, id, 'assignment', patch.done ? 'done' : 'edit');
        return toAssignment(ctx, (await tx.query<Row>(select(sql`a.id = ${r.id}`)))[0]!);
      });
    },

    /** Whoever may update the record removes an assignment (kept, marked removed). */
    async remove(ctx: Ctx, object: string, id: string, aid: string): Promise<void> {
      const def = objectOf(object);
      checkLimits(ctx, def.name, 'update');
      await db.transaction(async (tx) => {
        const doc = await readableRecord(tx, model, ctx, def, id);
        const r = await one(tx, ctx, def, id, aid);
        await mustUpdate(tx, def, ctx, doc);
        await tx.query(
          sql`UPDATE sd_core.assignments SET removed_at = clock_timestamp() WHERE id = ${r.id}`,
        );
        await announce(tx, model, ctx, def, doc, id, 'assignment', 'remove');
      });
    },
  };
}
export type Assignments = ReturnType<typeof createAssignments>;

export const REMINDER_JOB = 'sd:assignment-reminders';

/**
 * Notifies each open assignment past its due date once (due date before today in the app);
 * returns how many were reminded. Records that are gone, or that the assignee may not read any
 * more, are skipped.
 */
export async function remindOverdue(
  db: Db,
  model: SpecModel,
  now: Date,
  notifier: Notifier = createNotifier(),
): Promise<number> {
  const app = model.app.name;
  const today = localDate(now, model.app.timezone);
  const due = await db.query<{
    id: string;
    tenant_id: string;
    object: string;
    record_id: string;
    user_id: string;
    due_date: string | Date;
  }>(sql`SELECT id, tenant_id, object, record_id, user_id, due_date FROM sd_core.assignments
    WHERE app = ${app} AND done_at IS NULL AND removed_at IS NULL AND reminded_at IS NULL
      AND due_date < ${today}::date
    ORDER BY due_date, id`);
  let n = 0;
  for (const a of due) {
    const def = model.objects.find((o) => o.name === a.object);
    await db.transaction(async (tx) => {
      const doc = def
        ? await readableRecord(tx, model, { tenantId: a.tenant_id }, def, a.record_id).catch(
            () => undefined,
          )
        : undefined;
      const who = { id: a.user_id };
      const ctx: Ctx = { tenantId: a.tenant_id };
      if (def && doc && (await memberWhoCanRead(tx, model, ctx, def, a.record_id, who))) {
        await notifier.notify(tx, {
          tenantId: a.tenant_id,
          userIds: [a.user_id],
          app,
          object: def.name,
          recordId: a.record_id,
          title: `Overdue: ${recordTitle(def, doc, a.record_id)} (due ${day(a.due_date)})`,
          link: `/${def.name}/${a.record_id}`,
        });
        n++;
      }
      await tx.query(
        sql`UPDATE sd_core.assignments SET reminded_at = ${now.toISOString()} WHERE id = ${a.id}`,
      );
    });
  }
  return n;
}

/** The daily system job that sends overdue reminders (06:00 by default). */
export function assignmentReminders(
  db: Db,
  model: SpecModel,
  o: { cron?: string; notifier?: Notifier } = {},
): SystemJob {
  return {
    name: REMINDER_JOB,
    cron: o.cron ?? '0 6 * * *',
    run: async (now) => {
      await remindOverdue(db, model, now, o.notifier);
    },
  };
}
