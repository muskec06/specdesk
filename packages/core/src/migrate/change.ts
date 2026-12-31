// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A migration together with what it asks of the records that are there (faz-39/03, D-377): the
 * columns first take the old and the empty values too, then the records follow, then the rules of
 * the spec hold. All in one transaction, so a dry run is the change itself, taken back.
 */
import { copiesOver, type SpecModel } from '@specdesk/spec';
import type { Db } from '../db/types.js';
import { admitValues, type Column, type PhysicalSchema } from '../schema/physical.js';
import type { DiffOptions, MigrationPlan } from './diff.js';
import { moveValues, readMoves, type MovedValues, type ValueMove } from './move-values.js';
import type { SearchIndexChange } from './search-index.js';
import { strandedSaved, type StrandedSaved } from './names.js';
import { applyMigration } from './store.js';

/** `path` is `<object>.<field>`, or `<object>.<table>.<field>` for a row of a table. */
export interface FieldMoves {
  path: string;
  moves: ValueMove[];
}

class Rollback extends Error {}

/** `next`, with room for what the records have until they are moved. */
function roomy(model: SpecModel, next: PhysicalSchema, todo: readonly FieldMoves[]) {
  const out = structuredClone(next);
  const column = (table: string, name: string): Column | undefined =>
    out.tables.find((t) => t.name === table)?.columns.find((c) => c.name === name);
  const admit = (c: Column | undefined, values: string[]) => {
    if (c && (c.options || c.list)) admitValues(c, values);
  };
  for (const { path, moves } of todo) {
    const parts = path.split('.');
    const field = parts.at(-1)!;
    const c = column(parts.slice(0, -1).join('__'), field);
    if (c && moves.some((m) => !m.from)) {
      c.nullable = true;
      delete c.fill;
    }
    const old = moves.flatMap((m) => (m.from ? [m.from] : []));
    admit(c, old);
    if (parts.length !== 2) continue;
    // A live copy in another record holds the old value as well.
    for (const g of copiesOver(model, parts[0]!))
      for (const { copy, reads } of g.items)
        if (reads === field && copy.links.at(-1)!.to === parts[0])
          admit(column(g.def.name, copy.field.name), old);
  }
  return out;
}

export async function applyChange(
  db: Db,
  model: SpecModel,
  next: PhysicalSchema,
  todo: readonly FieldMoves[],
  opts: DiffOptions & { userId?: string; dryRun?: boolean } = {},
): Promise<{
  plan: MigrationPlan & { search?: SearchIndexChange };
  moved: { path: string; done: MovedValues[] }[];
  /** Conditions of saved lists that fit nothing then. */
  stranded: StrandedSaved[];
}> {
  const { userId, dryRun, ...rest } = opts;
  const of = { ...rest, model };
  // Before the counts: they would say of a move with a mistake that nobody asked for it.
  for (const { path, moves } of todo) readMoves(model, path, moves);
  let out: Awaited<ReturnType<typeof applyChange>> | undefined;
  try {
    await db.transaction(async (tx) => {
      const wide = roomy(model, next, todo);
      const plan = await applyMigration(tx, wide, of);
      const moved: NonNullable<typeof out>['moved'] = [];
      for (const { path, moves } of todo)
        moved.push({
          path,
          done: await moveValues(tx, model, wide, path, moves, userId ? { userId } : {}),
        });
      const last = await applyMigration(tx, next, of);
      out = {
        plan: { ...plan, ops: [...plan.ops, ...last.ops] },
        moved,
        stranded: await strandedSaved(tx, model, next),
      };
      if (dryRun) throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  return out!;
}
