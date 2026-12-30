// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Print formats (D-111): one record laid out as a document. A `type: print` view chooses the
 * header fields, sections, child table columns, totals and footer; without one a default
 * format prints every plain field, every child table and the computed money totals.
 */
import {
  COMPANY_TEXT,
  farField,
  type Field,
  type ObjectDef,
  type PaperSize,
  type PrintViewDef,
  type SheetDef,
  type SpecModel,
} from '@specdesk/spec/browser';
import { label, t, type Lang } from '../i18n.js';
import { recordCode, type CodeModel } from './codes.js';
import { matches } from './filters.js';
import { formatValue, recordTitle } from './format.js';
import type { DataSource, DocLike, Organisation } from './source.js';
import {
  fieldOf,
  findView,
  fmtOf,
  linkTargets,
  loadTitles,
  objectDef,
  withFar,
  type Column,
  type ViewOptions,
} from './views.js';

export interface PrintItem {
  field: string;
  label: string;
  text: string;
  /** Drawn with the value (D-312). */
  drawn?: CodeModel;
}

export interface PrintTable {
  field: string;
  label: string;
  columns: Column[];
  rows: string[][];
}

export interface PrintViewModel {
  kind: 'print';
  object: string;
  /** View name; undefined for the default format. */
  view?: string;
  lang: Lang;
  company?: {
    name: string;
    address?: string;
    /** A file of the app's `assets/`. */
    logo?: string;
    /** The logo an admin of the organisation uploaded: its tag (faz-25/04). */
    ownLogo?: string;
    /** Tax number and contact, for the foot of each page. */
    foot?: string[];
  };
  title: string;
  recordName: string;
  /** The record's title when it differs from its number. */
  subtitle?: string;
  header: PrintItem[];
  sections: { label?: string; items: PrintItem[] }[];
  tables: PrintTable[];
  totals: PrintItem[];
  footer?: string;
  /** Of the record: its address, or its number. */
  drawn?: CodeModel;
  /** By its state or the view's condition: every page says so (D-318, D-336). */
  draft?: true;
  /** Not pages but labels (D-319). */
  label?: { paper: PaperSize } | { sheet: SheetDef };
}

/** Print views of an object, in spec order. */
export function printViews(model: SpecModel, object: string): PrintViewDef[] {
  return (model.views ?? []).filter(
    (v): v is PrintViewDef => v.object === object && v.type === 'print',
  );
}

const PLAIN = (f: Field) => !f.hidden && f.type !== 'table' && f.type !== 'attachment';
const NUMERIC = new Set(['int', 'decimal', 'money']);

/** The default format of an object: all plain fields, all child tables, money totals. */
export function defaultPrint(def: ObjectDef): PrintViewDef {
  const totals = def.fields
    .filter((f) => f.type === 'money' && f.computed !== undefined && !f.hidden)
    .map((f) => f.name);
  return {
    object: def.name,
    name: 'print',
    label: { en: 'Print', tr: 'Yazdır' },
    type: 'print',
    header: [],
    sections: [
      { fields: def.fields.filter((f) => PLAIN(f) && !totals.includes(f.name)).map((f) => f.name) },
    ],
    tables: def.fields
      .filter((f) => f.type === 'table' && !f.hidden)
      .map((f) => ({
        field: f.name,
        columns: (f.fields ?? []).filter((c) => !c.hidden).map((c) => c.name),
      })),
    totals,
  };
}

/** `{company.tax_no}` in the text below a document. */
export const footText = (
  text: Record<string, string>,
  model: SpecModel,
  org: Organisation | undefined,
  lang: Lang,
): string => {
  const from: Partial<Record<string, string | null>> = org?.filled
    ? { ...org, filled: null }
    : { ...model.app.company };
  return label(text, lang).replace(COMPANY_TEXT, (_, key: string) => from[key] ?? '');
};

/** Who stands at the top of a paper. */
export function companyOf(
  model: SpecModel,
  org: Organisation | undefined,
  lang: Lang,
): PrintViewModel['company'] {
  // What the organisation filled in stands in for the app's `company` as a whole: an address of
  // somebody else beside its name would be worse than none.
  if (org?.filled)
    return {
      name: org.name,
      ...(org.address ? { address: org.address } : {}),
      ...(org.logo ? { ownLogo: org.logo } : {}),
      foot: [
        ...(org.tax_no ? [t('organisation.taxNo', lang, { no: org.tax_no })] : []),
        ...[org.phone, org.email, org.website].filter((x) => x !== null),
      ],
    };
  return model.app.company ? { ...model.app.company } : undefined;
}

/**
 * The print document of record `id` with print view `view` (undefined: the object's first print
 * view, else the default format). Undefined when the record is not found or hidden.
 */
export async function loadPrintView(
  source: DataSource,
  model: SpecModel,
  object: string,
  id: string,
  view: string | undefined,
  o: ViewOptions,
): Promise<PrintViewModel | undefined> {
  const def = objectDef(model, object);
  let spec: PrintViewDef | undefined;
  if (view !== undefined) {
    const v = findView(model, object, view);
    if (v?.type !== 'print') throw new Error(`${object}.${view} is not a print view`);
    spec = v;
  } else spec = printViews(model, object)[0];
  const isDefault = !spec;
  spec ??= defaultPrint(def);
  const own = await source.get(object, id);
  if (!own) return undefined;
  const paths = [...spec.header, ...spec.sections.flatMap((s) => s.fields), ...spec.totals];
  const far = paths.flatMap((p) => farField(model.objects, def, p)?.field ?? []);
  const [doc = own] = await withFar(source, model, def, [own], paths);
  const targets = linkTargets(def, [doc], [...def.fields, ...far]);
  const fmt = fmtOf(model, o, await loadTitles(source, model, targets));
  const item = (name: string): PrintItem => {
    const f = far.find((x) => x.name === name) ?? fieldOf(def, name, o.lang);
    return {
      field: name,
      label: label(f.label, o.lang),
      text: formatValue(f, doc[name], fmt, doc),
      ...(f.code && typeof doc[name] === 'string' && doc[name]
        ? { drawn: { kind: f.code, text: doc[name] } }
        : {}),
    };
  };
  const title = recordTitle(def, doc);
  // Without a naming the number is a long id that tells nobody anything.
  const number = String(doc.record_name ?? doc.id);
  const recordName = number === doc.id && title ? title : number;
  const vm: PrintViewModel = {
    kind: 'print',
    object,
    lang: o.lang,
    title: label(spec.title ?? def.label, o.lang),
    recordName,
    header: spec.header.map(item),
    sections: spec.sections.map((s) => ({
      ...(s.label ? { label: label(s.label, o.lang) } : {}),
      items: s.fields.map(item),
    })),
    tables: spec.tables.map((t): PrintTable => {
      const f = def.fields.find((x) => x.name === t.field)!;
      const cols = t.columns.map((c) => f.fields!.find((x) => x.name === c)!);
      const rows = Array.isArray(doc[t.field]) ? (doc[t.field] as DocLike[]) : [];
      return {
        field: t.field,
        label: label(f.label, o.lang),
        columns: cols.map((c) => ({
          field: c.name,
          label: label(c.label, o.lang),
          type: c.type,
          align: NUMERIC.has(c.type) ? 'right' : 'left',
        })),
        rows: rows.map((r) => cols.map((c) => formatValue(c, r[c.name], fmt, doc))),
      };
    }),
    totals: spec.totals.map(item),
  };
  if (!isDefault) vm.view = spec.name;
  if (spec.code) vm.drawn = recordCode(spec.code, object, doc);
  if (
    (def.workflow && spec.draft?.includes(String(own[def.workflow.field]))) ||
    (spec.draft_where && matches(spec.draft_where, own, def, { userId: o.userId, now: o.now }))
  )
    vm.draft = true;
  if (title && title !== recordName) vm.subtitle = title;
  if (spec.sheet) vm.label = { sheet: spec.sheet };
  else if (spec.paper) vm.label = { paper: spec.paper };
  // No room for the company on a label.
  if (vm.label) return vm;
  const org = await source.organisation?.();
  const company = companyOf(model, org, o.lang);
  if (company) vm.company = company;
  if (spec.footer) vm.footer = footText(spec.footer, model, org, o.lang);
  return vm;
}
