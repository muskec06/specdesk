// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A record saved together with records that belong to it (`belongs`, faz-47/02b): each is written
 * as it would be alone, with its rights, hooks and checks, and all of them or none.
 */
import type { ObjectDef, SpecModel } from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { HookFailure } from '../hooks/types.js';
import { DataError } from './errors.js';
import type { Ctx, Doc, Input, RecordService } from './record-types.js';
import { ValidationError, type FieldIssue } from './validate.js';

/** Rows that may come with one record. */
export const PARTS_MAX = 500;

/**
 * A row: `id` and `version` of one that is there, with the fields to change, or `_delete: true`.
 * Without `version` it is a new one; its `id`, when given, is the key it is made under, so that the
 * same save again makes no second one.
 */
export type PartRows = Record<string, Input[]>;

/** The objects whose records belong to those of `object`, with the field that says it. */
export function partObjects(model: SpecModel, object: string): { def: ObjectDef; link: string }[] {
  return model.objects.flatMap((def) => {
    const link = def.fields.find((f) => f.belongs && f.to === object);
    return link ? [{ def, link: link.name }] : [];
  });
}

/** `line.text` of the third row: `line[2].text`. What is said of another record stays. */
const atRow = (target: string, object: string, i: number): string =>
  target === object || target.startsWith(`${object}.`)
    ? `${object}[${i}]${target.slice(object.length)}`
    : target;

export function createPartSaves(db: Db, model: SpecModel, service: (tx: Db) => RecordService) {
  /** Writes the rows; `fresh`: the record was made just now, so none of them can be there. */
  async function write(
    tx: Db,
    records: RecordService,
    ctx: Ctx,
    object: string,
    id: string,
    parts: PartRows,
    fresh: boolean,
  ): Promise<void> {
    const known = partObjects(model, object);
    const issues: FieldIssue[] = [];
    for (const [name, rows] of Object.entries(parts)) {
      const part = known.find((p) => p.def.name === name);
      if (!part)
        throw new DataError(`${object}._parts`, 'DA001', `no ${name} belongs to ${object}`, {
          hint: known.length
            ? `one of: ${known.map((p) => p.def.name).join(', ')}`
            : `no object has a link to ${object} with belongs: true`,
        });
      const one = async (row: Input): Promise<void> => {
        const { id: key, version, _delete: gone, ...given } = row;
        // Whose it is, this save says.
        const values = Object.fromEntries(Object.entries(given).filter(([k]) => k !== part.link));
        const at = typeof key === 'string' ? key : undefined;
        const there =
          at !== undefined && !fresh && (await wasMade(records, ctx, name, at))
            ? await records.get(ctx, name, at)
            : undefined;
        if (there && there[part.link] !== id)
          throw new DataError(name, 'DA003', `${name} ${at} belongs to another record`);
        if (gone === true) {
          if (there || version !== undefined)
            await records.remove(ctx, name, at ?? '', version as number | undefined);
          return;
        }
        if (version !== undefined || there) {
          if (!there) throw new DataError(name, 'DA003', `${name} ${at} not found`);
          await records.update(ctx, name, there.id, {
            ...values,
            version: (version ?? there.version) as number,
          });
        } else
          await records.insert(
            ctx,
            name,
            { ...values, [part.link]: id },
            at === undefined ? {} : { key: at },
          );
      };
      // First what goes: a new one may take its place.
      const order = [...rows.entries()].sort(
        ([, a], [, b]) => Number(b['_delete'] === true) - Number(a['_delete'] === true),
      );
      for (const [i, row] of order) {
        try {
          // Each in its own: what is wrong with the next ones is said as well.
          await tx.transaction(() => one(row));
        } catch (e) {
          if (e instanceof ValidationError)
            issues.push(...e.issues.map((x) => ({ ...x, target: atRow(x.target, name, i) })));
          else if (e instanceof DataError)
            throw new DataError(atRow(e.target, name, i), e.code, e.detail, { hint: e.hint });
          else if (e instanceof HookFailure)
            throw new HookFailure(atRow(e.target, name, i), e.code, e.detail);
          else throw e;
        }
      }
    }
    if (issues.length) throw new ValidationError(issues);
  }

  return {
    async insert(
      ctx: Ctx,
      object: string,
      input: Input,
      parts: PartRows,
      opts: { key?: string } = {},
    ): Promise<Doc> {
      return db.transaction(async (tx) => {
        const records = service(tx);
        // Two tries at once: the second one waits here for the first one's rows.
        if (opts.key !== undefined)
          await tx.query(
            sql`SELECT pg_advisory_xact_lock(hashtextextended(${`key ${opts.key}`}, 0))`,
          );
        const made = opts.key !== undefined && (await wasMade(records, ctx, object, opts.key));
        const doc = await records.insert(ctx, object, input, opts);
        // The first try wrote them with it.
        if (made) return doc;
        await write(tx, records, ctx, object, doc.id, parts, true);
        return (await readable(records, ctx, object, doc.id)) ?? doc;
      });
    },

    async update(
      ctx: Ctx,
      object: string,
      id: string,
      patch: Input & { version: number },
      parts: PartRows,
    ): Promise<Doc> {
      return db.transaction(async (tx) => {
        const records = service(tx);
        const changes = Object.keys(patch).some((k) => k !== 'version');
        const doc = changes
          ? await records.update(ctx, object, id, patch)
          : await records.get(ctx, object, id);
        if (!doc) throw new DataError(object, 'DA003', `${object} ${id} not found`);
        await write(tx, records, ctx, object, id, parts, false);
        return (await readable(records, ctx, object, id)) ?? doc;
      });
    },
  };
}

/** Somebody may make records they cannot read. */
async function readable(records: RecordService, ctx: Ctx, object: string, id: string) {
  try {
    return await records.get(ctx, object, id);
  } catch (e) {
    if (e instanceof DataError && e.code.startsWith('PE')) return undefined;
    throw e;
  }
}

async function wasMade(
  records: RecordService,
  ctx: Ctx,
  object: string,
  key: string,
): Promise<boolean> {
  return (await records.numbers(ctx.tenantId, object, 'version', [key])).size > 0;
}
