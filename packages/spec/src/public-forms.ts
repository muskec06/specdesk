// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Forms for people without an account (faz-21/04a, D-232): checks of `forms` in app.yaml. A form
 * writes as a role that can do nothing else, asks only fields a stranger can fill in without
 * learning about other records, and must be able to make a valid record. Of linked records it
 * shows only those and only the fields its `offer` names (faz-28/03, D-280).
 */
import { didYouMean } from './util.js';
import {
  FORM_REFUSALS,
  formRefusal,
  namesClash,
  neededFields,
  OFFER_REFUSALS,
  offerRefusal,
} from './form-fields.js';
import type { ParsedField, ParsedObject } from './load-fields.js';
import { filterRefs } from './filter.js';
import { walkFields } from './linked.js';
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

export function checkForms(
  app: { src: SourceFile; def: AppInput },
  objects: readonly ParsedObject[],
  checkWhere: (path: PathSeg[], where: string, object: string) => void,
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
      // Which file gets what: runs lost two calls finding out (faz-21/06).
      const fix = (role: string) =>
        `give the form a role of its own: ${role} in roles of app.yaml, permissions ${role}: [create] in objects/${form.object}.yaml`;
      const free = ['website', 'visitor', 'public_form'].find((r) => !app.def.roles?.includes(r));
      if (!o.permissions[form.role]?.ops.includes('create'))
        bad(
          'FM004',
          at('role'),
          `role ${form.role} may not create ${form.object}`,
          `add permissions ${form.role}: [create] in objects/${form.object}.yaml`,
        );
      if (o.permissions[form.role]?.where !== undefined)
        bad('FM004', at('role'), `role ${form.role} has a row rule on ${form.object}`);
      for (const x of objects) {
        const more = x.permissions[form.role]?.ops.filter((op) => op !== 'create') ?? [];
        if (more.length)
          bad(
            'FM004',
            at('role'),
            `role ${form.role} may also ${more.join(', ')} ${x.def.object}`,
            fix(free ?? 'website'),
          );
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
      const no = formRefusal(
        defOf(f),
        form.role,
        o.def.workflow?.field === f.name,
        !fixed && form.offer?.[n] !== undefined,
      );
      const p =
        why ?? (no === 'role' ? `role ${form.role} may not write it` : no && FORM_REFUSALS[no]);
      const { type, to } = defOf(f);
      if (p)
        bad(
          'FM002',
          path,
          `'${n}' cannot be ${fixed ? 'set' : 'on a form'}: ${p}`,
          !fixed && type === 'link' && to !== 'user' && !form.offer?.[n]
            ? `say which ones everybody may see: offer: { ${n}: { where: <field>=<value>, show: [<fields of ${to}>] } }`
            : undefined,
        );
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
    for (const n of Object.keys(form.labels ?? {}))
      if (!form.fields.includes(n))
        bad('FM001', at('labels', n), `'${n}' is not in fields`, didYouMean(n, form.fields));
    for (const [n, offer] of Object.entries(form.offer ?? {})) {
      const link = byName.get(n);
      const { type, to, filter } = link ? defOf(link) : {};
      if (!form.fields.includes(n)) {
        bad('FM001', at('offer', n), `'${n}' is not in fields`, didYouMean(n, form.fields));
        continue;
      }
      if (type !== 'link') {
        if (link) bad('FM002', at('offer', n), `'${n}' is no link: there is nothing to offer`);
        continue;
      }
      const target = objects.find((x) => x.def.object === to);
      if (!target) continue; // a link to people, or SD030
      const needs = filterRefs(filter)[0];
      if (needs)
        bad(
          'FM002',
          at('offer', n),
          `the filter of '${n}' needs '${needs}' of the record: a list for everybody cannot know it`,
        );
      const shown = new Map(target.fields.map((f) => [f.name, f]));
      offer.show.forEach((s, i) => {
        const path = at('offer', n, 'show', i);
        const {
          hops,
          field: f,
          miss,
        } = walkFields(s, (o) =>
          o === undefined ? target.fields : (objects.find((x) => x.def.object === o)?.fields ?? []),
        );
        // Over a link (`course.name`, D-285) the links on the way must not be a secret either.
        const way = hops.map((h, k) => {
          const from = k ? objects.find((x) => x.def.object === hops[k - 1]!.to) : target;
          const own = defOf(from!.fields.find((x) => x.name === h.name)!);
          return offerRefusal({ ...own, type: 'text' });
        });
        const no = way.find((x) => x !== undefined) ?? (f && offerRefusal(defOf(f)));
        if (hops.length > 2)
          bad('FM002', path, `'${s}' goes over ${hops.length} links`, 'at most 2');
        else if (!f)
          bad(
            'FM001',
            path,
            miss?.link && s.includes('.') && shown.has(miss.name)
              ? `'${miss.name}' of ${to!} is no link`
              : `unknown field '${s}' of ${to!}`,
            miss?.link
              ? undefined
              : didYouMean(
                  miss?.name ?? s,
                  miss?.object === undefined
                    ? shown.keys()
                    : (objects.find((x) => x.def.object === miss.object)?.fields ?? []).map(
                        (x) => x.name,
                      ),
                ),
          );
        else if (no)
          bad(
            'FM002',
            path,
            `'${s}' of ${to!} cannot be shown to everybody: ${OFFER_REFUSALS[no]}`,
            no === 'link' ? `name a field of it: ${s}.<field>` : undefined,
          );
        else if (offer.show.indexOf(s) < i) bad('FM002', path, `'${s}' is listed twice`);
      });
      if (offer.where?.includes('$user'))
        bad('FM002', at('offer', n, 'where'), 'a visitor is nobody: $user has no value');
      else if (offer.where !== undefined) checkWhere(at('offer', n, 'where'), offer.where, to!);
    }
    for (const [n, value] of Object.entries(form.set ?? {})) {
      check(n, at('set', n), { value });
      if (form.fields.includes(n)) bad('FM002', at('set', n), `'${n}' is asked and set`);
    }
    const given = new Set([...form.fields, ...Object.keys(form.set ?? {})]);
    if (namesClash(o.def.naming))
      bad(
        'FM002',
        at('object'),
        `${form.object} is named '${o.def.naming}' without a counter: a second record with the same name would be refused`,
        "add {####} to the object's naming",
      );
    const missing = neededFields(
      o.fields.map((f) => ({ ...defOf(f), name: f.name })),
      o.def.naming,
      o.def.workflow,
    ).filter((n) => !given.has(n));
    if (missing.length)
      bad(
        'FM003',
        at('fields'),
        `${form.object} needs ${missing.join(', ')}, which the form does not give`,
      );
  }
}
