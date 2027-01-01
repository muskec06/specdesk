// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Checks of the field permissions `read` and `write` (SD048, D-196): what a role may not read
 * must not reach it through another field, a title, a notice or a link, and a role that creates
 * records must be able to fill them.
 */
import { exprRefs, parseExpr, workedText } from './expr.js';
import { mayReadField, mayWriteField } from './field-access.js';
import { filterRefs, filterTerms, ruleTerms } from './filter.js';
import type { ParsedField, ParsedObject } from './load-fields.js';
import { walkFields, walkRule, type RuleWays } from './linked.js';
import type { Field } from './model.js';
import { isRollup, rollupInput, rollupParts } from './rollup.js';
import type { PathSeg } from './source.js';
import type { Operation } from './schema.js';
import { didYouMean } from './util.js';

interface Rule {
  read?: string[] | undefined;
  write?: string[] | undefined;
}
const ruleOf = (f: ParsedField) => f.def as Pick<Field, 'read' | 'write'>;

/** Fields a text names, in whichever language. */
const placesIn = (text: string | Record<string, string> = ''): string[] => [
  ...new Set(
    (typeof text === 'string' ? [text] : Object.values(text)).flatMap((x) =>
      [...x.matchAll(/\{(\w+(?:\.\w+)?)\}/g)].map((m) => m[1]!),
    ),
  ),
];

/** Fields an expression reads (its syntax is checked elsewhere); with `of` those of that object. */
function refsOf(text: string | undefined, of?: string): string[] {
  if (text === undefined) return [];
  try {
    const refs = exprRefs(parseExpr(text)).map((r) => r.split('.'));
    const own = of === undefined ? refs : refs.filter((r) => r[0] === of && r[1] !== undefined);
    return [...new Set(own.map((r) => r[of === undefined ? 0 : 1]!))];
  } catch {
    return [];
  }
}

/** What an expression of a record reads: `total`, and `lines.cost` of its tables. */
function pathsOf(text: string | undefined): string[] {
  if (text === undefined) return [];
  try {
    return [...new Set(exprRefs(parseExpr(text)))];
  } catch {
    return [];
  }
}

export function checkFieldRules(
  objects: readonly ParsedObject[],
  appRoles: readonly string[] | undefined,
): void {
  const used = objects.flatMap((o) => [
    ...o.fields.map(ruleOf),
    ...o.fields.flatMap((f) => f.children.map(ruleOf)),
  ]);
  if (!used.some((r) => r.read || r.write)) return;
  const roles = [...new Set(appRoles ?? objects.flatMap((o) => Object.keys(o.permissions)))];
  const byName = new Map(objects.map((o) => [o.def.object, o]));
  /** The fields of an object, or of the rows of a table. */
  interface Place {
    object?: string;
    fields: readonly ParsedField[];
  }
  const ways: RuleWays<Place, ParsedField> = {
    field: (at, name) => at.fields.find((f) => f.name === name),
    to: (f) => (f.def.type === 'link' ? f.def.to : undefined),
    object: (name) => {
      const o = byName.get(name);
      return o && { object: name, fields: o.fields };
    },
    rows: (at, name) => {
      const f = at.fields.find((x) => x.name === name);
      if (f) return f.def.type === 'table' ? { fields: f.children } : undefined;
      const part = byName.get(name);
      return part?.fields.some(
        (x) => x.def.type === 'link' && x.def.belongs && x.def.to === at.object,
      )
        ? { object: name, fields: part.fields }
        : undefined;
    },
  };

  for (const o of objects) {
    const field = new Map(o.fields.map((f) => [f.name, f]));
    const bad = (f: ParsedField, at: PathSeg[], message: string, hint: string) =>
      (f.src ?? o.src).diag('SD048', [...f.path, ...at], message, { hint });
    const does = (role: string, op: Operation) => !!o.permissions[role]?.ops.includes(op);
    const reads = (f: ParsedField | undefined, role: string) =>
      !f || mayReadField(ruleOf(f), [role]);
    /** The fields of an object, or `own` ones; for paths over links. */
    const at = (own: readonly ParsedField[]) => (object: string | undefined) =>
      object === undefined ? own : (byName.get(object)?.fields ?? []);
    /** Roles that see `shown` (in records of `o`, or in the answer to their own save) but not `source`. */
    const leaks = (shown: ParsedField, source: ParsedField | undefined) =>
      roles.filter((r) => sees(r) && reads(shown, r) && !reads(source, r));
    /** The same for a column of a table: it is seen by who reads the table and the column. */
    const leaksIn = (table: ParsedField, x: ParsedField, source: ParsedField | undefined) =>
      leaks(table, source).filter((r) => x === table || reads(x, r));
    /** A field, or a column by `table.column`. */
    const part = (path: string) => {
      const [first, column] = path.split('.');
      const f = field.get(first!);
      return (column && f?.children.find((c) => c.name === column)) || f;
    };
    /** What a column of a table for some roles must hold to. */
    const columnRules = (table: ParsedField, c: ParsedField) => {
      const rule = ruleOf(c);
      const d = c.def as {
        computed?: string;
        fetch?: string;
        readonly?: boolean;
        required?: boolean;
        default?: unknown;
      };
      if (rule.write && (d.readonly || d.computed !== undefined))
        bad(
          c,
          ['write'],
          `nobody writes '${c.name}': it is ${d.readonly ? 'readonly' : 'computed'}`,
          'remove write, or readonly/computed',
        );
      const blind = (rule.write ?? []).filter((r) => rule.read && !rule.read.includes(r));
      if (blind.length)
        bad(c, ['write'], `${blind.join(', ')} cannot read '${c.name}'`, 'add the role to read');
      const text = d.computed ?? workedText(c);
      for (const ref of refsOf(text)) {
        const who = leaksIn(
          table,
          c,
          table.children.find((x) => x.name === ref),
        );
        if (who.length)
          bad(
            c,
            [d.computed === undefined ? 'default' : 'computed'],
            `shows '${ref}' to ${who.join(', ')}, who cannot read it`,
            `give '${c.name}' the same read roles`,
          );
      }
      if (!d.required || d.default !== undefined || d.fetch || d.readonly || d.computed) return;
      const who = roles.filter(
        (r) =>
          (does(r, 'create') || does(r, 'update')) &&
          mayWriteField(ruleOf(table), [r]) &&
          !mayWriteField(rule, [r]),
      );
      if (who.length)
        bad(
          c,
          [rule.write ? 'write' : 'read'],
          `${who.join(', ')} may add rows to '${table.name}' but not fill the required '${c.name}'`,
          'give it a default, or let the role write it',
        );
    };
    const sees = (r: string) => (['read', 'create', 'update'] as const).some((x) => does(r, x));

    for (const f of o.fields) {
      const rule = ruleOf(f);
      for (const k of ['read', 'write'] as const) {
        for (const [i, r] of (rule[k] ?? []).entries())
          if (!roles.includes(r))
            (f.src ?? o.src).diag('SD036', [...f.path, k, i], `role '${r}' is not declared`, {
              hint: didYouMean(r, roles) ?? `roles: ${roles.join(', ')}`,
            });
        for (const c of f.children)
          for (const [i, r] of (ruleOf(c)[k] ?? []).entries())
            if (!roles.includes(r))
              (c.src ?? o.src).diag('SD036', [...c.path, k, i], `role '${r}' is not declared`, {
                hint: didYouMean(r, roles) ?? `roles: ${roles.join(', ')}`,
              });
      }
      for (const c of f.children) columnRules(f, c);
      const d = f.def as { computed?: string; fetch?: string; readonly?: boolean } & Rule;
      if (d.write && (d.readonly || d.computed !== undefined))
        bad(
          f,
          ['write'],
          `nobody writes '${f.name}': it is ${d.readonly ? 'readonly' : 'computed'}`,
          'remove write, or readonly/computed',
        );
      const blind = (d.write ?? []).filter((r) => d.read && !d.read.includes(r));
      if (blind.length)
        bad(f, ['write'], `${blind.join(', ')} cannot read '${f.name}'`, 'add the role to read');

      // Copies: computed and fetched values.
      for (const ref of pathsOf(d.computed ?? workedText(f))) {
        const who = leaks(f, part(ref));
        if (who.length)
          bad(
            f,
            [d.computed === undefined ? 'default' : 'computed'],
            `shows '${ref}' to ${who.join(', ')}, who cannot read it`,
            `give '${f.name}' the same read roles`,
          );
      }
      // A line that reads the record shows it to whoever sees the table.
      for (const c of f.children) {
        const { computed } = c.def as { computed?: string };
        for (const ref of refsOf(computed ?? workedText(c), o.def.object)) {
          const who = leaksIn(f, c, field.get(ref));
          if (who.length)
            bad(
              c,
              [computed === undefined ? 'default' : 'computed'],
              `shows '${ref}' to ${who.join(', ')}, who cannot read it`,
              `give the table '${f.name}' the same read roles`,
            );
        }
      }
      if (isRollup(f)) {
        const {
          object,
          field: sum,
          fields,
        } = rollupParts(f, o.def.object, (n) => byName.get(n)?.fields ?? []);
        const where = filterTerms(rollupInput(f).where ?? '').flatMap((t) =>
          t.key === undefined ? [] : [t.field],
        );
        for (const name of new Set([sum, ...where])) {
          const from = fields.find((x) => x.name === name);
          const who = leaks(f, from);
          if (from && who.length)
            bad(
              f,
              [name === sum ? 'sum' : 'where'],
              `tells about ${object}.${name} to ${who.join(', ')}, who cannot read it`,
              `give '${f.name}' the same read roles`,
            );
        }
      }
      const siblings = (x: ParsedField) => (f.children.includes(x) ? f.children : o.fields);
      for (const x of [f, ...f.children]) {
        const xd = x.def as { type: string; to?: string; filter?: string; fetch?: string };
        if (xd.fetch !== undefined) {
          const { hops, field: from } = walkFields(xd.fetch, at(siblings(x)));
          const who = leaksIn(f, x, from);
          if (who.length)
            bad(
              x,
              ['fetch'],
              `shows ${hops.at(-1)?.to}.${from?.name} to ${who.join(', ')}, who cannot read it`,
              `give '${f.name}' the same read roles`,
            );
          // Nor what stands behind a link they may not read.
          else
            for (const [i, hop] of hops.entries()) {
              const own = hops[i - 1]?.to;
              const link = at(siblings(x))(own).find((y) => y.name === hop.name);
              const blind = leaksIn(f, x, link);
              if (!blind.length) continue;
              bad(
                x,
                ['fetch'],
                `shows what is behind ${own ? `${own}.` : ''}${hop.name} to ${blind.join(', ')}, who cannot read that link`,
                `give '${f.name}' the same read roles`,
              );
              break;
            }
        }
        // The picker lists the target by the filter, as the user.
        if (xd.type === 'link' && xd.filter !== undefined) {
          const target = byName.get(xd.to ?? '');
          const needs = [
            ...filterTerms(xd.filter).map((t) =>
              t.key === undefined ? undefined : target?.fields.find((y) => y.name === t.field),
            ),
            ...filterRefs(xd.filter).map((n) =>
              f.children.includes(x)
                ? (f.children.find((y) => y !== x && y.name === n) ?? field.get(n))
                : field.get(n),
            ),
          ];
          const who = roles.filter(
            (r) =>
              (does(r, 'create') || does(r, 'update')) &&
              mayWriteField(ruleOf(f), [r]) &&
              mayWriteField(ruleOf(x), [r]) &&
              needs.some((y) => !reads(y, r)),
          );
          if (who.length)
            bad(
              x,
              ['filter'],
              `${who.join(', ')} cannot read every field of the filter`,
              `limit write of '${f.name}', or filter by a readable field`,
            );
        }
      }

      const q = f.def as { required?: boolean; default?: unknown };
      if (q.required && q.default === undefined && !d.fetch && !d.readonly && !d.computed) {
        const who = roles.filter((r) => does(r, 'create') && !mayWriteField(rule, [r]));
        if (who.length)
          bad(
            f,
            [rule.write ? 'write' : 'read'],
            `${who.join(', ')} may create ${o.def.object} but not fill the required '${f.name}'`,
            'give it a default, or let the role write it',
          );
      }
      if (rule.read) {
        const wf = (o.def.workflow as { field?: string } | undefined)?.field;
        const why =
          o.def.title_field === f.name
            ? 'is the title, which links and notices show'
            : o.def.naming?.includes(`{${f.name}}`)
              ? 'is part of the record name'
              : wf === f.name
                ? 'is the workflow state'
                : undefined;
        if (why)
          bad(f, ['read'], `'${f.name}' ${why}`, 'remove read, or move the value to another field');
      }
    }

    for (const [role, p] of Object.entries(o.permissions)) {
      const names = ruleTerms(p.where ?? '').flatMap((t) =>
        t.key !== undefined &&
        walkRule(t.field, { object: o.def.object, fields: o.fields }, ways).passed.some(
          (f) => !reads(f, role),
        )
          ? [t.field]
          : [],
      );
      if (names.length)
        (o.permSrc ?? o.src).diag(
          'SD048',
          ['permissions', role, 'where'],
          `${role} cannot read '${names[0]}'`,
          { hint: `add ${role} to its read roles, or limit rows by another field` },
        );
    }

    const wf = o.def.workflow as
      | {
          transitions?: Record<
            string,
            { roles?: string[]; if?: string; require?: string[]; notify?: unknown }
          >;
        }
      | undefined;
    for (const [name, t] of Object.entries(wf?.transitions ?? {})) {
      const at = ['workflow', 'transitions', name];
      const runs = t.roles ?? roles.filter((r) => does(r, 'update'));
      for (const [k, list] of [
        ['if', pathsOf(t.if)],
        ['require', t.require ?? []],
      ] as const)
        for (const n of list) {
          const who = runs.filter(
            (r) => !reads(part(n), r) || !reads(field.get(n.split('.')[0]!), r),
          );
          if (who.length)
            o.src.diag('SD048', [...at, k], `${who.join(', ')} cannot read '${n}'`, {
              hint: 'whoever runs the transition must see what it needs',
            });
        }
      for (const rule of [t.notify ?? []].flat() as {
        title?: string | Record<string, string>;
      }[])
        for (const n of placesIn(rule.title).flatMap((x) => {
          // An amount says the currency of its record too.
          const cur = o.def.currency?.field;
          const f = field.get(x);
          // `{customer.city}` tells something of the link too.
          if (x.includes('.')) return x.split('.', 1);
          return cur && f?.def.type === 'money' && f.def.currency !== 'app' ? [x, cur] : [x];
        })) {
          const f = field.get(n);
          if (f && ruleOf(f).read)
            o.src.diag(
              'SD048',
              [...at, 'notify'],
              `the notice shows '${n}', which has read roles`,
              {
                hint: 'name a field everyone may read',
              },
            );
        }
    }
  }
}
