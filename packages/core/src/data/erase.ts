// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Erases one person from the records an admin picked (faz-26/03b, D-269): the marked fields get
 * nothing, or a value that fits where the spec asks for one; the records and their amounts stay.
 * What repeats the values goes too: history, comments, emails, notifications, waiting messages,
 * proposals and files. A preview does the same work and takes it back, so its numbers are exact.
 */
import { follow } from './copies.js';
import { recount } from './rollups.js';
import {
  computePlan,
  exprRefs,
  personalFields,
  type Field,
  type ObjectDef,
  type PersonalField,
  type SpecModel,
} from '@specdesk/spec';
import { ident, join, sql, type Sql } from '../db/sql.js';
import type { Db, Row } from '../db/types.js';
import { storeWithNames } from './renames.js';
import { fileKey, filesOf } from '../files/service.js';
import { discard, noteGoing } from '../files/journal.js';
import { TAKE_OUT_FOLDER, type FileStore } from '../files/store.js';
import { publishLive, rowOf } from '../live/live.js';
import { queueWebhooks } from '../notify/webhook.js';
import { COPY_OF, knownKeys, lineSides, writeAudit, type Changes } from './audit.js';
import { rewriteAudit } from './audit-chain.js';
import {
  PERSONAL_AUDIT,
  holds,
  inLines,
  personalKeys,
  personalPattern,
  proposalHolds,
  type PersonalRef,
} from './personal.js';
import { createRecordService, physicalOf, type Doc } from './records.js';
import { isUuid, uuidv7 } from './uuid.js';

const GONE = '[erased]';
/** A shorter value names nobody: it would take comments that have nothing to do with it. */
const WORD_MIN = 3;

/** What was erased, or would be. */
export interface Erased {
  /** Records whose fields were overwritten. */
  records: number;
  /** Values overwritten in them. */
  fields: number;
  /** History entries that lost values. */
  history: number;
  comments: number;
  /** Emails sent from the records. */
  messages: number;
  /** Notifications, and messages to people and programs, waiting or sent. */
  notices: number;
  proposals: number;
  files: number;
  /** Required links: they still name the linked record, which is erased on its own. */
  kept: { object: string; field: string }[];
}

/**
 * The value a marked field has once somebody is erased: nothing, or one the spec allows where it
 * is required. Undefined: the field keeps its value (a required link).
 */
export function erasedValue(f: Field, seed: string): unknown {
  if (!f.required || f.computed !== undefined) return null;
  // Digits and letters of the row's id: the same for a row, different for each.
  const tag = seed.replace(/-/g, '').slice(-10);
  const n = parseInt(tag, 16);
  switch (f.type) {
    case 'text':
    case 'longtext': {
      const text =
        f.format === 'email'
          ? `${tag}@erased.invalid`
          : f.format === 'url'
            ? `https://erased.invalid/${tag}`
            : f.format === 'phone'
              ? f.unique
                ? `000${String(n).padStart(13, '0')}`
                : '0000'
              : f.unique
                ? `${tag} ${GONE}`
                : GONE;
      return f.max_length === undefined ? text : text.slice(0, f.max_length);
    }
    case 'int':
    case 'decimal':
    case 'money': {
      const places = f.type === 'int' ? 0 : f.type === 'money' ? 2 : Math.min(f.scale ?? 6, 6);
      const step = 10 ** -places;
      const room = f.type === 'decimal' ? 10 ** ((f.precision ?? 18) - (f.scale ?? 6)) - 1 : 1e12;
      const low = Math.max(f.min ?? -room, f.gt === undefined ? -room : f.gt + step);
      const high = Math.min(f.max ?? room, f.lt === undefined ? room : f.lt - step);
      const base = Math.min(Math.max(0, low), high);
      const steps = Math.floor((high - base) / step);
      return (base + (f.unique && steps > 0 ? (n % (steps + 1)) * step : 0)).toFixed(places);
    }
    case 'bool':
      return false;
    case 'date':
    case 'datetime': {
      const day = new Date(Date.UTC(1900, 0, 1 + (f.unique ? n % 30_000 : 0))).toISOString();
      return f.type === 'date' ? day.slice(0, 10) : day;
    }
    case 'select':
      return f.options?.[0]?.value ?? null;
    case 'multiselect':
      return f.options?.length ? [f.options[0]!.value] : [];
    case 'attachment': {
      // A name without a file behind it: the form shows it, a download finds nothing.
      const none = { id: uuidv7(), name: 'erased', size: 0, type: 'application/octet-stream' };
      return f.multiple ? [none] : none;
    }
    default:
      return undefined;
  }
}

class Preview extends Error {}

export function createEraser(db: Db, model: SpecModel, store?: FileStore) {
  const files = store && storeWithNames(db, store);
  const { schema, tables } = physicalOf(model);
  const app = model.app.name;
  const count = async (tx: Db, q: Sql) => (await tx.query(q)).length;

  async function erase(
    tx: Db,
    who: { tenantId: string; userId?: string },
    /** The words that name the person; without them all marked fields go, whoever they name. */
    q: string | undefined,
    picked: readonly PersonalRef[],
    keys: string[],
  ): Promise<Erased> {
    const { tenantId } = who;
    const userId = who.userId ?? null;
    const words = q === undefined ? [] : [personalPattern(q)];
    const out: Erased = {
      records: 0,
      fields: 0,
      history: 0,
      comments: 0,
      messages: 0,
      notices: 0,
      proposals: 0,
      files: 0,
      kept: [],
    };

    /** Overwrites the marked columns of one row; tells the values that went. */
    const overwrite = async (
      def: ObjectDef,
      table: Sql,
      fields: readonly Field[],
      row: Row,
      extra: Sql,
    ): Promise<unknown[]> => {
      const gone: unknown[] = [];
      const set: Sql[] = [];
      for (const f of fields) {
        const v = row[f.name];
        if (v === null || v === undefined) continue;
        const next = erasedValue(f, String(row['id']));
        if (next === undefined) {
          if (!out.kept.some((k) => k.object === def.name && k.field === f.name))
            out.kept.push({ object: def.name, field: f.name });
          continue;
        }
        const json = f.type === 'attachment' || f.type === 'multiselect';
        const value = next !== null && json ? sql`${JSON.stringify(next)}::jsonb` : sql`${next}`;
        set.push(sql`${ident(f.name)} = ${value}`);
        if (f.type === 'text') gone.push(v);
        if (f.type === 'attachment')
          for (const x of filesOf(v)) keys.push(fileKey({ tenantId }, def.name, x.id));
        out.fields++;
      }
      if (set.length)
        await tx.query(
          sql`UPDATE ${table} SET ${join(set, ', ')}${extra} WHERE id = ${row['id'] as string}`,
        );
      return gone;
    };

    /** Takes the marked keys and the texts out of proposals; an open one is turned down. */
    const proposals = async (def: ObjectDef, which: Sql, all: string[], patterns: string[]) => {
      const marked = personalKeys(def);
      out.proposals += await count(
        tx,
        sql`UPDATE sd_core.proposals p SET
            "values" = CASE p.operation
              WHEN 'comment' THEN jsonb_build_object('body', ${GONE}::text)
              WHEN 'send' THEN p."values" || jsonb_build_object('to', '[]'::jsonb,
                'subject', ${GONE}::text, 'text', ${GONE}::text)
              ELSE p."values" - ${marked}::text[] END,
            reason = CASE WHEN ${holds(sql`p.reason`, patterns)} THEN ${GONE} ELSE p.reason END,
            note = CASE WHEN ${holds(sql`p.note`, patterns)} THEN ${GONE} ELSE p.note END,
            decided_by = CASE WHEN p.status = 'open' THEN ${userId}::uuid ELSE p.decided_by END,
            decided_at = CASE WHEN p.status = 'open' THEN clock_timestamp() ELSE p.decided_at END,
            status = CASE WHEN p.status = 'open' THEN 'rejected' ELSE p.status END
          WHERE p.tenant_id = ${tenantId} AND p.app = ${app} AND p.object = ${def.name} AND ${which}
            AND (${proposalHolds(marked, patterns)}
              OR (p.operation NOT IN ('comment', 'send') AND jsonb_exists_any(p."values", ${all}::text[])))
          RETURNING p.id`,
      );
    };

    /** Emails and notices about some records that name the person; one that waits is not sent. */
    const messages = async (of: Sql, patterns: string[]) => {
      const sent = await tx.query<{ outbox_id: string | null }>(sql`
        UPDATE sd_core.sendings SET recipients = ARRAY[${GONE}], subject = ${GONE}, body = ${GONE},
          status = CASE status WHEN 'queued' THEN 'failed' ELSE status END
        WHERE ${of} AND (${holds(sql`array_to_string(recipients, ' ')`, patterns)}
          OR ${holds(sql`subject`, patterns)} OR ${holds(sql`body`, patterns)})
        RETURNING outbox_id`);
      out.messages += sent.length;
      out.notices += await count(
        tx,
        sql`DELETE FROM sd_core.notifications
          WHERE ${of} AND (${holds(sql`title`, patterns)} OR EXISTS (
            SELECT 1 FROM jsonb_path_query(words, 'strict $.**') x
            WHERE ${holds(sql`x #>> '{}'`, patterns)}))
          RETURNING id`,
      );
      // What a report told about, under a name it groups by.
      await tx.query(sql`DELETE FROM sd_core.watches
        WHERE tenant_id = ${tenantId} AND app = ${app} AND ${holds(sql`key`, patterns)}`);
      await tx.query(sql`DELETE FROM sd_core.signal_alerts
        WHERE tenant_id = ${tenantId} AND app = ${app} AND ${holds(sql`key`, patterns)}`);
      await tx.query(sql`DELETE FROM sd_core.signal_key_silence
        WHERE tenant_id = ${tenantId} AND app = ${app} AND ${holds(sql`key`, patterns)}`);
      return sent;
    };

    const gone: { object: string; before: Doc; after: Doc; patterns: string[] }[] = [];
    for (const { object, id, proposal } of picked) {
      const def = model.objects.find((o) => o.name === object);
      if (!def || !isUuid(id)) continue;
      if (proposal) {
        await proposals(def, sql`p.id = ${id} AND p.result_id IS NULL`, [], words);
        continue;
      }
      const table = sql`${ident(schema, object)}`;
      const [before] = await tx.query<Doc>(
        sql`SELECT * FROM ${table} WHERE id = ${id} AND tenant_id = ${tenantId} FOR UPDATE`,
      );
      if (!before) continue;
      const of = sql`tenant_id = ${tenantId} AND app = ${app} AND object = ${object}
        AND record_id = ${id}`;
      const marked = personalFields(def);
      const pick = (fields: readonly Field[], names: PersonalField[]) =>
        fields.filter((f) => names.some((m) => (m.row ?? m.field) === f.name));
      const naming = (alias: Sql, names: string[]) =>
        join(
          names.map((n) => holds(sql`${alias}.${ident(n)}::text`, words)),
          ' OR ',
        );
      const patterns = [...words];
      const also = (values: readonly unknown[]) => {
        for (const v of values)
          if (typeof v === 'string' && v.trim().length >= WORD_MIN)
            patterns.push(personalPattern(v));
      };
      const erased: string[] = [];

      // The record's own fields go together: a name without its address is still that person.
      const top = pick(
        def.fields,
        marked.filter((m) => m.row === undefined),
      );
      const hit =
        top.length > 0 &&
        (q === undefined ||
          (
            await tx.query(
              sql`SELECT 1 FROM ${table} d WHERE d.id = ${id} AND (${naming(
                sql`d`,
                top.map((f) => f.name),
              )})`,
            )
          ).length > 0);
      if (hit) {
        const had = out.fields;
        also(await overwrite(def, table, top, before, sql``));
        if (out.fields > had) erased.push(...top.map((f) => f.name));
      }
      /** Marked fields of a table that are worked out from what was erased above, directly or not. */
      const following = (f: Field, cols: readonly Field[]): Field[] => {
        const gone = new Set(hit ? top.map((x) => `${object}.${x.name}`) : []);
        const steps = computePlan(def).rows.get(f.name) ?? [];
        const out = steps.filter((s) => {
          const reads = exprRefs(s.expr).some((r) => gone.has(r));
          if (reads) gone.add(s.field.name);
          return reads;
        });
        return cols.filter((c) => out.some((s) => s.field.name === c.name));
      };
      // Of the rows, those that name the person: the others are about somebody else.
      for (const f of def.fields.filter((x) => x.type === 'table')) {
        const cols = pick(
          f.fields ?? [],
          marked.filter((m) => m.field === f.name && m.row !== undefined),
        );
        if (!cols.length) continue;
        const child = sql`${ident(schema, tables.find((t) => t.name === `${object}__${f.name}`)!.name)}`;
        const rows = await tx.query(sql`SELECT * FROM ${child} d WHERE d.tenant_id = ${tenantId}
          AND d.parent_id = ${id} ${
            q === undefined
              ? sql``
              : sql`AND (${naming(
                  sql`d`,
                  cols.map((c) => c.name),
                )})`
          }`);
        const had = out.fields;
        for (const r of rows) also(await overwrite(def, child, cols, r, sql``));
        const copies = q === undefined ? [] : following(f, cols);
        if (copies.length)
          for (const r of await tx.query(
            sql`SELECT * FROM ${child} WHERE tenant_id = ${tenantId} AND parent_id = ${id}`,
          ))
            also(await overwrite(def, child, copies, r, sql``));
        if (out.fields > had) erased.push(f.name);
      }

      // The history loses the old values when they name the person or the record does no more.
      // Of a table with marked fields only the numbers of rows stay.
      // Whether a field that has gone was marked nobody knows any more: it goes with them.
      const past = await tx.query<{ key: string }>(sql`SELECT DISTINCT e.key
        FROM sd_core.audit a, jsonb_object_keys(a.changes) e(key)
        WHERE ${of} AND a.action <> 'erase' AND NOT e.key = ANY(${[...knownKeys(def), COPY_OF]}::text[])`);
      const own = top.flatMap((f) => [f.name, ...(f.renamed_from ? [f.renamed_from] : [])]);
      const names = async (keys: string[]) =>
        keys.length
          ? (
              await tx.query<{ key: string }>(sql`SELECT DISTINCT e.key
                FROM sd_core.audit a, jsonb_each(a.changes) e
                WHERE ${of} AND a.action <> 'erase' AND e.key = ANY(${keys}::text[])
                  AND ${holds(sql`e.value::text`, words)}`)
            ).map((r) => r.key)
          : [];
      const lost = past.map((k) => k.key);
      const theirs = q === undefined || erased.length > 0 || (await names(own)).length > 0;
      // The words in a field that has gone may be chance: then only that one goes.
      const pastNames = theirs ? lost : await names(lost);
      const was = [...own, ...pastNames];
      const inRows = marked.filter((m) => m.row !== undefined);
      const wasRows = [...new Set(inRows.map((m) => m.field))];
      const old = await tx.query<{ id: string; changes: Changes }>(sql`
        SELECT a.id, a.changes FROM sd_core.audit a WHERE ${of} AND a.action <> 'erase'
          AND (jsonb_exists_any(a.changes, ${was}::text[]) OR EXISTS (
            SELECT 1 FROM jsonb_each(a.changes) e
            WHERE e.key = ANY(${wasRows}::text[]) AND e.value -> 2 IS NOT NULL))
        ORDER BY a.at, a.id`);
      // The rows that name the person, as they were: what else they said is theirs too.
      const sides =
        old.length && inRows.length
          ? await tx.query<{ o: Record<string, unknown> }>(sql`SELECT s.o
              FROM sd_core.audit a, jsonb_each(a.changes) e, ${lineSides(sql`e.value`)}
              WHERE ${of} AND a.action <> 'erase' AND (${
                q === undefined
                  ? sql`e.key = ANY(${wasRows}::text[]) AND s.o IS NOT NULL`
                  : inLines(inRows, words)
              })`)
          : [];
      if (old.length && (theirs || sides.length || pastNames.length)) {
        const whole = theirs || sides.length > 0;
        for (const a of whole ? old : [])
          for (const f of top)
            for (const key of [f.name, f.renamed_from ?? '']) {
              const pair = a.changes[key] ?? [];
              if (f.type === 'text') also(pair);
              if (f.type === 'attachment')
                for (const v of pair)
                  // The file the record still has stays with it.
                  for (const x of filesOf(v))
                    if (hit || !filesOf(before[f.name]).some((y) => y.id === x.id))
                      keys.push(fileKey({ tenantId }, object, x.id));
            }
        for (const { o } of sides)
          for (const m of inRows) {
            const f = def.fields
              .find((x) => x.name === m.field)!
              .fields!.find((x) => x.name === m.row)!;
            if (f.type === 'text') also([o[f.name]]);
          }
        const going = whole ? was : pastNames;
        const numbers = whole ? wasRows : [];
        out.history += await rewriteAudit(tx, of, () =>
          tx.query(sql`UPDATE sd_core.audit SET changes = (
              SELECT coalesce(jsonb_object_agg(e.key, CASE WHEN e.key = ANY(${numbers}::text[])
                THEN e.value - 2 ELSE e.value END), '{}')
              FROM jsonb_each(changes) e WHERE NOT (e.key = ANY(${going}::text[])))
            WHERE id = ANY(${old.map((a) => a.id)}::uuid[]) RETURNING id`),
        );
      }

      const comments = await count(
        tx,
        sql`UPDATE sd_core.comments SET body = ${GONE}
          WHERE ${of} AND ${holds(sql`body`, patterns)} RETURNING id`,
      );
      out.comments += comments;
      const sent = await messages(of, patterns);
      // Emails and webhook calls about the record. One that waits is not sent any more.
      const boxes = sent.flatMap((s) => (s.outbox_id ? [s.outbox_id] : []));
      // The PDF of an email that waits, or did not go, shows the record as it was.
      if (erased.length) {
        const waiting = await tx.query<{ outbox_id: string }>(sql`
          UPDATE sd_core.sendings SET status = 'failed'
          WHERE ${of} AND outbox_id IN (SELECT o.id FROM sd_core.outbox o
            WHERE o.tenant_id = ${tenantId} AND o.file IS NOT NULL)
            AND NOT (outbox_id = ANY(${boxes}::uuid[]))
          RETURNING outbox_id`);
        boxes.push(...waiting.map((s) => s.outbox_id));
        out.messages += waiting.length;
      }
      await tx.query(sql`DELETE FROM sd_core.outbox WHERE id = ANY(${boxes}::uuid[])`);
      out.notices += await count(
        tx,
        sql`DELETE FROM sd_core.outbox WHERE tenant_id = ${tenantId}
          AND (strpos(coalesce(link, ''), ${id}) > 0 OR strpos(body, ${id}) > 0)
          AND (${holds(sql`subject`, patterns)} OR ${holds(sql`body`, patterns)}
            OR ${holds(sql`response`, patterns)}) RETURNING id`,
      );
      await proposals(
        def,
        sql`coalesce(p.record_id, p.result_id) = ${id}`,
        hit ? personalKeys(def) : [],
        patterns,
      );

      if (erased.length) {
        // Notices of other records said the title of this one (D-370), and so did their emails.
        const named = await tx.query<{ id: string; record_id: string | null }>(sql`
          DELETE FROM sd_core.notifications n
          WHERE n.tenant_id = ${tenantId} AND n.app = ${app} AND EXISTS (
            SELECT 1 FROM jsonb_object_keys(coalesce(n.words -> 'linked', '{}'::jsonb)) k
            WHERE n.words -> 'values' ->> k = ${id})
          RETURNING n.id, n.record_id`);
        out.notices += named.length;
        const about = named.flatMap((n) => n.record_id ?? []);
        if (about.length)
          out.notices += await count(
            tx,
            sql`DELETE FROM sd_core.outbox WHERE tenant_id = ${tenantId}
              AND EXISTS (SELECT 1 FROM unnest(${about}::text[]) x
                WHERE strpos(coalesce(link, ''), x) > 0 OR strpos(body, x) > 0)
              AND (${holds(sql`subject`, patterns)} OR ${holds(sql`body`, patterns)})
              RETURNING id`,
          );
        out.records++;
        // An open form must not write the name back; approvals given so far still count.
        const [after] = await tx.query<Doc>(sql`UPDATE ${table} SET version = version + 1,
          updated_at = now(), updated_by = ${userId} WHERE id = ${id} RETURNING *`);
        gone.push({ object, before, after: after!, patterns });
        if (after!['deleted_at'] === null)
          await recount(tx, model, physicalOf(model), tenantId, object, [{ before, after }]);
        await tx.query(sql`UPDATE sd_core.approvals SET version = ${after!.version}
          WHERE ${of} AND version = ${before.version}`);
        if (after!['deleted_at'] === null) {
          await publishLive(tx, {
            tenant: tenantId,
            app,
            object,
            id,
            kind: 'record',
            action: 'update',
            by: userId,
            ...(await rowOf(tx, def, [after, before])),
          });
          // Programs that follow the records have the name too: they learn that it went.
          if (model.app.webhooks?.length) {
            const record = await createRecordService(tx, model).get({ tenantId }, object, id);
            await queueWebhooks(tx, model, {
              tenantId,
              object,
              event: 'update',
              id,
              ...(record ? { record } : {}),
            });
          }
        }
      }
      if (theirs || pastNames.length || comments || sent.length)
        await writeAudit(tx, {
          tenantId,
          userId: who.userId,
          app,
          object,
          recordId: id,
          action: 'erase',
          changes: Object.fromEntries(erased.map((f) => [f, [null, null]])),
        });
    }
    // Copies that follow lose the values too, once every picked record has lost its history.
    // Their own history and emails said them as well (faz-29/05).
    for (const { object, patterns, ...change } of gone)
      await follow(
        tx,
        model,
        physicalOf(model),
        tenantId,
        object,
        [change],
        undefined,
        async (def, fields, ids) => {
          const names = fields.flatMap((f) => [
            f.name,
            ...(f.renamed_from ? [f.renamed_from] : []),
          ]);
          const of = sql`tenant_id = ${tenantId} AND app = ${app} AND object = ${def.name}
            AND record_id = ANY(${ids}::uuid[])`;
          out.history += await rewriteAudit(tx, of, () =>
            tx.query(sql`UPDATE sd_core.audit SET changes = changes - ${names}::text[]
              WHERE ${of} AND action <> 'erase' AND jsonb_exists_any(changes, ${names}::text[])
              RETURNING id`),
          );
          const boxes = (await messages(of, patterns)).flatMap((s) => s.outbox_id ?? []);
          await tx.query(sql`DELETE FROM sd_core.outbox WHERE id = ANY(${boxes}::uuid[])`);
        },
      );
    out.files = new Set(keys).size;
    // Nor may somebody fetch them in a file that was made before (faz-26/05b).
    if (out.records) {
      const old = await tx.query<{ id: string }>(sql`DELETE FROM sd_core.take_outs
        WHERE tenant_id = ${tenantId} AND app = ${app} RETURNING id`);
      for (const f of old) keys.push(`${tenantId}/${TAKE_OUT_FOLDER}/${f.id}`);
    }
    return out;
  }

  return {
    /**
     * All marked fields of one record, as the platform, when its keeping time is over. `still`
     * asks in the transaction, with the record locked, whether that is so; else nothing happens.
     */
    async eraseRecord(
      tenantId: string,
      object: string,
      id: string,
      still: (tx: Db) => Promise<boolean>,
    ): Promise<boolean> {
      const keys: string[] = [];
      const done = await db.transaction(async (tx) => {
        if (!(await still(tx))) return false;
        await erase(tx, { tenantId }, undefined, [{ object, id }], keys);
        if (files) await noteGoing(files, keys);
        return true;
      });
      if (files) await discard(files, [...new Set(keys)]);
      return done;
    },

    /**
     * Erases the person the words name from the picked records; with `preview` nothing is
     * written and the numbers tell what would go.
     */
    async erase(
      who: { tenantId: string; userId: string },
      q: string,
      picked: readonly PersonalRef[],
      opts: { preview?: boolean } = {},
    ): Promise<Erased> {
      const keys: string[] = [];
      let result: Erased | undefined;
      try {
        await db.transaction(async (tx) => {
          result = await erase(tx, who, q, picked, keys);
          if (opts.preview) throw new Preview();
          await writeAudit(tx, {
            tenantId: who.tenantId,
            userId: who.userId,
            app,
            object: PERSONAL_AUDIT,
            recordId: who.userId,
            action: 'erase',
            changes: { erased: [null, result.records] },
          });
          if (files) await noteGoing(files, keys);
        });
      } catch (e) {
        if (!(e instanceof Preview)) throw e;
        return result!;
      }
      // After the commit, as in the trash: a file without a record is only waste.
      if (files) await discard(files, [...new Set(keys)]);
      return result!;
    },
  };
}
export type Eraser = ReturnType<typeof createEraser>;
