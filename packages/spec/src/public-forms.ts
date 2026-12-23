// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Forms for people without an account (faz-21/04a, D-232): checks of `forms` in app.yaml. A form
 * writes as a role that can do nothing else, asks only fields a stranger can fill in without
 * learning about other records, and must be able to make a valid record.
 */
import { didYouMean } from './util.js';
import { mayWriteField } from './field-access.js';
import type { ParsedField, ParsedObject } from './load.js';
import type { Field } from './model.js';
import type { AppInput } from './schema.js';
import type { PathSeg, SourceFile } from './source.js';

/** The keys the checks read; not every type has each. */
type Def = Pick<Field, 'type'> & Partial<Omit<Field, 'type' | 'options'>>;
const defOf = (f: ParsedField) => f.def as unknown as Def;

/** Whether a fixed value fits the field: it is the app's mistake, not the visitor's. */
function fits(f: ParsedField, v: unknown): boolean {
  const d = f.def;
  const { format, max_length, min, max, gt, lt } = defOf(f);
  if (d.type === 'select' || d.type === 'multiselect') {
    const options = d.options.map((o) => (typeof o === 'string' ? o : o.value));
    const list = d.type === 'multiselect' ? v : [v];
    return Array.isArray(list) && list.every((x) => options.includes(x as string));
  }
  if (d.type === 'bool') return typeof v === 'boolean';
  if (['int', 'decimal', 'money'].includes(d.type)) {
    const n = typeof v === 'string' && !v.trim() ? NaN : Number(v);
    return (
      typeof v !== 'boolean' &&
      Number.isFinite(n) &&
      (d.type !== 'int' || Number.isSafeInteger(n)) &&
      !(n < (min ?? -Infinity) || n > (max ?? Infinity)) &&
      !(n <= (gt ?? -Infinity) || n >= (lt ?? Infinity))
    );
  }
  if (typeof v !== 'string') return false;
  if (d.type === 'date') return /^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v));
  if (d.type === 'datetime')
    return /^\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:\d\d)$/.test(v) && !isNaN(Date.parse(v));
  if (format === 'email' && !/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(v)) return false;
  if (format === 'url' && !/^https?:\/\/\S+$/.test(v)) return false;
  if (format === 'phone' && !/^\+?\d[\d ()./-]{3,24}$/.test(v)) return false;
  return [...v].length <= (max_length ?? Infinity);
}

/** Why a field cannot be on a form or in its `set`; undefined when it can. */
function problem(f: ParsedField, o: ParsedObject, role: string): string | undefined {
  const d = defOf(f);
  if (d.type === 'link') return 'a link would show other records';
  if (d.type === 'table') return 'a form has no tables';
  if (d.hidden || d.readonly || o.def.workflow?.field === f.name) return 'nobody types it';
  if (d.computed !== undefined || d.fetch !== undefined) return 'its value is worked out';
  if (d.unique) return 'a refused value would tell that a record has it';
  if (!mayWriteField(d, [role])) return `role ${role} may not write it`;
  return undefined;
}

export function checkForms(
  app: { src: SourceFile; def: AppInput },
  objects: readonly ParsedObject[],
): void {
  const bad = (
    code: 'FM001' | 'FM002' | 'FM003' | 'FM004',
    path: PathSeg[],
    message: string,
    hint?: string,
  ) => app.src.diag(code, path, message, hint === undefined ? {} : { hint });
  for (const [name, form] of Object.entries(app.def.forms ?? {})) {
    const at = (...p: PathSeg[]): PathSeg[] => ['forms', name, ...p];
    const o = objects.find((x) => x.def.object === form.object);
    const roles =
      app.def.roles ?? [...new Set(objects.flatMap((x) => Object.keys(x.permissions)))].sort();
    const known = roles.includes(form.role);
    if (!known)
      bad(
        'FM001',
        at('role'),
        `unknown role '${form.role}'`,
        didYouMean(form.role, roles) ?? `add it to roles and give it 'create' on ${form.object}`,
      );
    if (!o) {
      const names = objects.map((x) => x.def.object);
      bad(
        'FM001',
        at('object'),
        `unknown object '${form.object}'`,
        didYouMean(form.object, names) ?? `objects: ${names.join(', ')}`,
      );
      continue;
    }
    if (known) {
      if (!o.permissions[form.role]?.ops.includes('create'))
        bad('FM004', at('role'), `role ${form.role} may not create ${form.object}`);
      if (o.permissions[form.role]?.where !== undefined)
        bad('FM004', at('role'), `role ${form.role} has a row rule on ${form.object}`);
      for (const x of objects) {
        const more = x.permissions[form.role]?.ops.filter((op) => op !== 'create') ?? [];
        if (more.length)
          bad('FM004', at('role'), `role ${form.role} may also ${more.join(', ')} ${x.def.object}`);
      }
    }
    const byName = new Map(o.fields.map((f) => [f.name, f]));
    const check = (n: string, path: PathSeg[], fixed?: { value: unknown }) => {
      const f = byName.get(n);
      if (!f) {
        const hint = didYouMean(n, byName.keys()) ?? `fields: ${[...byName.keys()].join(', ')}`;
        bad('FM001', path, `unknown field '${n}' of ${form.object}`, hint);
        return;
      }
      const why = fixed && f.def.type === 'attachment' ? 'files are uploaded' : undefined;
      const p = why ?? problem(f, o, form.role);
      if (p) bad('FM002', path, `'${n}' cannot be ${fixed ? 'set' : 'on a form'}: ${p}`);
      else if (fixed && !fits(f, fixed.value))
        bad('FM002', path, `'${String(fixed.value)}' is no value for ${f.def.type} field '${n}'`);
    };
    form.fields.forEach((n, i) => {
      check(n, at('fields', i));
      if (form.fields.indexOf(n) < i) bad('FM002', at('fields', i), `'${n}' is listed twice`);
    });
    form.required?.forEach((n, i) => {
      if (!form.fields.includes(n))
        bad('FM001', at('required', i), `'${n}' is not in fields`, didYouMean(n, form.fields));
    });
    for (const [n, value] of Object.entries(form.set ?? {})) {
      check(n, at('set', n), { value });
      if (form.fields.includes(n)) bad('FM002', at('set', n), `'${n}' is asked and set`);
    }
    const given = new Set([...form.fields, ...Object.keys(form.set ?? {})]);
    // A record's name is unique: without a counter a refusal tells that it is taken.
    const tokens = [...(o.def.naming ?? '').matchAll(/\{([^{}]+)\}/g)].map((m) => m[1]!);
    if (o.def.naming !== undefined && !tokens.some((t) => /^#+$/.test(t)))
      bad(
        'FM002',
        at('object'),
        `${form.object} is named '${o.def.naming}' without a counter: a second record with the same name would be refused`,
        "add {####} to the object's naming",
      );
    const missing = o.fields.filter(
      (f) =>
        (f.def.required || tokens.includes(f.name)) &&
        !given.has(f.name) &&
        defOf(f).computed === undefined &&
        defOf(f).default === undefined &&
        o.def.workflow?.field !== f.name,
    );
    if (missing.length)
      bad(
        'FM003',
        at('fields'),
        `${form.object} needs ${missing.map((f) => f.name).join(', ')}, which the form does not give`,
      );
  }
}
