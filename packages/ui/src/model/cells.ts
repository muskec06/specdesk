// SPDX-License-Identifier: AGPL-3.0-or-later
/** Editing in the cells of a list (faz-31/03): what the page needs beside `views.ts`. */
import { type Field, type SpecModel } from '@specdesk/spec/browser';
import { marksFor } from './marks.js';
import type { DataSource, DocLike } from './source.js';
import { findView, loadShown, type ViewOptions } from './views.js';
import { listView, type ListViewModel } from './list-view.js';

type Row = ListViewModel['rows'][number];

/** The row of a list as `doc` says it now. */
export async function rowOf(
  source: DataSource,
  model: SpecModel,
  vm: ListViewModel,
  doc: DocLike,
  o: ViewOptions,
): Promise<Row> {
  const def = model.objects.find((x) => x.name === vm.object)!;
  const names = vm.columns.map((c) => c.field);
  const { rows, titles } = await loadShown(source, model, def, [doc], names);
  const page = { rows, total: 1, limit: 1, offset: 0 };
  const columns = names.map((field) => ({ field }));
  return listView(model, vm.object, '', page, o, titles, vm.view, [], { columns }).rows[0]!;
}

/** The list with that row in its old place; bars and limits are drawn anew. */
export function putRow(model: SpecModel, vm: ListViewModel, row: Row): ListViewModel {
  if (!vm.rows.some((r) => r.id === row.id)) return vm;
  const rows = vm.rows.map((r) => (r.id === row.id ? row : r));
  const v = findView(model, vm.object, vm.view ?? 'list');
  const marks = v?.type === 'list' ? v.marks : undefined;
  if (!marks) return { ...vm, rows };
  const next = rows.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c })) }));
  vm.columns.forEach((c, i) => {
    const m = marks[c.field];
    if (!m) return;
    const numbers = next.map(({ cells }) => {
      const x = cells[i]!.value;
      return x === null || x === undefined || x === '' ? null : Number(x);
    });
    marksFor(m, numbers).forEach((mark, k) => {
      const cell = next[k]!.cells[i]!;
      if (mark) cell.mark = mark;
      else delete cell.mark;
    });
  });
  return { ...vm, rows: next };
}

const NUMBERS = new Set<Field['type']>(['int', 'decimal', 'money']);

/** Whether two values of a field, as the API takes them, say the same. */
export function sameValue(type: Field['type'], a: unknown, b: unknown): boolean {
  const x = a ?? null;
  const y = b ?? null;
  if (type === 'bool') return (x === true) === (y === true);
  if (x === null || y === null) return x === y;
  if (NUMBERS.has(type)) return String(x) === String(y) || Number(x) === Number(y);
  return x === y;
}

/**
 * The versions of a record that follow each other by this person's own changes. A cell opened at
 * one of them may be saved on the last: nobody else wrote in between.
 */
export class OwnVersions {
  private readonly runs = new Map<string, { from: number; to: number }>();
  /** The version a change to a cell opened at `seen` is sent with. */
  base(id: string, seen: number): number {
    const run = this.runs.get(id);
    return run && seen >= run.from ? Math.max(seen, run.to) : seen;
  }
  /** A change sent with `base` made `version`. */
  made(id: string, base: number, version: number): void {
    const run = this.runs.get(id);
    this.runs.set(id, { from: run?.to === base ? run.from : base, to: version });
  }
}
