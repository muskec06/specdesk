// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Imports as one thing (faz-25/02b, D-260): each is an entry with its file and counts, the audit
 * entries of its records name it, and it is taken back as a whole while nobody changed them since.
 */
import type { SpecModel } from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { faultOf } from '../db/faults.js';
import { HookError, HookFailure, hookFailed } from '../hooks/types.js';
import type { Changes } from './audit.js';
import { DataError } from './errors.js';
import { checkLimits, demand } from './permissions.js';
import { recordTitle } from './record-access.js';
import type { Ctx, RecordService } from './records.js';
import { isUuid, uuidv7 } from './uuid.js';
import { ValidationError } from './validate.js';

/** Entries a list gives, newest first. */
export const IMPORTS_LISTED = 50;
/** Problems a refused undo names. */
const PROBLEMS_MAX = 50;

export type ImportEntry = {
  id: string;
  file: string;
  inserted: number;
  updated: number;
  at: string;
  /** Who imported; null: the command line or a removed user. */
  by: { id: string; name: string } | null;
  /** When it was taken back, and by whom. */
  undone_at: string | null;
  undone_by: { id: string; name: string } | null;
};

export interface UndoResult {
  ok: boolean;
  /** Records it had made, now deleted. */
  deleted: number;
  /** Records it had changed, with their values from before. */
  reset: number;
  /** What stands in the way, by record; nothing was written then. */
  problems: { id: string; title: string; code: string; message: string }[];
}

class Rollback extends Error {}

/** Starts an entry in the transaction of the import; its writes carry the id in `ctx.import`. */
export async function startImport(
  tx: Db,
  ctx: Ctx,
  app: string,
  object: string,
  file: string,
): Promise<string> {
  const id = uuidv7();
  await tx.query(sql`INSERT INTO sd_core.imports (id, tenant_id, user_id, app, object, file)
    VALUES (${id}, ${ctx.tenantId}, ${ctx.userId ?? null}, ${app}, ${object}, ${file.slice(0, 200)})`);
  return id;
}

export async function finishImport(
  tx: Db,
  id: string,
  n: { inserted: number; updated: number },
): Promise<void> {
  await tx.query(sql`UPDATE sd_core.imports
    SET inserted = ${n.inserted}, updated = ${n.updated} WHERE id = ${id}`);
}

/** What went wrong with one record, or undefined for a fault of the server. */
function problemOf(e: unknown): { code: string; message: string } | undefined {
  if (e instanceof ValidationError) {
    const i = e.issues[0]!;
    return { code: i.code, message: `${i.target.split('.').at(-1)!} ${i.message}` };
  }
  if (e instanceof DataError || e instanceof HookFailure)
    return { code: e.code, message: e.detail };
  if (e instanceof HookError && !faultOf(e)) return { code: 'AP501', message: hookFailed(e) };
  return undefined;
}

export function createImports(db: Db, model: SpecModel, service: (tx: Db) => RecordService) {
  const app = model.app.name;
  const defOf = (object: string) => {
    const def = model.objects.find((o) => o.name === object);
    if (!def) throw new DataError(object, 'DA001', `object '${object}' is not in the spec`);
    return def;
  };
  return {
    /** The latest imports into an object, for who may import there. */
    async list(ctx: Ctx, object: string): Promise<ImportEntry[]> {
      checkLimits(ctx, object, 'create');
      demand(defOf(object), ctx.roles, 'create');
      return db.query<ImportEntry>(sql`
        SELECT i.id, i.file, i.inserted, i.updated, i.at, i.undone_at,
          CASE WHEN u.id IS NULL THEN NULL
            ELSE jsonb_build_object('id', u.id, 'name', coalesce(u.full_name, u.email)) END AS by,
          CASE WHEN w.id IS NULL THEN NULL
            ELSE jsonb_build_object('id', w.id, 'name', coalesce(w.full_name, w.email)) END AS undone_by
        FROM sd_core.imports i
        LEFT JOIN sd_core.users u ON u.id = i.user_id
        LEFT JOIN sd_core.users w ON w.id = i.undone_by
        WHERE i.tenant_id = ${ctx.tenantId} AND i.app = ${app} AND i.object = ${object}
        ORDER BY i.at DESC, i.id DESC LIMIT ${IMPORTS_LISTED}`);
    },

    /**
     * Takes an import back with the rights of `ctx`: its new records are deleted (they can be
     * restored), changed ones get their values from before. All or nothing.
     */
    async undo(ctx: Ctx, object: string, id: string): Promise<UndoResult> {
      const def = defOf(object);
      checkLimits(ctx, object, 'create');
      demand(def, ctx.roles, 'create');
      const result: UndoResult = { ok: false, deleted: 0, reset: 0, problems: [] };
      const mine = sql`tenant_id = ${ctx.tenantId} AND app = ${app} AND object = ${object}`;
      const problem = (record: string, title: string, code: string, message: string) => {
        if (result.problems.length < PROBLEMS_MAX)
          result.problems.push({ id: record, title, code, message });
      };
      try {
        await db.transaction(async (tx) => {
          const [entry] = isUuid(id)
            ? await tx.query<{ undone_at: string | null }>(sql`SELECT undone_at
                FROM sd_core.imports WHERE ${mine} AND id = ${id} FOR UPDATE`)
            : [];
          if (!entry) throw new DataError(object, 'DA003', `import ${id} not found`);
          if (entry.undone_at)
            throw new DataError(object, 'DA021', 'the import was taken back before');
          const steps = await tx.query<{ record_id: string; action: string; changes: Changes }>(
            sql`SELECT record_id, action, changes FROM sd_core.audit
              WHERE ${mine} AND import_id = ${id} ORDER BY at, id`,
          );
          const made = new Set<string>();
          const before = new Map<string, Record<string, unknown>>();
          for (const s of steps) {
            if (s.action === 'insert') made.add(s.record_id);
            if (s.action !== 'update' || made.has(s.record_id)) continue;
            const old = before.get(s.record_id) ?? {};
            // The first change of a field knows its value from before the import.
            for (const [f, [value]] of Object.entries(s.changes)) if (!(f in old)) old[f] = value;
            before.set(s.record_id, old);
          }
          const all = [...made, ...before.keys()];
          const later = new Map(
            (
              await tx.query<{ record_id: string; action: string }>(sql`
                SELECT DISTINCT ON (a.record_id) a.record_id, a.action
                FROM sd_core.audit a JOIN (SELECT record_id, max(at) AS at FROM sd_core.audit
                  WHERE ${mine} AND import_id = ${id} GROUP BY record_id) m
                  ON m.record_id = a.record_id
                WHERE a.tenant_id = ${ctx.tenantId} AND a.app = ${app} AND a.object = ${object}
                  AND a.record_id = ANY(${all}::uuid[]) AND a.at > m.at
                  AND a.import_id IS DISTINCT FROM ${id}
                ORDER BY a.record_id, a.at DESC, a.id DESC`)
            ).map((r) => [r.record_id, r.action]),
          );
          const svc = service(tx);
          const under: Ctx = { ...ctx, import: id };
          const writable = def.fields.filter(
            (f) => !f.computed && !f.readonly && f.type !== 'table' && f.type !== 'attachment',
          );
          const each = async (record: string, write: (version: number) => Promise<unknown>) => {
            if (result.problems.length >= PROBLEMS_MAX) return;
            const doc = await svc.get(under, object, record);
            const title = doc ? recordTitle(def, doc, record) : record;
            if (later.has(record))
              return problem(record, title, 'DA021', 'was changed after the import');
            if (!doc) return problem(record, record, 'DA003', 'is not there for you');
            try {
              await tx.transaction(() => write(doc.version));
            } catch (e) {
              const p = problemOf(e);
              if (!p) throw e;
              problem(record, title, p.code, p.message);
            }
          };
          for (const [record, old] of before)
            await each(record, async (version) => {
              const values = Object.fromEntries(
                writable.filter((f) => f.name in old).map((f) => [f.name, old[f.name]]),
              );
              // The file had the values the record has anyway.
              if (!Object.keys(values).length) return;
              await svc.update(under, object, record, { ...values, version });
              result.reset++;
            });
          // What was made last goes first: it may belong to an earlier one.
          for (const record of [...made].reverse())
            // One that somebody deleted by hand is not in the way.
            if (later.get(record) !== 'delete')
              await each(record, async (version) => {
                // Nobody touched it since: a state that locks it came with the file too.
                await svc.remove(under, object, record, version, { unlock: true, alone: true });
                result.deleted++;
              });
          if (result.problems.length) throw new Rollback();
          await tx.query(sql`UPDATE sd_core.imports
            SET undone_at = now(), undone_by = ${ctx.userId ?? null} WHERE id = ${id}`);
          result.ok = true;
        });
      } catch (e) {
        if (!(e instanceof Rollback)) throw e;
        result.deleted = result.reset = 0;
      }
      return result;
    },
  };
}
export type Imports = ReturnType<typeof createImports>;
