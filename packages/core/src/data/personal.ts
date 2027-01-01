// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Everything about one person (faz-26/03a, D-268): the spec marks the fields that hold personal
 * data (`personal: true`); an admin finds the records, comments and sent emails that name
 * somebody and takes them out as one file. The search is wide on purpose (part of a word, deleted
 * records, history); a person picks which hits are the one who asked.
 */
import { personalFields, type PersonalField, type ObjectDef, type SpecModel } from '@specdesk/spec';
import { ident, join, sql, type Sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { COPY_OF, knownKeys, lineSides, writeAudit } from './audit.js';
import { recordTitle } from './record-access.js';
import { physicalOf, type Doc } from './records.js';
import { isUuid } from './uuid.js';

/** Object of the audit rows that say who took out or erased what. */
export const PERSONAL_AUDIT = '_personal';
/** Letters of the shortest search: fewer would find half the database. */
export const PERSONAL_QUERY = { min: 3, max: 200 } as const;
/** Hits shown and taken out at once. */
export const PERSONAL_LIMIT = 200;

export type PersonalPlace = 'record' | 'history' | 'comments' | 'messages' | 'proposals';

export interface PersonalHit {
  object: string;
  id: string;
  title: string;
  record_name: string;
  deleted: boolean;
  /** The id is of a proposal that made no record (yet). */
  proposal?: true;
  /** Where the words were found. */
  in: PersonalPlace[];
}

export interface PersonalFound {
  records: PersonalHit[];
  /** There are more; search for something narrower. */
  more: boolean;
  /** Accounts of the organisation with this name or address. */
  accounts: { id: string; email: string; full_name: string | null }[];
}

export interface PersonalRef {
  object: string;
  id: string;
  proposal?: boolean;
}

/** Both sides without the difference of i, ı, I and İ: AYDIN finds Aydın. */
export const personalPattern = (q: string): string =>
  `%${q
    .trim()
    .replace(/[İIı]/g, 'i')
    .toLowerCase()
    .replace(/[\\%_]/g, '\\$&')}%`;
/** Whether a text holds one of the patterns. */
export const holds = (text: Sql, patterns: readonly string[]): Sql =>
  sql`coalesce(lower(translate(${text}, 'İIı', 'iii')) LIKE ANY(${[...patterns]}::text[]), false)`;

/** Whether a proposal `p` holds one of the patterns in the keys, its own words or a message. */
export const proposalHolds = (keys: readonly string[], patterns: readonly string[]): Sql =>
  sql`(${holds(sql`p.reason`, patterns)} OR ${holds(sql`p.note`, patterns)}
    OR EXISTS (SELECT 1 FROM jsonb_each(p."values") v WHERE
      (v.key = ANY(${[...keys]}::text[]) OR p.operation IN ('comment', 'send'))
      AND ${holds(sql`v.value::text`, patterns)}))`;

/** Keys the history and proposals hold marked values under: today's names and the ones before. */
export const personalKeys = (def: ObjectDef, tables = true): string[] => {
  const names = new Set(personalFields(def).map((m) => m.field));
  return def.fields
    .filter((f) => names.has(f.name) && (tables || f.type !== 'table'))
    .flatMap((f) => [f.name, ...(f.renamed_from ? [f.renamed_from] : [])]);
};

/** Whether a row in the history (`lineSides` of `e.value`) names somebody in a marked field. */
export const inLines = (marked: readonly PersonalField[], like: readonly string[]): Sql =>
  marked.length
    ? sql`(${join(
        marked.map((m) => sql`(e.key = ${m.field} AND ${holds(sql`s.o ->> ${m.row!}`, like)})`),
        ' OR ',
      )})`
    : sql`false`;

export function createPersonalData(db: Db, model: SpecModel) {
  const { schema, tables } = physicalOf(model);
  const app = model.app.name;
  const any = (parts: Sql[]) => join(parts, ' OR ');
  const childTable = (def: ObjectDef, field: string) =>
    ident(schema, tables.find((t) => t.name === `${def.name}__${field}`)!.name);

  const accountsOf = (tenantId: string, like: string[]) =>
    db.query<{ id: string; email: string; full_name: string | null; created_at: string }>(sql`
      SELECT u.id, u.email, u.full_name, u.created_at FROM sd_core.users u
      JOIN sd_core.memberships m ON m.user_id = u.id AND m.tenant_id = ${tenantId}
      WHERE NOT u.integration AND (${holds(sql`u.email`, like)} OR ${holds(sql`u.full_name`, like)})
      ORDER BY u.email LIMIT 50`);

  return {
    /** The marked fields per object, so that a screen can say what is searched. */
    fields: model.objects
      .map((def) => ({ object: def.name, fields: personalFields(def) }))
      .filter((x) => x.fields.length),

    async find(tenantId: string, q: string): Promise<PersonalFound> {
      const like = [personalPattern(q)];
      const records: PersonalHit[] = [];
      let more = false;
      for (const def of model.objects) {
        const marked = personalFields(def);
        const table = ident(schema, def.name);
        const of = sql`tenant_id = ${tenantId} AND app = ${app} AND object = ${def.name}`;
        const own = marked
          .filter((m) => m.row === undefined)
          .map((m) => holds(sql`d.${ident(m.field)}::text`, like));
        for (const name of new Set(marked.flatMap((m) => (m.row === undefined ? [] : [m.field]))))
          own.push(sql`EXISTS (SELECT 1 FROM ${childTable(def, name)} c
            WHERE c.tenant_id = d.tenant_id AND c.parent_id = d.id AND (${any(
              marked
                .filter((m) => m.field === name && m.row !== undefined)
                .map((m) => holds(sql`c.${ident(m.row!)}::text`, like)),
            )}))`);
        const inRecord = own.length ? sql`(${any(own)})` : sql`false`;
        // Old values of the marked fields, and of fields that have gone: nobody knows any more
        // whether those were marked. Other changes may name somebody by chance.
        const keys = personalKeys(def);
        const rows = await db.query<
          Doc & {
            p_deleted: boolean;
            p_record: boolean;
            p_history: boolean;
            p_comments: boolean;
            p_messages: boolean;
            p_proposals: boolean;
          }
        >(sql`
          SELECT * FROM (SELECT d.*, d.deleted_at IS NOT NULL AS p_deleted,
            ${inRecord} AS p_record,
            d.id IN (SELECT a.record_id FROM sd_core.audit a, jsonb_each(a.changes) e
              WHERE ${of} AND (jsonb_exists_any(a.changes, ${personalKeys(def, false)}::text[])
                  OR a.changes - ${knownKeys(def)}::text[] <> '{}')
                AND (e.key = ANY(${personalKeys(def, false)}::text[])
                  OR NOT e.key = ANY(${knownKeys(def)}::text[]))
                AND ${holds(sql`e.value::text`, like)})
              OR d.id IN (SELECT a.record_id
                FROM sd_core.audit a, jsonb_each(a.changes) e, ${lineSides(sql`e.value`)}
                WHERE ${of} AND a.action <> 'erase' AND ${inLines(
                  marked.filter((m) => m.row !== undefined),
                  like,
                )})
              AS p_history,
            d.id IN (SELECT record_id FROM sd_core.comments
              WHERE ${of} AND ${holds(sql`body`, like)}) AS p_comments,
            d.id IN (SELECT record_id FROM sd_core.sendings
              WHERE ${of} AND (${holds(sql`array_to_string(recipients, ' ')`, like)}
                OR ${holds(sql`subject`, like)} OR ${holds(sql`body`, like)})) AS p_messages,
            d.id IN (SELECT coalesce(p.record_id, p.result_id) FROM sd_core.proposals p
              WHERE ${of} AND ${proposalHolds(keys, like)}) AS p_proposals
            FROM ${table} d WHERE d.tenant_id = ${tenantId}) x
          WHERE p_record OR p_history OR p_comments OR p_messages OR p_proposals
          ORDER BY created_at DESC, id LIMIT ${PERSONAL_LIMIT + 1 - records.length}`);
        for (const r of rows) {
          if (records.length === PERSONAL_LIMIT) {
            more = true;
            break;
          }
          const at: [PersonalPlace, boolean][] = [
            ['record', r.p_record],
            ['history', r.p_history],
            ['comments', r.p_comments],
            ['messages', r.p_messages],
            ['proposals', r.p_proposals],
          ];
          records.push({
            object: def.name,
            id: r.id,
            title: recordTitle(def, r, r.id),
            record_name: r.record_name,
            deleted: r.p_deleted,
            in: at.flatMap(([k, on]) => (on ? [k] : [])),
          });
        }
        if (more) break;
        // Proposed records that were never made.
        const proposed = await db.query<{ id: string; values: Record<string, unknown> }>(sql`
          SELECT p.id, p."values" FROM sd_core.proposals p
          WHERE ${of} AND p.record_id IS NULL AND p.result_id IS NULL
            AND ${proposalHolds(keys, like)}
          ORDER BY p.created_at DESC, p.id LIMIT ${PERSONAL_LIMIT + 1 - records.length}`);
        for (const p of proposed) {
          if (records.length === PERSONAL_LIMIT) {
            more = true;
            break;
          }
          const title = def.title_field ? p.values[def.title_field] : undefined;
          records.push({
            object: def.name,
            id: p.id,
            title: typeof title === 'string' && title ? title : p.id,
            record_name: '',
            deleted: false,
            proposal: true,
            in: ['proposals'],
          });
        }
        if (more) break;
      }
      const accounts = (await accountsOf(tenantId, like)).map(({ id, email, full_name }) => ({
        id,
        email,
        full_name,
      }));
      return { records, more, accounts };
    },

    /**
     * What is stored about the person in the picked records: the records with their rows, their
     * history, the comments and emails that name them, and the accounts. Files are named, not
     * included. The audit log says who took out how much, not about whom.
     */
    async takeOut(
      who: { tenantId: string; userId: string },
      q: string,
      picked: readonly PersonalRef[],
    ): Promise<Record<string, unknown>> {
      const like = [personalPattern(q)];
      const { tenantId } = who;
      const records: Record<string, unknown>[] = [];
      for (const { object, id, proposal } of picked) {
        const def = model.objects.find((o) => o.name === object);
        if (!def || !isUuid(id)) continue;
        const proposals = (which: Sql) =>
          db.query(sql`SELECT created_at, operation, status, "values", reason, note
            FROM sd_core.proposals WHERE tenant_id = ${tenantId} AND app = ${app}
              AND object = ${object} AND ${which} ORDER BY created_at, id`);
        if (proposal) {
          const found = await proposals(sql`id = ${id} AND result_id IS NULL`);
          if (found.length) records.push({ object, proposals: found });
          continue;
        }
        const [row] = await db.query<{ doc: Record<string, unknown> }>(sql`
          SELECT to_jsonb(d) - 'tenant_id' AS doc FROM ${ident(schema, object)} d
          WHERE tenant_id = ${tenantId} AND id = ${id}`);
        if (!row) continue;
        for (const f of def.fields)
          if (f.type === 'table')
            row.doc[f.name] = (
              await db.query<{ doc: Record<string, unknown> }>(sql`
                SELECT to_jsonb(c) - 'tenant_id' - 'parent_id' AS doc
                FROM ${childTable(def, f.name)} c
                WHERE tenant_id = ${tenantId} AND parent_id = ${id} ORDER BY idx`)
            ).map((r) => r.doc);
        const of = sql`tenant_id = ${tenantId} AND app = ${app} AND object = ${object}
          AND record_id = ${id}`;
        records.push({
          object,
          record: row.doc,
          history:
            await db.query(sql`SELECT at, action, changes - ${COPY_OF}::text AS changes FROM sd_core.audit
            WHERE ${of} ORDER BY at, id`),
          comments: await db.query(sql`SELECT created_at, body FROM sd_core.comments
            WHERE ${of} AND ${holds(sql`body`, like)} ORDER BY created_at, id`),
          messages: await db.query(sql`SELECT created_at, recipients, subject, body, file_name
            FROM sd_core.sendings WHERE ${of} ORDER BY created_at, id`),
          proposals: await proposals(sql`coalesce(record_id, result_id) = ${id}`),
        });
      }
      const accounts = await accountsOf(tenantId, like);
      await writeAudit(db, {
        tenantId,
        userId: who.userId,
        app,
        object: PERSONAL_AUDIT,
        recordId: who.userId,
        action: 'insert',
        changes: { taken_out: [null, records.length] },
      });
      return { app, searched_for: q.trim(), made_at: new Date().toISOString(), records, accounts };
    },
  };
}

export type PersonalData = ReturnType<typeof createPersonalData>;
