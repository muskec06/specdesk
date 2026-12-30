// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The filters of a page in the studio (faz-30/02b): which there are, which the page could have, and
 * the patch ops that make them.
 */
import { isMap, isScalar, type LineCounter, type Node, type YAMLMap } from 'yaml';
import {
  farField,
  PAGE_FILTER_KINDS,
  PAGE_PERIODS,
  unlikeFilter,
  type ObjectDef,
  type PageFilter,
  type SignalDef,
} from '@specdesk/spec/browser';
import { label as i18nLabel, t, type Lang, type MessageKey } from '../i18n.js';
import { t as ts } from '../i18n-studio.js';
import { blockObject, condFields, linkedCondFields, type CondField } from './conditions.js';
import { labelOps, labelText, modelRows, type LabelText, type PatchOp } from './object-editor.js';
import type { BlockRow } from './page-editor.js';
import type { StudioDiagnostic } from './studio.js';

export interface FilterRow {
  name: string;
  text: LabelText;
  /** Object and the field it is narrowed by, in the order of the file. */
  on: [object: string, field: string][];
  default: string;
  problems: StudioDiagnostic[];
}

const text = (n: unknown): string =>
  isScalar(n) && n.value !== null && n.value !== undefined ? String(n.value) : '';

/** The `filters` of a page as written. */
export function filterRows(
  page: YAMLMap,
  lang: Lang,
  diagnostics: StudioDiagnostic[],
  lc: LineCounter,
): FilterRow[] {
  const all = page.get('filters', true);
  if (!isMap(all)) return [];
  return all.items.map((p) => {
    const f = isMap(p.value) ? p.value : undefined;
    const on = f?.get('on', true);
    const lineOf = (at: number) => lc.linePos(at).line;
    const start = (p.key as Node).range?.[0] ?? 0;
    const end = (p.value as Node | null)?.range?.[1] ?? start;
    const [from, to] = [lineOf(start), Math.max(lineOf(start), lineOf(Math.max(start, end - 1)))];
    return {
      name: text(p.key),
      text: labelText(f?.get('label', true), lang),
      on: isMap(on) ? on.items.map((x): [string, string] => [text(x.key), text(x.value)]) : [],
      default: text(f?.get('default', true)),
      problems: diagnostics.filter((d) => d.line >= from && d.line <= to),
    };
  });
}

/** Objects whose blocks a filter can narrow, in the order of the page (`filteredObject`). */
export function filterableObjects(
  blocks: BlockRow[],
  objects: ObjectDef[],
  signals: readonly SignalDef[] = [],
): { def: ObjectDef; dates: string[] }[] {
  const found = new Map<string, { def: ObjectDef; dates: string[] }>();
  const visit = (rows: BlockRow[]) => {
    for (const b of rows) {
      visit(b.children ?? []);
      for (const tab of b.tabs ?? []) visit(tab.blocks);
      const s = b.settings;
      const alone = b.kind === 'record' && (s['id'] || s['form'] === 'true');
      if (!b.kind || alone || ['activity', 'component', 'section', 'tabs'].includes(b.kind))
        continue;
      // One value by its key is what it is, whatever the page is narrowed to.
      if (s['key']) continue;
      const def = blockObject(s, objects, signals);
      if (!def) continue;
      const at = found.get(def.name) ?? { def, dates: [] };
      found.set(def.name, at);
      // The dates the page counts by already.
      at.dates.push(...[s['date'], s['group']].filter((x): x is string => Boolean(x)));
    }
  };
  visit(blocks);
  return [...found.values()];
}

/**
 * The fields of an object a page filter can read, also over a link; `id` is the record itself.
 * `more`: paths that go further and are asked for by name.
 */
export function filterFields(
  def: ObjectDef,
  lang: Lang,
  objects: ObjectDef[],
  more: readonly string[] = [],
): CondField[] {
  const rows = modelRows(def, lang);
  const linked = linkedCondFields(rows, objects, lang);
  const further = more.flatMap((path): CondField[] => {
    if (linked.some((f) => f.name === path)) return [];
    const f = farField(objects, def, path)?.field;
    return f
      ? [
          {
            name: path,
            label: i18nLabel(f.label, lang),
            type: f.type,
            ...(f.options
              ? {
                  options: f.options.map((x) => ({
                    value: x.value,
                    label: i18nLabel(x.label, lang),
                  })),
                }
              : {}),
            ...(f.to ? { to: f.to } : {}),
          },
        ]
      : [];
  });
  return [
    { name: 'id', label: i18nLabel(def.label, lang), type: 'link', to: def.name },
    ...[...condFields(rows, lang), ...linked, ...further].filter((f) => PAGE_FILTER_KINDS[f.type]),
  ];
}

const shape = (f: CondField) => ({
  type: f.type,
  ...(f.options ? { options: f.options.map((o) => o.value) } : {}),
  ...(f.to ? { to: f.to } : {}),
});
const alike = (a: CondField, b: CondField) => !unlikeFilter(shape(a), shape(b));

const fieldIn = (objects: ObjectDef[], object: string, field: string, lang: Lang) => {
  const def = objects.find((o) => o.name === object);
  return def && filterFields(def, lang, objects, [field]).find((f) => f.name === field);
};

/** What a filter is, by the first field that is known. */
export function filterField(
  row: FilterRow,
  objects: ObjectDef[],
  lang: Lang,
): CondField | undefined {
  for (const [object, field] of row.on) {
    const f = fieldIn(objects, object, field, lang);
    if (f) return f;
  }
  return undefined;
}

/** Fields `object` can follow the filter by: they mean the same as those of the other objects. */
export function followFields(
  row: FilterRow,
  object: string,
  objects: ObjectDef[],
  lang: Lang,
): CondField[] {
  const def = objects.find((o) => o.name === object);
  if (!def) return [];
  const others = { ...row, on: row.on.filter(([o]) => o !== object) };
  const like = filterField(others, objects, lang);
  return filterFields(def, lang, objects).filter((f) => !like || alike(like, f));
}

/** Values a filter can start with, as in the file; none for a record. */
export function startValues(field: CondField | undefined, lang: Lang) {
  const kind = field && PAGE_FILTER_KINDS[field.type];
  if (kind === 'period')
    return PAGE_PERIODS.map((p) => ({ value: p, label: t(`period.${p}` as MessageKey, lang) }));
  if (kind !== 'choice') return [];
  return field!.type === 'bool'
    ? [
        { value: 'true', label: t('value.yes', lang) },
        { value: 'false', label: t('value.no', lang) },
      ]
    : (field!.options ?? []);
}

/** Fields every object has. */
const SYSTEM = /^(created|updated)_(at|by)$/;

export interface NewFilter {
  /** Its name in the file and the address. */
  name: string;
  kind: PageFilter['kind'];
  text: string;
  set: { label?: string | Record<string, string>; on: Record<string, string> };
}

/** Filters this page could have and has not: a period, then what several blocks share, then the rest. */
export function newFilters(
  blocks: BlockRow[],
  rows: FilterRow[],
  objects: ObjectDef[],
  lang: Lang,
  signals: readonly SignalDef[] = [],
): NewFilter[] {
  const here = filterableObjects(blocks, objects, signals);
  const taken = new Set(rows.map((r) => r.name));
  const free = (name: string) => {
    let n = name;
    for (let i = 2; taken.has(n); i++) n = `${name}_${i}`;
    taken.add(n);
    return n;
  };
  const used = new Set(rows.flatMap((r) => r.on.map((x) => x.join('.'))));
  const found: (Omit<NewFilter, 'name'> & { base: string })[] = [];

  if (!rows.some((r) => ['date', 'datetime'].includes(filterField(r, objects, lang)?.type ?? ''))) {
    const on: Record<string, string> = {};
    for (const { def, dates } of here) {
      const fields = filterFields(def, lang, objects, dates).filter(
        (f) => PAGE_FILTER_KINDS[f.type] === 'period',
      );
      // When a record was typed in is what nobody means by a period, unless the page counts by it.
      const best =
        fields.find((f) => dates.includes(f.name)) ??
        fields.find((f) => !SYSTEM.test(f.name) && !f.name.includes('.'));
      if (best) on[def.name] = best.name;
    }
    const [{ set: label }] = labelOps(
      'label',
      labelText(undefined, lang),
      ts('studio.filter.period', lang),
      lang,
    ) as [PatchOp];
    if (Object.keys(on).length)
      found.push({
        base: 'period',
        kind: 'period',
        text: ts('studio.filter.period', lang),
        set: { label: label as string | Record<string, string>, on },
      });
  }

  const groups: { field: CondField; base: string; label: string; on: Record<string, string> }[] =
    [];
  for (const { def, dates } of here)
    for (const field of filterFields(def, lang, objects, dates)) {
      // Any text and any field of a linked record would be a long list: those its charts group by.
      const asked = PAGE_FILTER_KINDS[field.type] === 'value' || field.name.includes('.');
      if (asked && !dates.includes(field.name)) continue;
      const name = field.name.slice(field.name.lastIndexOf('.') + 1);
      const far = farField(objects, def, field.name);
      if (PAGE_FILTER_KINDS[field.type] === 'period' || used.has(`${def.name}.${field.name}`))
        continue;
      const target = field.to && field.to !== 'user' ? field.to : undefined;
      // One record in every object that points to it; other choices go by the field's name.
      const same = groups.find(
        (g) =>
          !g.on[def.name] && alike(g.field, field) && (target !== undefined || g.base === name),
      );
      if (same) same.on[def.name] = field.name;
      else
        groups.push({
          field,
          base: field.name === 'id' ? def.name : name,
          // As the page itself will call it.
          label: far ? i18nLabel(far.field.label, lang) : field.label,
          on: { [def.name]: field.name },
        });
    }
  for (const g of groups)
    found.push({
      base: g.base,
      kind: PAGE_FILTER_KINDS[g.field.type]!,
      text: g.label,
      set: { on: g.on },
    });
  const shared = (f: { base: string; kind: string; set: { on: object } }) =>
    f.kind === 'period' ? 99 : SYSTEM.test(f.base) ? 0 : Object.keys(f.set.on).length;
  return found
    .sort((a, b) => shared(b) - shared(a))
    .map(({ base, ...f }) => ({ name: free(base), ...f }));
}

const pathOf = (page: string, name?: string) =>
  `pages.${page}.filters${name === undefined ? '' : `.${name}`}`;

export function addFilterOps(page: string, rows: FilterRow[], f: NewFilter): PatchOp[] {
  return rows.length
    ? [{ at: pathOf(page, f.name), set: f.set }]
    : [{ at: pathOf(page), set: { [f.name]: f.set } }];
}

/** Takes a filter away; the last one with `filters`. */
export const removeFilterOps = (page: string, rows: FilterRow[], name: string): PatchOp[] => [
  { at: pathOf(page, rows.length > 1 ? name : undefined), remove: true },
];

export const moveFilterOps = (page: string, name: string, by: number): PatchOp[] => [
  { at: pathOf(page, name), move: by },
];

export const filterLabelOps = (page: string, row: FilterRow, value: string, lang: Lang) =>
  labelOps(`${pathOf(page, row.name)}.label`, row.text, value, lang);

/** Sets the field an object follows by, '' for none. A start value that no longer fits goes. */
export function followOps(
  page: string,
  row: FilterRow,
  object: string,
  field: string,
  objects: ObjectDef[],
  lang: Lang,
): PatchOp[] | string {
  const at = pathOf(page, row.name);
  if (field === (row.on.find(([o]) => o === object)?.[1] ?? '')) return [];
  if (!field)
    return row.on.length > 1
      ? [{ at: `${at}.on.${object}`, remove: true }]
      : ts('studio.filter.last', lang);
  const was = filterField(row, objects, lang);
  const now = fieldIn(objects, object, field, lang);
  return [
    { at: `${at}.on.${object}`, set: field },
    ...(row.default && was && now && !alike(was, now)
      ? [{ at: `${at}.default`, remove: true }]
      : []),
  ];
}

export function startOps(
  page: string,
  row: FilterRow,
  value: string,
  field: CondField | undefined,
): PatchOp[] {
  if (value === row.default) return [];
  const at = `${pathOf(page, row.name)}.default`;
  if (!value) return [{ at, remove: true }];
  return [{ at, set: field?.type === 'bool' ? value === 'true' : value }];
}
