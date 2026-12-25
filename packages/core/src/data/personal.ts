// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Everything about one person (faz-26/03a, D-268): the spec marks the fields that hold personal
 * data (`personal: true`); an admin finds the records, comments and sent emails that name
 * somebody and takes them out as one file. The search is wide on purpose (part of a word, deleted
 * records, history); a person picks which hits are the one who asked.
 */
import type { Field, ObjectDef, SpecModel } from '@specdesk/spec';
import { ident, join, sql, type Sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { writeAudit } from './audit.js';
import { recordTitle } from './record-access.js';
import { physicalOf, type Doc } from './records.js';
import { isUuid } from './uuid.js';

/** Object of the audit rows that say who took out or erased what. */
export const PERSONAL_AUDIT = '_personal';
/** Letters of the shortest search: fewer would find half the database. */
export const PERSONAL_QUERY = { min: 3, max: 200 } as const;
/** Hits shown and taken out at once. */
export const PERSONAL_LIMIT = 200;

export interface PersonalField {
  field: string;
  /** A field of the rows of this table field. */
  row?: string;
}

/** The marked fields of an object; a mark on a table counts for its rows. */
export function personalFields(def: ObjectDef): PersonalField[] {
  const top = (f: Field): PersonalField[] =>
    f.type === 'table'
      ? (f.fields ?? [])
          .filter((c) => f.personal || c.personal)
          .map((c) => ({ field: f.name, row: c.name }))
      : f.personal
        ? [{ field: f.name }]
        : [];
  return def.fields.flatMap(top);
}

export type PersonalPlace = 'record' | 'history' | 'comments' | 'messages';

export interface PersonalHit {
  object: string;
  id: string;
  title: string;
  record_name: string;
  deleted: boolean;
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
}

export function createPersonalData(db: Db, model: SpecModel) {
  const { schema, tables } = physicalOf(model);
  const app = model.app.name;
  const any = (parts: Sql[]) => join(parts, ' OR ');
  // Both sides without the difference of i, ı, I and İ: AYDIN finds Aydın.
  const pattern = (q: string) =>
    `%${q
      .trim()
      .replace(/[İIı]/g, 'i')
      .toLowerCase()
      .replace(/[\\%_]/g, '\\$&')}%`;
  const childTable = (def: ObjectDef, field: string) =>
    ident(schema, tables.find((t) => t.name === `${def.name}__${field}`)!.name);

  const accountsOf = (tenantId: string, like: string) =>
    db.query<{ id: string; email: string; full_name: string | null; created_at: string }>(sql`
      SELECT u.id, u.email, u.full_name, u.created_at FROM sd_core.users u
      JOIN sd_core.memberships m ON m.user_id = u.id AND m.tenant_id = ${tenantId}
      WHERE NOT u.integration AND (lower(translate(u.email, 'İIı', 'iii')) LIKE ${like} OR lower(translate(u.full_name, 'İIı', 'iii')) LIKE ${like})
      ORDER BY u.email LIMIT 50`);

  return {
    /** The marked fields per object, so that a screen can say what is searched. */
    fields: model.objects
      .map((def) => ({ object: def.name, fields: personalFields(def) }))
      .filter((x) => x.fields.length),

    async find(tenantId: string, q: string): Promise<PersonalFound> {
      const like = pattern(q);
      const records: PersonalHit[] = [];
      let more = false;
      for (const def of model.objects) {
        const marked = personalFields(def);
        const table = ident(schema, def.name);
        const of = sql`tenant_id = ${tenantId} AND app = ${app} AND object = ${def.name}`;
        const own = marked
          .filter((m) => m.row === undefined)
          .map((m) => sql`lower(translate(d.${ident(m.field)}::text, 'İIı', 'iii')) LIKE ${like}`);
        for (const name of new Set(marked.flatMap((m) => (m.row === undefined ? [] : [m.field]))))
          own.push(sql`EXISTS (SELECT 1 FROM ${childTable(def, name)} c
            WHERE c.tenant_id = d.tenant_id AND c.parent_id = d.id AND (${any(
              marked
                .filter((m) => m.field === name && m.row !== undefined)
                .map(
                  (m) => sql`lower(translate(c.${ident(m.row!)}::text, 'İIı', 'iii')) LIKE ${like}`,
                ),
            )}))`);
        const inRecord = own.length ? sql`(${any(own)})` : sql`false`;
        // Old values of the marked fields; other changes may name somebody by chance.
        const keys = [...new Set(marked.map((m) => m.field))];
        const rows = await db.query<
          Doc & {
            p_deleted: boolean;
            p_record: boolean;
            p_history: boolean;
            p_comments: boolean;
            p_messages: boolean;
          }
        >(sql`
          SELECT * FROM (SELECT d.*, d.deleted_at IS NOT NULL AS p_deleted,
            coalesce(${inRecord}, false) AS p_record,
            d.id IN (SELECT a.record_id FROM sd_core.audit a, jsonb_each(a.changes) e
              WHERE ${of} AND e.key = ANY(${keys}::text[]) AND lower(translate(e.value::text, 'İIı', 'iii')) LIKE ${like})
              AS p_history,
            d.id IN (SELECT record_id FROM sd_core.comments
              WHERE ${of} AND lower(translate(body, 'İIı', 'iii')) LIKE ${like}) AS p_comments,
            d.id IN (SELECT record_id FROM sd_core.sendings
              WHERE ${of} AND (lower(translate(array_to_string(recipients, ' '), 'İIı', 'iii')) LIKE ${like}
                OR lower(translate(subject, 'İIı', 'iii')) LIKE ${like} OR lower(translate(body, 'İIı', 'iii')) LIKE ${like})) AS p_messages
            FROM ${table} d WHERE d.tenant_id = ${tenantId}) x
          WHERE p_record OR p_history OR p_comments OR p_messages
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
      const like = pattern(q);
      const { tenantId } = who;
      const records: Record<string, unknown>[] = [];
      for (const { object, id } of picked) {
        const def = model.objects.find((o) => o.name === object);
        if (!def || !isUuid(id)) continue;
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
          history: await db.query(sql`SELECT at, action, changes FROM sd_core.audit
            WHERE ${of} ORDER BY at, id`),
          comments: await db.query(sql`SELECT created_at, body FROM sd_core.comments
            WHERE ${of} AND lower(translate(body, 'İIı', 'iii')) LIKE ${like} ORDER BY created_at, id`),
          messages: await db.query(sql`SELECT created_at, recipients, subject, body, file_name
            FROM sd_core.sendings WHERE ${of} ORDER BY created_at, id`),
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
