// SPDX-License-Identifier: AGPL-3.0-or-later
/** Objects and their fields: read from the file and checked against each other. */
import { basename, extname } from 'node:path';
import { checkFieldCodes } from './code-check.js';
import { recordScope } from './compute.js';
import { checkLiveCopies } from './copies.js';
import {
  checkExpr,
  ExprError,
  exprRefs,
  exprTypeOf,
  parseExpr,
  workedText,
  type Expr,
  type ExprScope,
  type ExprType,
} from './expr.js';
import { checkFieldRules } from './field-rules.js';
import { parseSize, validAccept } from './files.js';
import {
  FILTER_OPS,
  filterProblem,
  filterRef,
  filterTerms,
  ruleTerms,
  SYSTEM_FILTER_FIELDS,
  type FilterOp,
} from './filter.js';
import { parseWith } from './issues.js';
import { ruleTooFar, walkFields, walkRule, type RuleWays } from './linked.js';
import type { Permission } from './model.js';
import { checkPattern, checkUnique } from './pattern-check.js';
import { countBehind, isRollup, rollupInput, rollupParts } from './rollup.js';
import { checkChecks } from './rule-check.js';
import {
  BUILTIN_OBJECTS,
  FIELD_SCHEMAS,
  FIELD_TYPES,
  LIST_PARAMS,
  permissionOps,
  permissionRuleSchema,
  RESERVED_FIELD_NAMES,
  RESERVED_OBJECT_PREFIX,
  type AppInput,
  type FieldInput,
  type FieldType,
  type ObjectInput,
} from './schema.js';
import { SEARCH_TYPES } from './search.js';
import { SourceFile, type PathSeg } from './source.js';
import { didYouMean, isName, isPlainObject } from './util.js';
import { objectFields } from './view-fields.js';
import { checkNotify, checkWorkflow } from './workflow.js';

export interface ParsedField {
  name: string;
  path: PathSeg[];
  def: FieldInput;
  children: ParsedField[];
  /** The file that defines the field (an extension's file for added fields). */
  src?: SourceFile;
}

export interface ParsedObject {
  src: SourceFile;
  def: ObjectInput;
  fields: ParsedField[];
  permissions: Record<string, Permission>;
  /** Package that defines the object (D-125). */
  pkg?: string;
  /** File of the permissions when an extension replaced them. */
  permSrc?: SourceFile;
}

const RESERVED = new Set<string>(RESERVED_FIELD_NAMES);

const PARAMS = new Set<string>(LIST_PARAMS);

const DATE_TOKENS = new Set(['YYYY', 'YY', 'MM', 'DD']);

/** Names and types of an object's top-level fields, for the view checks. */
export function fieldsOf(o: ParsedObject) {
  return {
    name: o.def.object,
    ...(o.def.workflow?.amend ? { amend: true } : {}),
    fields: o.fields.map((f) => {
      const d = f.def as Record<string, unknown> & FieldInput;
      const out: {
        name: string;
        type: FieldType;
        states?: true;
        options?: string[];
        to?: string;
        belongs?: true;
        columns?: string[];
        sub?: Record<string, { type: FieldType; options?: string[]; to?: string }>;
      } = {
        name: f.name,
        type: d.type,
        ...(o.def.workflow?.field === f.name ? { states: true as const } : {}),
        ...(d['belongs'] === true ? { belongs: true as const } : {}),
      };
      if (isPlainObject(d['fields'])) {
        out.columns = Object.keys(d['fields']);
        out.sub = {};
        for (const [k, c] of Object.entries(d['fields'])) {
          if (typeof c === 'string') {
            out.sub[k] = { type: c as FieldType };
            continue;
          }
          if (!isPlainObject(c) || typeof c['type'] !== 'string') continue;
          const one: { type: FieldType; options?: string[]; to?: string } = {
            type: c['type'] as FieldType,
          };
          if (Array.isArray(c['options']))
            one.options = (c['options'] as unknown[]).map((x) =>
              isPlainObject(x) ? String(x['value']) : String(x),
            );
          if (typeof c['to'] === 'string') one.to = c['to'];
          out.sub[k] = one;
        }
      }
      if (Array.isArray(d['options']))
        out.options = (d['options'] as unknown[]).map((x) =>
          isPlainObject(x) ? String(x['value']) : String(x),
        );
      if (typeof d['to'] === 'string') out.to = d['to'];
      return out;
    }),
  };
}

const TEXTS = new Set<string>(['text', 'longtext', 'select']);

const NUMBERS = new Set<string>(['int', 'decimal', 'money']);

const kindOf = (t: string) => (TEXTS.has(t) ? 'text' : NUMBERS.has(t) ? 'number' : t);

/**
 * A link field's filter (SD044): fields and operators of the target, values that fit, and
 * `{field}` references to stored fields of the same record (a child row's own fields first).
 */
function checkLinkFilter(
  o: ParsedObject,
  link: ParsedField,
  siblings: ParsedField[],
  objects: ReturnType<typeof objectFields>,
): void {
  const { to, filter } = link.def as FieldInput & { to: string; filter: string };
  const [src, path] = [link.src ?? o.src, [...link.path, 'filter']];
  if (to === 'user')
    src.diag('SD044', path, 'a link to user takes no filter', { hint: 'remove the filter' });
  else checkFilled(o, { src, path, to, filter, code: 'SD044', link }, siblings, objects);
}

/** A link with `belongs`: one of an object, to another that belongs to nothing itself (SD063). */
function checkBelongs(o: ParsedObject, objects: readonly ParsedObject[]): void {
  const part = (x: ParsedObject) =>
    x.fields.filter((f) => f.def.type === 'link' && f.def.belongs === true);
  const bad = (f: ParsedField, message: string, hint: string) =>
    (f.src ?? o.src).diag('SD063', [...f.path, 'belongs'], message, { hint });
  part(o).forEach((f, i) => {
    const to = (f.def as { to: string }).to;
    if (i > 0) bad(f, `'${o.def.object}' belongs to one record only`, 'keep it on one link');
    else if (to === 'user' || to === o.def.object)
      bad(
        f,
        `a record cannot belong to ${to === 'user' ? 'a user' : 'one of its own kind'}`,
        'remove belongs',
      );
    else {
      const owner = objects.find((x) => x.def.object === to);
      const over = owner && part(owner)[0];
      if (over)
        bad(
          f,
          `'${to}' belongs to another record itself`,
          `link to ${(over.def as { to: string }).to} with belongs, or remove it there`,
        );
      else if (owner?.def.workflow?.amend) checkCopies(o, f, bad);
    }
  });
  for (const t of o.fields)
    for (const f of t.children)
      if (f.def.type === 'link' && f.def.belongs === true)
        bad(f, 'a row of a table belongs to its record already', 'remove belongs');
}

/** A correction takes copies of its parts along: what only one record may have must not be needed. */
function checkCopies(
  o: ParsedObject,
  link: ParsedField,
  bad: (f: ParsedField, message: string, hint: string) => void,
): void {
  const to = (link.def as { to: string }).to;
  const why = `'${to}' can be corrected, and its copy of '${o.def.object}' would`;
  for (const f of o.fields) {
    const unique = (f.def as { unique?: boolean }).unique === true;
    if (f.def.required && (unique || f.def.type === 'attachment'))
      bad(
        link,
        `${why} need ${unique ? 'the same' : 'the files of'} '${f.name}'`,
        unique
          ? `unique: [[${link.name}, ${f.name}]] in place of unique at the field`
          : 'require it at a step, not always',
      );
  }
  for (const set of o.def.unique ?? [])
    if (!set.includes(link.name))
      bad(link, `${why} have the same ${set.join(', ')}`, `add ${link.name} to that unique`);
}

/** A filter whose values may be `{field}` of the record it stands on. */
function checkFilled(
  o: ParsedObject,
  def: {
    src: SourceFile;
    path: PathSeg[];
    /** The object it looks at. */
    to: string;
    filter: string;
    code: 'SD044' | 'SD056';
    /** Of this link: what is only known after the save cannot narrow its choices. */
    link?: ParsedField;
  },
  siblings: ParsedField[],
  objects: ReturnType<typeof objectFields>,
): void {
  const { link } = def;
  const bad = (message: string, hint: string | undefined) =>
    def.src.diag(def.code, def.path, message, { hint });
  const target = objects.get(def.to);
  if (!target) return; // SD030
  for (const term of filterTerms(def.filter)) {
    if (term.key === undefined) {
      bad(
        `'${term.text}' is not field=value or field[op]=value`,
        `operators: ${FILTER_OPS.join(', ')}`,
      );
      continue;
    }
    const { field: name, op, value } = term;
    const info = target.get(name);
    if (!info || info.type === 'table' || info.type === 'attachment') {
      bad(
        info
          ? `cannot filter on ${info.type} field '${name}'`
          : `'${name}' is not a field of ${def.to}`,
        info ? 'use a scalar or link field' : didYouMean(name, [...target.keys()]),
      );
      continue;
    }
    if (!(FILTER_OPS as readonly string[]).includes(op)) {
      bad(`unknown operator '${op}'`, `operators: ${FILTER_OPS.join(', ')}`);
      continue;
    }
    const f =
      info.type === 'system'
        ? SYSTEM_FILTER_FIELDS[name.split('.').at(-1)!]!
        : { ...info, type: info.type };
    const refName = filterRef(value);
    if (refName === undefined) {
      const p = filterProblem(name, f, op as FilterOp, value);
      if (p) bad(p.message, /[{}]/.test(value) ? 'write one {field} as the whole value' : p.hint);
      continue;
    }
    const from =
      siblings.find((x) => x.name === refName) ?? o.fields.find((x) => x.name === refName);
    if (!from) {
      bad(
        `'${refName}' is not a field of ${o.def.object}`,
        didYouMean(
          refName,
          [...siblings, ...o.fields].map((x) => x.name),
        ),
      );
      continue;
    }
    const d = from.def as FieldInput & { to?: string; fetch?: string; computed?: string };
    const to = name === 'id' ? def.to : f.to;
    if (from === link) bad(`'${refName}' is the link itself`, 'refer to another field');
    else if (link && (d.computed !== undefined || isRollup(from)))
      bad(`'${refName}' is computed on save`, 'refer to a field the user fills or one with fetch');
    else if (
      link &&
      d.fetch?.split('.')[0] === link.name &&
      siblings.includes(link) === siblings.includes(from)
    )
      bad(`'${refName}' comes from the link itself`, 'refer to a field of another link');
    else if (op === 'null' || op === 'in' || op === 'like' || f.type === 'multiselect')
      bad(
        f.type === 'multiselect'
          ? `{${refName}} does not work on multiselect field '${name}'`
          : `{${refName}} does not work with [${op}]`,
        f.type === 'multiselect' ? 'name the options: [has]=a,b' : 'use eq, ne, gt, gte, lt or lte',
      );
    else if (kindOf(d.type) !== kindOf(f.type) || d.to !== to)
      bad(
        `'${refName}' (${d.to ? `link to ${d.to}` : d.type}) cannot match ${def.to}.${name} (${to ? `link to ${to}` : f.type})`,
        'both sides need the same type',
      );
  }
}

export function parseFields(
  src: SourceFile,
  raw: Record<string, unknown>,
  base: PathSeg[],
  inTable: boolean,
  /** No column of a table: any name will do. */
  free = false,
): ParsedField[] {
  const out: ParsedField[] = [];
  for (const [name, value] of Object.entries(raw)) {
    const path = [...base, name];
    if (!isName(name)) src.diag('SD014', path, `invalid field name '${name}'`, { key: true });
    else if (!free && RESERVED.has(name))
      src.diag('SD032', path, `field name '${name}' is reserved`, { key: true });
    // Child table fields are never list parameters.
    else if (!inTable && PARAMS.has(name))
      src.diag('SD032', path, `field name '${name}' is a list parameter`, {
        key: true,
        hint: `lists read ?${name}= themselves; rename it (renamed_from: ${name} keeps the data)`,
      });

    const v = typeof value === 'string' ? { type: value } : value;
    if (!isPlainObject(v)) {
      src.diag('SD012', path, `field '${name}' must be a map or a type name`, {
        key: value === null,
      });
      continue;
    }
    const type = v['type'];
    const typePath = typeof value === 'string' ? path : [...path, 'type'];
    if (type === undefined) {
      src.diag('SD011', path, "missing required key 'type'", { key: true });
      continue;
    }
    if (typeof type !== 'string' || !(FIELD_TYPES as readonly string[]).includes(type)) {
      src.diag('SD020', typePath, `unknown field type '${String(type)}'`, {
        hint: didYouMean(String(type), FIELD_TYPES),
      });
      continue;
    }
    if (type === 'table' && inTable) {
      src.diag('SD037', typePath, `table field '${name}' inside a table`);
      continue;
    }
    const schema = FIELD_SCHEMAS[type as FieldType];
    const keys = Object.keys(schema.shape);
    const def = parseWith(src, schema, v, path, (rel) =>
      rel[0] === 'options' ? ['value', 'label', 'tone'] : keys,
    ) as FieldInput | undefined;
    if (def) checkFieldValues(src, path, def);
    const rawChildren = v['fields'];
    const children =
      type === 'table' && isPlainObject(rawChildren)
        ? parseFields(src, rawChildren, [...path, 'fields'], true)
        : [];
    if (def) out.push({ name, path, def, children, src });
  }
  return out;
}

function checkFieldValues(src: SourceFile, path: PathSeg[], def: FieldInput): void {
  checkPattern(src, path, def);
  if (def.type === 'attachment') {
    (def.accept ?? []).forEach((a, i) => {
      if (!validAccept(a))
        src.diag('FL001', [...path, 'accept', i], `'${a}' is not a file type`, {
          hint: "use a MIME type ('image/png'), a family ('image/*') or an extension ('.pdf')",
        });
    });
    if (def.max_size !== undefined && parseSize(def.max_size) === undefined)
      src.diag('FL002', [...path, 'max_size'], `'${def.max_size}' is not a size`);
  }
  if ('min' in def && def.min !== undefined && def.max !== undefined && def.min > def.max) {
    src.diag('SD039', [...path, 'min'], `min ${def.min} is greater than max ${def.max}`);
  }
  const b = def as { min?: number; max?: number; gt?: number; lt?: number };
  if (b.gt !== undefined || b.lt !== undefined) {
    if (b.gt !== undefined && b.min !== undefined)
      src.diag('SD039', [...path, 'gt'], 'give min or gt, not both', {
        hint: 'gt: 0 means above 0; min: 0 allows 0',
      });
    if (b.lt !== undefined && b.max !== undefined)
      src.diag('SD039', [...path, 'lt'], 'give max or lt, not both', {
        hint: 'lt: 100 means below 100; max: 100 allows 100',
      });
    const lo = b.gt ?? b.min;
    const hi = b.lt ?? b.max;
    if (lo !== undefined && hi !== undefined && lo >= hi)
      src.diag('SD039', [...path, b.gt !== undefined ? 'gt' : 'min'], `no value fits ${lo}..${hi}`);
  }
  if (def.type === 'decimal' && def.scale !== undefined && def.scale > (def.precision ?? 38)) {
    src.diag(
      'SD039',
      [...path, 'scale'],
      `scale ${def.scale} is greater than precision ${def.precision ?? 38}`,
    );
  }
  if (def.type === 'select' || def.type === 'multiselect') {
    const values = def.options.map((o) => (typeof o === 'string' ? o : o.value));
    const seen = new Set<string>();
    values.forEach((val, i) => {
      if (seen.has(val)) src.diag('SD033', [...path, 'options', i], `duplicate option '${val}'`);
      seen.add(val);
      // Filters and spreadsheets write several values as a,b.
      if (def.type === 'multiselect' && (val.includes(',') || val !== val.trim()))
        src.diag('SD049', [...path, 'options', i], `option '${val}' has a comma or outer space`);
    });
    for (const one of [def.default ?? []].flat())
      if (!one.startsWith('=') && !seen.has(one))
        src.diag('SD034', [...path, 'default'], `default '${one}' is not an option`, {
          hint: didYouMean(one, values) ?? `options: ${values.join(', ')}`,
        });
  }
}

export function checkObjects(objects: ParsedObject[], app: AppInput | undefined): void {
  const byName = new Map<string, ParsedObject>();
  for (const o of objects) {
    const name = o.def.object;
    if (name.startsWith(RESERVED_OBJECT_PREFIX)) {
      o.src.diag(
        'SD032',
        ['object'],
        `object name '${name}' uses reserved prefix '${RESERVED_OBJECT_PREFIX}'`,
      );
    } else if ((BUILTIN_OBJECTS as readonly string[]).includes(name)) {
      o.src.diag('SD032', ['object'], `object name '${name}' is a platform object`, {
        hint: `rename it: ${BUILTIN_OBJECTS.join(' and ')} are the platform's own`,
      });
    }
    const first = byName.get(name);
    if (first) {
      o.src.diag('SD031', ['object'], `object '${name}' already defined`, {
        hint: `first defined in ${first.src.path}`,
      });
    } else byName.set(name, o);
    const stem = basename(o.src.path, extname(o.src.path));
    if (stem !== name)
      o.src.diag(
        'SD038',
        ['object'],
        `object '${name}' is in file '${stem}${extname(o.src.path)}'`,
      );
  }

  const roles = app?.roles ? new Set(app.roles) : undefined;
  const fieldMap = objectFields(objects.map(fieldsOf));
  for (const o of objects) {
    const visit = (fields: ParsedField[], siblings: ParsedField[] = []): void => {
      for (const f of fields) {
        if (f.def.type === 'link' && !byName.has(f.def.to) && f.def.to !== 'user') {
          (f.src ?? o.src).diag('SD030', [...f.path, 'to'], `link target '${f.def.to}' not found`, {
            hint: didYouMean(f.def.to, [...byName.keys(), 'user']),
          });
        }
        if (f.def.type === 'link' && f.def.filter !== undefined)
          checkLinkFilter(o, f, siblings, fieldMap);
        visit(f.children, f.children);
      }
    };
    visit(o.fields);
    checkBelongs(o, objects);
    const scope = checkComputed(o);
    checkWorkflow(o, scope, fieldMap);
    checkChecks(o, scope, (at, none, where) => {
      if (!byName.has(none)) return didYouMean(none, [...byName.keys()]) ?? '';
      checkFilled(
        o,
        { src: o.src, path: at, to: none, filter: where, code: 'SD056' },
        o.fields,
        fieldMap,
      );
      return undefined;
    });
    checkUnique(o);
    checkFieldCodes(o);
    checkReminders(o, fieldMap.get(o.def.object)!, fieldMap);
    checkKeep(o, fieldMap.get(o.def.object)!);
    checkFetch(o, byName);
    checkRollups(o, byName, fieldMap);
    checkLiveCopies(o, byName);
    if (o.def.naming !== undefined) checkNaming(o);
    const title = o.def.title_field;
    const titleRaw = title === undefined ? undefined : o.def.fields[title];
    const titleType = isPlainObject(titleRaw) ? titleRaw['type'] : titleRaw;
    if (title !== undefined && (titleRaw === undefined || titleType === 'table')) {
      o.src.diag('SD041', ['title_field'], `title field '${title}' not found`, {
        hint: didYouMean(title, Object.keys(o.def.fields)),
      });
    }
    for (const [i, s] of (o.def.search ?? []).entries()) {
      const raw = o.def.fields[s];
      const type = isPlainObject(raw) ? raw['type'] : raw;
      if (s === 'record_name' && o.def.naming !== undefined) continue;
      if (typeof type !== 'string' || !(SEARCH_TYPES as readonly string[]).includes(type)) {
        o.src.diag(
          'SD046',
          ['search', i],
          raw === undefined
            ? `search field '${s}' not found`
            : `cannot search ${String(type)} field '${s}'`,
          raw === undefined ? { hint: didYouMean(s, Object.keys(o.def.fields)) } : {},
        );
      }
    }
    const permSrc = o.permSrc ?? o.src;
    for (const role of Object.keys(o.def.permissions ?? {})) {
      const path = ['permissions', role];
      if (!isName(role)) permSrc.diag('SD014', path, `invalid role name '${role}'`, { key: true });
      else if (roles && !roles.has(role)) {
        permSrc.diag('SD036', path, `role '${role}' is not declared in app.yaml`, {
          key: true,
          hint:
            didYouMean(role, roles) ??
            `add ${role} to roles in app.yaml (now ${[...roles].join(', ')}), or rename it here`,
        });
      }
      const where = o.permissions[role]?.where;
      if (where !== undefined)
        checkRowRule(
          permSrc,
          [...path, 'where'],
          where,
          fieldMap.get(o.def.object)!,
          fieldMap,
          o.permissions[role]!.ops.filter((op) => op === 'create' || op === 'update'),
        );
    }
  }
  checkFieldRules(objects, app?.roles);
}

const SYSTEM_EXPR: [string, ExprType][] = [
  ['id', 'string'],
  ['record_name', 'string'],
  ['created_by', 'string'],
  ['updated_by', 'string'],
  ['created_at', 'datetime'],
  ['updated_at', 'datetime'],
];

/** Computed expressions (D-063): syntax, fields, types, and no cycles between fields. */
function checkComputed(o: ParsedObject): ExprScope {
  const typed = (fields: ParsedField[]) =>
    new Map(
      fields.flatMap((f) => {
        const t = exprTypeOf(f.def.type);
        return t ? [[f.name, t] as const] : [];
      }),
    );
  const top: ExprScope = {
    fields: new Map([...SYSTEM_EXPR, ...typed(o.fields)]),
    tables: new Map(
      o.fields
        .filter((f) => f.def.type === 'table')
        .map((f) => [f.name, typed(f.children) as Map<string, ExprType>]),
    ),
  };
  const pathOf = (f: ParsedField) => [
    ...f.path,
    (f.def as { computed?: string }).computed === undefined ? 'default' : 'computed',
  ];
  const deps = new Map<string, { refs: string[]; f: ParsedField }>();
  const one = (f: ParsedField, scope: ExprScope, prefix: string) => {
    const worked = workedText(f);
    const text = (f.def as { computed?: string }).computed ?? worked;
    if (text === undefined) return;
    const path = pathOf(f);
    const bad = (message: string, hint: string) =>
      (f.src ?? o.src).diag('SD062', [...f.path, 'default'], message, { hint });
    if (worked !== undefined) {
      if ((f.def as { computed?: string }).computed !== undefined)
        return bad(`'${f.name}' is computed; nobody types it`, 'remove default, or computed');
      if (f.name === o.def.workflow?.field)
        return bad(`'${f.name}' is a workflow field`, 'its first state is workflow.initial');
    }
    try {
      const e = parseExpr(text);
      const got = checkExpr(e, scope);
      const want = exprTypeOf(f.def.type);
      if (want && want !== 'table' && got !== want && got !== 'null' && got !== 'any')
        throw new ExprError('EX004', 1, `gives ${got}, but '${f.name}' is ${f.def.type}`);
      deps.set(prefix + f.name, {
        f,
        refs: exprRefs(e).map((r) =>
          !prefix ? r : r.includes('.') ? r.split('.')[1]! : prefix + r,
        ),
      });
    } catch (err) {
      if (!(err instanceof ExprError)) throw err;
      const copied = /^\s*([a-z]\w*)\.[a-z]\w*\s*$/.exec(worked ?? '');
      const beside = prefix ? o.fields.find((x) => `${x.name}.` === prefix)!.children : o.fields;
      const link = beside.some((x) => x.name === copied?.[1] && x.def.type === 'link');
      (f.src ?? o.src).diag(err.code, path, `${err.message} (col ${err.col})`, {
        hint: link ? `write fetch: ${worked!.trim()}, refetch: true in its place` : err.hint,
      });
    }
  };
  const later = o.fields.filter((f) => {
    const d = f.def as { computed?: string; live?: boolean };
    return d.computed !== undefined || workedText(f) !== undefined || d.live || isRollup(f);
  });
  const record = recordScope(o.def.object, top.fields, new Set(later.map((f) => f.name)));
  for (const f of o.fields) {
    one(f, top, '');
    if (f.def.type === 'table') {
      const row: ExprScope = { fields: typed(f.children), tables: new Map(), record };
      for (const c of f.children) one(c, row, `${f.name}.`);
    }
  }
  // Cycles: walk computed-to-computed edges.
  const state = new Map<string, 'open' | 'done'>();
  const walk = (key: string, trail: string[]): void => {
    const node = deps.get(key);
    if (!node || state.get(key) === 'done') return;
    if (state.get(key) === 'open') {
      const cycle = [...trail.slice(trail.indexOf(key)), key];
      (node.f.src ?? o.src).diag('EX005', pathOf(node.f), `cycle: ${cycle.join(' -> ')}`);
      return;
    }
    state.set(key, 'open');
    for (const r of node.refs) walk(r, [...trail, key]);
    state.set(key, 'done');
  };
  for (const key of deps.keys()) walk(key, []);
  return top;
}

/** `fetch: <link>.<field>` (D-067), over one or two links: a field of the target, same type. */
function checkFetch(o: ParsedObject, byName: Map<string, ParsedObject>): void {
  const scan = (fields: ParsedField[]) => {
    for (const f of fields) {
      if (f.def.type === 'table') scan(f.children);
      const {
        fetch: spec,
        refetch,
        live,
      } = f.def as Record<'fetch', string | undefined> &
        Partial<Record<'refetch' | 'live', boolean>>;
      if (refetch && (spec === undefined || live))
        (f.src ?? o.src).diag(
          'SD045',
          [...f.path, 'refetch'],
          live ? `'${f.name}' follows its source already` : 'refetch needs fetch',
          { hint: 'remove refetch' },
        );
      if (spec === undefined) continue;
      const path = [...f.path, 'fetch'];
      const bad = (msg: string, hint?: string) =>
        (f.src ?? o.src).diag('SD045', path, msg, { hint });
      if (f.def.type === 'table' || f.def.type === 'attachment') {
        bad(
          `${f.def.type === 'table' ? 'a table' : 'an attachment'} field cannot fetch`,
          'leave fetch out: only plain values are copied',
        );
        continue;
      }
      if ((f.def as { computed?: string }).computed !== undefined) {
        bad(`'${f.name}' is computed; it cannot also fetch`);
        continue;
      }
      const at = (object: string | undefined) =>
        object === undefined ? fields : (byName.get(object)?.fields ?? []);
      const { hops, field: tf, miss } = walkFields(spec, at);
      const target = hops.at(-1)?.to;
      // An unknown object is told at the link itself.
      if (miss?.object !== undefined && !byName.has(miss.object)) continue;
      if (miss?.link) {
        bad(
          `'${miss.name}' is not a link field ${miss.object === undefined ? 'here' : `of ${miss.object}`}`,
          didYouMean(
            miss.name,
            at(miss.object)
              .filter((x) => x.def.type === 'link')
              .map((x) => x.name),
          ),
        );
        continue;
      }
      if (!tf || tf.def.type === 'table') {
        const name = spec.split('.').at(-1)!;
        bad(
          `'${name}' is not a field of ${target}`,
          didYouMean(
            name,
            at(target).map((x) => x.name),
          ),
        );
        continue;
      }
      const kind = (t: FieldType) => (t === 'multiselect' ? t : exprTypeOf(t));
      if (kind(tf.def.type) !== kind(f.def.type))
        bad(`${target}.${tf.name} is ${tf.def.type}, '${f.name}' is ${f.def.type}`);
    }
  };
  scan(o.fields);
}

/** Whether the sum of `e` over records is `e` of the sums: no product, rounding or condition of fields. */
function adds(e: Expr): boolean {
  if (e.k === 'ref') return true;
  if (e.k === 'neg') return adds(e.e);
  if (e.k === 'bin') return (e.op === '+' || e.op === '-') && adds(e.l) && adds(e.r);
  const [value, other] = e.k === 'call' && e.fn === 'coalesce' ? e.args : [];
  return !!value && other?.k === 'num' && Number(other.v) === 0 && adds(value);
}

/** How a sum of a field that is worked out from sums is written: its parts, joined on this side. */
function partsHint(
  f: ParsedField,
  object: string,
  fields: readonly ParsedField[],
  name: string,
): string {
  const plain = 'count or sum a field the record has by itself';
  const text = fields.find((x) => x.name === name)?.def as { computed?: string } | undefined;
  if (text?.computed === undefined || rollupInput(f).sum === undefined) return plain;
  let refs: string[];
  try {
    const e = parseExpr(text.computed);
    if (!adds(e))
      return `'${name}' is no plain sum of its parts, so sums of them give another figure: let a hook keep it in a field of ${object}`;
    refs = [...new Set(exprRefs(e))];
  } catch {
    return plain; // told at the formula
  }
  const parts = refs.flatMap((r) => {
    const from = fields.find((x) => x.name === r);
    const { sum } = from ? rollupInput(from) : {};
    return from && (sum !== undefined || countBehind(fields, r) === undefined)
      ? [`${r}: { type: ${f.def.type}, sum: ${sum ?? `${object}.${r}`} }`]
      : [];
  });
  return parts.length < refs.length
    ? plain
    : `sum its parts here, each by a link to this object: ${parts.join(', ')}; then ${f.name}: { type: ${f.def.type}, computed: '${text.computed}' }`;
}

/** SD055: `count: <object>` and `sum: <object>.<field>` (D-279). */
function checkRollups(
  o: ParsedObject,
  byName: Map<string, ParsedObject>,
  all: ReturnType<typeof objectFields>,
): void {
  const self = o.def.object;
  for (const f of [...o.fields, ...o.fields.flatMap((x) => x.children)]) {
    const d = rollupInput(f) as ReturnType<typeof rollupInput> & Record<string, unknown>;
    const key = d.sum === undefined ? 'count' : 'sum';
    const bad = (at: string, msg: string, hint?: string) =>
      (f.src ?? o.src).diag('SD055', [...f.path, at], msg, { hint });
    if (!isRollup(f)) {
      for (const k of ['via', 'where'])
        if (d[k] !== undefined) bad(k, `'${k}' goes with count or sum`);
      continue;
    }
    if (!o.fields.includes(f)) {
      bad(key, `a table row has no records that link to it`, `put '${f.name}' on ${self}`);
      continue;
    }
    if (d.count !== undefined && d.sum !== undefined) {
      bad('count', `'${f.name}' counts and sums`, 'make two fields');
      continue;
    }
    for (const k of ['computed', 'fetch', 'default', 'required', 'unique', 'write'])
      if (d[k] !== undefined && d[k] !== false)
        bad(k, `'${f.name}' is always worked out from ${key}`, `remove ${k}`);
    const { object, field, fields, links, link } = rollupParts(
      f,
      self,
      (n) => byName.get(n)?.fields ?? [],
    );
    if (!byName.has(object)) {
      bad(key, `object '${object}' not found`, didYouMean(object, [...byName.keys()]));
      continue;
    }
    if (!links.length) {
      bad(
        key,
        `${object} has no link field to ${self}`,
        `give it one: { type: link, to: ${self} }`,
      );
      continue;
    }
    if (link === undefined || !links.includes(link)) {
      bad(
        d.via === undefined ? key : 'via',
        d.via === undefined
          ? `${object} links to ${self} more than once`
          : `'${d.via}' is not a link of ${object} to ${self}`,
        `via: ${links.join(' | ')}`,
      );
      continue;
    }
    /** One step only: a count that follows another one would have to go round. */
    const follows = (name: string, at: string) => {
      const count = countBehind(fields, name);
      if (count === undefined) return;
      const what =
        count === name ? `counts records itself` : `is computed from the count '${count}'`;
      bad(at, `${object}.${name} ${what}`, partsHint(f, object, fields, name));
    };
    if (field !== undefined) {
      const from = fields.find((x) => x.name === field);
      const fit = d.type === 'decimal' ? ['decimal', 'int'] : [d.type];
      if (!from || !fit.includes(from.def.type))
        bad(
          'sum',
          from
            ? `${object}.${field} is ${from.def.type}, '${f.name}' is ${d.type}`
            : `'${field}' is not a field of ${object}`,
          from
            ? undefined
            : didYouMean(
                field,
                fields.filter((x) => fit.includes(x.def.type)).map((x) => x.name),
              ),
        );
      else follows(field, 'sum');
    }
    if (d.where !== undefined) {
      const src = f.src ?? o.src;
      const at = [...f.path, 'where'];
      if (/\$(user|now|today)\b/.test(d.where))
        bad('where', 'the value is stored: it cannot depend on who looks or when');
      else checkRowRule(src, at, d.where, all.get(object)!);
      for (const t of filterTerms(d.where)) if (t.key !== undefined) follows(t.field, 'where');
    }
  }
}

/** SD053 and the filter codes of `keep` (D-270). */
function checkKeep(
  o: ParsedObject,
  fields: NonNullable<ReturnType<ReturnType<typeof objectFields>['get']>>,
): void {
  const k = o.def.keep;
  if (!k) return;
  const dates = [
    'created_at',
    ...o.fields
      .filter((f) => f.def.type === 'date' || f.def.type === 'datetime')
      .map((f) => f.name),
  ];
  if (!dates.includes(k.after))
    o.src.diag('SD053', ['keep', 'after'], `'${k.after}' is not a date field of ${o.def.object}`, {
      hint: didYouMean(k.after, dates),
    });
  const marked = o.fields.some(
    (f) =>
      (f.def as { personal?: boolean }).personal ||
      f.children.some((c) => (c.def as { personal?: boolean }).personal),
  );
  if (k.then === 'erase' && !marked)
    o.src.diag('SD053', ['keep', 'then'], `${o.def.object} has no personal fields to erase`, {
      hint: 'mark them with personal: true, or then: delete',
    });
  if (k.where !== undefined) {
    if (/\$user\b/.test(k.where))
      o.src.diag('SD053', ['keep', 'where'], 'nobody is signed in when the time is over');
    checkRowRule(o.src, ['keep', 'where'], k.where, fields);
  }
}

/** SD051 and the filter and notice codes of `reminders` (D-252). */
function checkReminders(
  o: ParsedObject,
  fields: NonNullable<ReturnType<ReturnType<typeof objectFields>['get']>>,
  objects: ReturnType<typeof objectFields>,
): void {
  for (const [name, r] of Object.entries(o.def.reminders ?? {})) {
    const path = ['reminders', name];
    const dates = o.fields.filter((f) => f.def.type === 'date' || f.def.type === 'datetime');
    if (!dates.some((f) => f.name === r.date))
      o.src.diag('SD051', [...path, 'date'], `'${r.date}' is not a date field of ${o.def.object}`, {
        hint: didYouMean(
          r.date,
          dates.map((f) => f.name),
        ),
      });
    if ((r.before === undefined) === (r.after === undefined))
      o.src.diag('SD051', path, `reminder '${name}' needs one of before and after`, { key: true });
    if (r.where !== undefined) {
      if (/\$user\b/.test(r.where))
        o.src.diag('SD051', [...path, 'where'], `nobody is signed in when reminders are sent`, {
          hint: 'name the person under notify: to: <user link field>',
        });
      checkRowRule(o.src, [...path, 'where'], r.where, fields);
    }
    checkNotify(o, r.notify, [...path, 'notify'], objects);
  }
}

const RANGES = new Set(['gt', 'gte', 'lt', 'lte']);

const RANGE_TYPES = new Set(['int', 'decimal', 'money', 'date', 'datetime']);

/**
 * A permission's `where` (SD047, D-195): stricter than other filters, as the server also
 * decides it on a single record and must agree with the database: no text ranges, no `like`.
 */
export function checkRowRule(
  src: SourceFile,
  path: PathSeg[],
  where: string,
  fields: NonNullable<ReturnType<ReturnType<typeof objectFields>['get']>>,
  /** With it the rule may go over links (`trainer.user`, D-278). */
  all?: ReturnType<typeof objectFields>,
  /** What the role may do besides that decides which records are its own. */
  writes: readonly string[] = [],
): void {
  type Place = typeof fields;
  const ways: RuleWays<Place, Place extends Map<string, infer F> ? F : never> = {
    field: (at, name) => at.get(name),
    to: (f) => (f.type === 'link' ? f.to : undefined),
    object: (name) => all?.get(name),
    rows: (at, name) => {
      if (at.has(name)) return at.get(name)!.sub;
      const part = all?.get(name);
      return part && [...part.values()].some((f) => f.belongs && all!.get(f.to!) === at)
        ? part
        : undefined;
    },
  };
  const tables = new Set<string>();
  const bad = (message: string, hint: string | undefined) =>
    src.diag('SD047', path, message, { hint });
  const terms = ruleTerms(where);
  if (!terms.length) bad('the row rule is empty', 'write field=value, or remove where');
  for (const term of terms) {
    if (term.key === undefined) {
      bad(`'${term.text}' is not field=value or field[op]=value`, 'e.g. status=published');
      continue;
    }
    const { field: name, op, value } = term;
    const way = all || !name.includes('.') ? walkRule(name, fields, ways) : undefined;
    // A part misspelled is told as such, not as a path of links.
    const far = ruleTooFar(name, way?.rows !== undefined || way?.miss !== undefined);
    if (far) {
      bad(far, 'copy a value nearer with fetch, or give the record a link of its own');
      continue;
    }
    const { field: info, miss } = way ?? {};
    if (!info || info.type === 'table' || info.type === 'attachment') {
      const of = miss?.object === undefined ? '' : ` of ${miss.object}`;
      const there = miss?.at?.get(miss.name);
      bad(
        info
          ? `cannot limit rows by ${info.type} field '${name}'`
          : miss?.again
            ? `'${miss.name}' has rows too: a rule asks the rows of one table`
            : miss?.link
              ? `'${miss.name}' is not a link field${of}`
              : `unknown field '${miss?.name ?? name}'${of}`,
        info
          ? 'use a scalar or link field'
          : !miss
            ? `this rule reads this object only: add a field with fetch: ${name} and use it`
            : miss.object === 'user'
              ? 'compare the link itself: <link to user>=$user'
              : miss.again
                ? `leave out '${miss.name}', or start the path there`
                : there
                  ? `it is ${there.type === 'system' ? 'kept by the platform' : `of type ${there.type}`}: only links lead to other fields`
                  : didYouMean(miss.name, [
                      ...(miss.at?.keys() ?? []),
                      ...(miss.at && miss.link
                        ? [...(all?.keys() ?? [])].filter((o) => ways.rows(miss.at!, o))
                        : []),
                    ]),
      );
      continue;
    }
    const f =
      info.type === 'system'
        ? SYSTEM_FILTER_FIELDS[name.split('.').at(-1)!]!
        : { ...info, type: info.type };
    if (
      !['eq', 'ne', 'in', 'null'].includes(op) &&
      !(RANGES.has(op) && RANGE_TYPES.has(f.type)) &&
      f.type !== 'multiselect'
    ) {
      bad(
        `a row rule cannot use [${op}] on ${f.type} field '${name}'`,
        'use eq, ne, in or null; gt, gte, lt and lte on numbers and dates',
      );
      continue;
    }
    if (way?.rows) {
      const table = way.rows.name;
      if (writes.length && !way.rows.of.has(table) && all?.get(table) === fields) {
        bad(
          `the rule asks the '${table}' records themselves: whoever may ${writes.join(' and ')} one lets themselves in`,
          'give the role read only, or limit it by a field of the record',
        );
        continue;
      }
      if (!['eq', 'in'].includes(op)) {
        bad(
          `a rule about the rows of '${table}' cannot use [${op}]`,
          'one row that meets it is enough: use = or [in]',
        );
        continue;
      }
      if (tables.has(table))
        bad(
          `a rule asks the rows of '${table}' once`,
          'two conditions could be met by two different rows',
        );
      tables.add(table);
    }
    const p = filterProblem(name, f, op as FilterOp, value);
    if (p) bad(p.message, p.hint);
  }
}

/** Each role's permission: `all`, a list of operations, or `{ ops, only, where }`. */
export function parsePermissions(
  src: SourceFile,
  raw: Record<string, unknown>,
): Record<string, Permission> {
  const out: Record<string, Permission> = {};
  const ruleKeys = Object.keys(permissionRuleSchema.shape);
  for (const [role, v] of Object.entries(raw)) {
    const path = ['permissions', role];
    if (isPlainObject(v)) {
      const r = parseWith(src, permissionRuleSchema, v, path, () => ruleKeys);
      if (r?.ops)
        out[role] = {
          ops: r.ops,
          ...(r.only ? { only: r.only } : {}),
          ...(r.where === undefined ? {} : { where: r.where }),
        };
      else out[role] = { ops: permissionOps.parse('all') };
    } else {
      const ops = parseWith(src, permissionOps, v, path, () => []);
      // One that cannot be read is told here; what others say of the role is not wrong for it.
      out[role] = { ops: Array.isArray(ops) ? ops : permissionOps.parse('all') };
    }
  }
  return out;
}

const PG_MAX = 63;

/** Database-level limits: schema and child table names, app currency (D-019). */
export function checkDbNames(
  app: { src: SourceFile; def: AppInput },
  objects: ParsedObject[],
): void {
  if (`app_${app.def.app}`.length > PG_MAX) {
    app.src.diag(
      'SD042',
      ['app'],
      `app name '${app.def.app}' is longer than ${PG_MAX - 4} characters`,
    );
  }
  let moneyAt: ParsedObject | undefined;
  for (const o of objects) {
    for (const f of o.fields) {
      const table = `${o.def.object}__${f.name}`;
      if (f.def.type === 'table' && table.length > PG_MAX) {
        (f.src ?? o.src).diag(
          'SD042',
          f.path,
          `table name '${table}' is longer than ${PG_MAX} characters`,
          {
            key: true,
          },
        );
      }
      const all = [f, ...f.children];
      if (!moneyAt && all.some((x) => x.def.type === 'money')) moneyAt = o;
    }
  }
  if (moneyAt && app.def.currency === undefined) {
    app.src.diag(
      'SD043',
      ['app'],
      `app has money fields (e.g. in '${moneyAt.def.object}') but no currency`,
      {
        key: true,
      },
    );
  }
}

function checkNaming(o: ParsedObject): void {
  const pattern = o.def.naming ?? '';
  const scalarFields = new Set(
    Object.entries(o.def.fields)
      .filter(([, v]) => {
        const t = isPlainObject(v) ? v['type'] : v;
        return t !== 'table' && t !== 'attachment' && t !== 'multiselect';
      })
      .map(([k]) => k),
  );
  const stray = pattern.replace(/\{[^{}]*\}/g, '');
  if (/[{}]/.test(stray)) {
    o.src.diag('SD035', ['naming'], `unbalanced braces in '${pattern}'`);
    return;
  }
  for (const [, token = ''] of pattern.matchAll(/\{([^{}]*)\}/g)) {
    if (DATE_TOKENS.has(token) || /^#{1,10}$/.test(token) || scalarFields.has(token)) continue;
    o.src.diag('SD035', ['naming'], `unknown naming token '{${token}}'`, {
      hint: didYouMean(token, [...DATE_TOKENS, ...scalarFields]),
    });
  }
}
