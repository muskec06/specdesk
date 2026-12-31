// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Fields that hold personal data (faz-26/03, D-268), and a warning where the spec copies one of
 * them into a place that is not marked: erasing somebody would leave the copy (D-269).
 */
import { farField } from './far.js';
import { walkPath } from './linked.js';
import type { Diagnostic } from './diagnostics.js';
import { exprRefs, parseExpr } from './expr.js';
import type { Field, ObjectDef, PublicFormDef } from './model.js';
import type { PathSeg, SourceFile } from './source.js';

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

/** SD052 warnings: computed and fetched fields and record names that copy a marked field. */
export function checkPersonalCopies(
  objects: readonly ObjectDef[],
  sourceOf: (object: string) => SourceFile | undefined,
  forms: readonly PublicFormDef[] = [],
  app?: SourceFile,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  /** Where an unmarked copy of personal data is, as `object.field`. */
  const copies = new Set<string>();
  const marks = new Map(
    objects.map((o) => [
      o.name,
      new Set(personalFields(o).map((m) => (m.row ? `${m.field}.${m.row}` : m.field))),
    ]),
  );
  for (const o of objects) {
    const src = sourceOf(o.name);
    if (!src) continue;
    const own = marks.get(o.name)!;
    const warn = (path: PathSeg[], message: string, hint: string) =>
      out.push({ file: src.path, ...src.at(path), code: 'SD052', message, hint });
    const copied = (f: Field, ...rest: Parameters<typeof warn>) => {
      copies.add(`${o.name}.${f.name}`);
      warn(...rest);
    };
    const look = (f: Field, siblings: readonly Field[], table?: Field) => {
      if (f.personal || table?.personal) return;
      const path = ['fields', ...(table ? [table.name, 'fields'] : []), f.name];
      const hint = `add personal: true to '${f.name}', or erasing somebody leaves the copy`;
      const text = f.computed ?? f.worked;
      if (text !== undefined) {
        const from = exprRefs(parseExpr(text)).find((r) =>
          own.has(!table ? r : r.includes('.') ? r.split('.')[1]! : `${table.name}.${r}`),
        );
        if (from) copied(f, path, `'${f.name}' is computed from personal data ('${from}')`, hint);
      }
      const { object = '', field: summed } = f.rollup ?? {};
      if (summed !== undefined && marks.get(object)?.has(summed))
        copied(f, path, `'${f.name}' sums personal data ('${object}.${summed}')`, hint);
      if (f.fetch !== undefined) {
        const { hops, field } = walkPath(
          f.fetch,
          (object, name) =>
            (object === undefined
              ? [...siblings, ...o.fields]
              : (objects.find((x) => x.name === object)?.fields ?? [])
            ).find((x) => x.name === name),
          (x) => x.to,
        );
        if (field && marks.get(hops.at(-1)!.to)?.has(field.name))
          copied(f, path, `'${f.name}' copies personal data ('${f.fetch}')`, hint);
      }
    };
    for (const f of o.fields) {
      look(f, o.fields);
      for (const c of f.fields ?? []) look(c, f.fields!, f);
    }
    for (const [, token = ''] of (o.naming ?? '').matchAll(/\{([^{}]*)\}/g))
      if (own.has(token))
        warn(
          ['naming'],
          `the record name holds personal data ('${token}')`,
          'use a number: a name stays when somebody is erased',
        );
  }
  // What a public form shows of a record is for everybody.
  for (const form of forms)
    for (const [link, offer] of Object.entries(form.offer ?? {})) {
      const target = objects
        .find((x) => x.name === form.object)
        ?.fields.find((f) => f.name === link);
      offer.show.forEach((s, i) => {
        const def = objects.find((x) => x.name === target?.to);
        const to = (def && farField(objects, def, s)?.links.at(-1)?.to) ?? target?.to;
        if (!copies.has(`${to}.${s.split('.').at(-1)!}`) || !app) return;
        const path = ['forms', form.name, 'offer', link, 'show', i];
        const message = `'${s}' of ${target?.to} is a copy of personal data and everybody sees it here`;
        const hint = 'take it out of show';
        out.push({ file: app.path, ...app.at(path), code: 'SD052', message, hint });
      });
    }
  return out;
}
