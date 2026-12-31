// SPDX-License-Identifier: AGPL-3.0-or-later
/** The checks of lists, forms, reports and print formats. */
import { z } from 'zod';
import { COMPANY_TEXT, SEND_REF } from './company-text.js';
import { parseGroupBy } from './far.js';
import { filterTerms } from './filter.js';
import { LABEL_MM, sheetPlaces, type PaperSize } from './labels.js';
import type { Marks } from './marks.js';
import { parseMeasure, parseSides } from './measure.js';
import type {
  CardsDef,
  DatePart,
  DateUnit,
  FormSection,
  I18nText,
  RelatedList,
  ReportGroup,
  ReportMeasure,
  ViewDef,
  ViewType,
} from './model.js';
import { isDatePart, yearGroup } from './over-time.js';
import type { CodeKind } from './schema.js';
import type { PathSeg, SourceFile } from './source.js';
import {
  checkMeasure,
  checkOwnShape,
  checkQuery,
  companyRef,
  farRef,
  farRefs,
  fieldRef,
  fieldRefs,
  GROUPABLE,
  hintFor,
  i18n,
  marksOf,
  NUMERIC,
  peersKey,
  STRIP,
  watchOf,
  type FieldInfo,
  type ObjectFields,
} from './view-fields.js';
import {
  cards,
  DATE_UNITS,
  datesFor,
  GROUP_BY,
  related,
  REPORT_MAX_GROUPS,
  section,
  watch,
} from './view-schemas.js';

export function checkView(
  src: SourceFile,
  at: PathSeg[],
  object: string,
  name: string,
  v: Record<string, unknown>,
  fields: Map<string, FieldInfo>,
  objects: ObjectFields,
): ViewDef | undefined {
  // The list everybody writes first: its name is a word of the platform (D-359).
  const own = v['label'] === undefined && name === 'list' && v['type'] === 'list';
  const base = {
    object,
    name,
    label: own ? { en: 'List', tr: 'Liste' } : i18n(v['label'] as string | undefined, name),
  };
  const copy = (keys: string[]) => {
    const out: Record<string, unknown> = {};
    for (const k of keys) if (v[k] !== undefined) out[k] = v[k];
    return out;
  };
  const q = (key: string, kind: 'filter' | 'sort') =>
    checkQuery(src, [...at, key], v[key] as string | undefined, kind, fields, objects);
  switch (v['type'] as ViewType) {
    case 'list':
    case 'master_detail':
      farRefs(src, [...at, 'columns'], v['columns'] as string[] | undefined, fields, objects);
      q('sort', 'sort');
      q('filter', 'filter');
      if (v['group_by'] !== undefined)
        listGroup(src, [...at, 'group_by'], v['group_by'] as string, fields, objects);
      return {
        ...base,
        type: v['type'],
        ...copy(['columns', 'sort', 'filter', 'page_size', 'group_by', 'edit']),
        ...listMarks(src, at, v, fields, objects),
        ...listTotals(src, at, v, fields),
        ...listStrip(src, at, v, fields),
        ...listCards(src, at, v, fields, objects),
      } as ViewDef;
    case 'tree': {
      const parent = fieldRef(src, [...at, 'parent'], v['parent'], fields, {
        types: ['link'],
        what: 'a tree needs a link to the same object',
      });
      if (parent && parent.to !== object)
        src.diag(
          'VW003',
          [...at, 'parent'],
          `'${String(v['parent'])}' links to ${parent.to}, not ${object}`,
          { hint: `a tree needs a link of ${object} to itself` },
        );
      farRefs(src, [...at, 'columns'], v['columns'] as string[] | undefined, fields, objects);
      q('sort', 'sort');
      q('filter', 'filter');
      return {
        ...base,
        type: 'tree',
        ...copy(['parent', 'columns', 'sort', 'filter']),
      } as ViewDef;
    }
    case 'form': {
      const seen = new Set<string>();
      const layout = (v['layout'] as z.infer<typeof section>[] | undefined)?.map(
        (s, i): FormSection => {
          farRefs(src, [...at, 'layout', i, 'fields'], s.fields, fields, objects, seen);
          const sec: FormSection = {
            kind: s.tab !== undefined ? 'tab' : 'section',
            columns: s.columns ?? 2,
            fields: [...s.fields],
          };
          const l = s.tab ?? s.section;
          if (l !== undefined) sec.label = i18n(l, 'section');
          return sec;
        },
      );
      const rules = v['rules'] as
        Record<string, { show_if?: string; require_if?: string }> | undefined;
      for (const [f, r] of Object.entries(rules ?? {})) {
        fieldRef(src, [...at, 'rules', f], f, fields);
        checkQuery(src, [...at, 'rules', f, 'show_if'], r.show_if, 'rule', fields);
        checkQuery(src, [...at, 'rules', f, 'require_if'], r.require_if, 'rule', fields);
      }
      const rel = v['related'] as z.infer<typeof related>[] | undefined;
      rel?.forEach((r, i) => {
        const p: PathSeg[] = [...at, 'related', i];
        const other = objects.get(r.object);
        if (!other) {
          src.diag('VW001', [...p, 'object'], `unknown object '${r.object}'`, {
            hint: hintFor(r.object, objects.keys(), 'objects'),
          });
          return;
        }
        const link = fieldRef(src, [...p, 'link_field'], r.link_field, other, {
          types: ['link'],
          what: 'related lists need a link field',
        });
        // `match`: records that link to the same record as this one's link field (D-194).
        const same =
          r.match === undefined
            ? undefined
            : fieldRef(src, [...p, 'match'], r.match, fields, {
                types: ['link'],
                what: 'match needs a link field of this object',
              });
        if (link && same && link.to !== same.to)
          src.diag(
            'VW003',
            [...p, 'match'],
            `'${r.match}' links to ${same.to}, but '${r.link_field}' links to ${link.to}`,
          );
        if (link && r.match === undefined && link.to !== object)
          src.diag(
            'VW003',
            [...p, 'link_field'],
            `'${r.link_field}' links to ${link.to}, not ${object}`,
          );
        farRefs(src, [...p, 'columns'], r.columns, other, objects);
        checkQuery(src, [...p, 'sort'], r.sort, 'sort', other);
      });
      const out: ViewDef = { ...base, type: 'form' };
      if (layout) out.layout = layout;
      if (rules) out.rules = rules;
      if (v['code'] !== undefined) out.code = v['code'] as CodeKind;
      if (rel)
        out.related = rel.map((r) => {
          const x: RelatedList = { object: r.object, link_field: r.link_field };
          if (r.match !== undefined) x.match = r.match;
          if (r.columns) x.columns = r.columns;
          if (r.sort !== undefined) x.sort = r.sort;
          return x;
        });
      return out;
    }
    case 'kanban':
      fieldRef(src, [...at, 'group_by'], v['group_by'], fields, {
        types: ['select'],
        what: 'boards group by a select field',
      });
      if (v['color_by'] !== undefined)
        fieldRef(src, [...at, 'color_by'], v['color_by'], fields, {
          types: ['select'],
          what: 'colors come from a select field',
        });
      farRefs(src, [...at, 'card'], v['card'] as string[] | undefined, fields, objects);
      q('filter', 'filter');
      return {
        ...base,
        type: 'kanban',
        ...copy(['group_by', 'color_by', 'card', 'filter', 'limits']),
      } as ViewDef;
    case 'calendar': {
      const dates = {
        types: ['date', 'datetime'],
        what: 'calendars need a date or datetime field',
      };
      fieldRef(src, [...at, 'date_field'], v['date_field'], fields, dates);
      if (v['end_field'] !== undefined)
        fieldRef(src, [...at, 'end_field'], v['end_field'], fields, dates);
      if (v['group_by'] !== undefined)
        fieldRef(src, [...at, 'group_by'], v['group_by'], fields, {
          types: ['select', 'link'],
          what: 'the columns of a day come from a select or link field',
        });
      if (v['color_by'] !== undefined)
        fieldRef(src, [...at, 'color_by'], v['color_by'], fields, {
          types: ['select'],
          what: 'colors come from a select field',
        });
      farRefs(src, [...at, 'show'], v['show'] as string[] | undefined, fields, objects);
      q('filter', 'filter');
      return {
        ...base,
        type: 'calendar',
        ...copy(['date_field', 'end_field', 'group_by', 'color_by', 'show', 'filter']),
      } as ViewDef;
    }
    case 'gantt': {
      const ref = (key: string, types: Parameters<typeof fieldRef>[4]) =>
        v[key] === undefined || fieldRef(src, [...at, key], v[key], fields, types);
      const dates = { types: ['date', 'datetime'], what: 'a bar needs a date or datetime field' };
      ref('start', dates);
      ref('end', dates);
      if (v['start'] === v['end'])
        src.diag('VW003', [...at, 'end'], `'${String(v['end'])}' is the start too`, {
          hint: 'a bar needs two fields; for one date use a calendar',
        });
      ref('group_by', {
        types: ['select', 'link'],
        what: 'groups come from a select or link field',
      });
      ref('color_by', { types: ['select'], what: 'colors come from a select field' });
      q('filter', 'filter');
      return {
        ...base,
        type: 'gantt',
        ...copy(['start', 'end', 'group_by', 'color_by', 'filter']),
      } as ViewDef;
    }
    case 'report':
      return checkReport(src, at, base, v, fields, objects);
    case 'print':
      return checkPrint(src, at, base, v, fields, objects);
  }
}

/** Keys inside the settings of a print view, for the words about an unknown one. */
export const PRINT_PARTS: Record<string, readonly string[]> = {
  draft: ['states', 'where'],
  paper: ['width', 'height'],
  sheet: ['columns', 'rows', 'margin', 'gap'],
  send: ['to', 'subject', 'text'],
};

/** What a label has no room for. */
const NOT_ON_LABELS = ['tables', 'totals', 'footer', 'draft', 'send'] as const;

/** The size of a label (D-319), and what cannot stand on one. */
function checkLabel(src: SourceFile, at: PathSeg[], v: Record<string, unknown>): Partial<ViewDef> {
  const paper = v['paper'] as PaperSize | undefined;
  const raw = v['sheet'] as
    | { columns: number; rows: number; margin?: number | number[]; gap?: number | number[] }
    | undefined;
  if (!paper && !raw) return {};
  if (paper && raw)
    src.diag('VW023', [...at, 'sheet'], 'paper is one label, sheet is many: keep one', {
      key: true,
    });
  for (const k of NOT_ON_LABELS)
    if (v[k] !== undefined)
      src.diag('VW023', [...at, k], `a label has no room for ${k}`, {
        key: true,
        hint: 'use header, sections and code; or a print of its own',
      });
  if (!raw) return { paper: { ...paper! } } as Partial<ViewDef>;
  const two = (x: number | number[] | undefined): [number, number] =>
    Array.isArray(x) ? [x[0]!, x[1]!] : [x ?? 0, x ?? 0];
  const sheet = {
    columns: raw.columns,
    rows: raw.rows,
    margin: two(raw.margin),
    gap: two(raw.gap),
  };
  const [first] = sheetPlaces(sheet, 'A4');
  if (first!.width < LABEL_MM.min || first!.height < LABEL_MM.min)
    src.diag(
      'VW023',
      [...at, 'sheet'],
      `labels of ${Math.floor(first!.width)} x ${Math.floor(first!.height)} mm on A4; at least ${LABEL_MM.min} x ${LABEL_MM.min}`,
      { key: true },
    );
  return { sheet } as Partial<ViewDef>;
}

/** What a list stands in groups by: one field, a date with its unit (faz-29/03c). */
function listGroup(
  src: SourceFile,
  path: PathSeg[],
  text: string,
  fields: Map<string, FieldInfo>,
  objects: ObjectFields,
): void {
  const { field, by } = parseGroupBy(text);
  const info = farRef(src, path, field, fields, objects, {
    types: ['select', 'link', 'bool', 'date', 'datetime', 'text', 'int'],
    what: 'a list stands in groups by a single value',
  });
  if (!info) return;
  const date = info.type === 'date' || info.type === 'datetime';
  if (by !== undefined ? !date || !(DATE_UNITS as readonly string[]).includes(by) : date)
    src.diag('VW003', path, date ? `'${text}' needs a unit` : `'${field}' is no date`, {
      hint: date ? `${field}:month; units: ${DATE_UNITS.join(', ')}` : `group_by: ${field}`,
    });
}

function checkPrint(
  src: SourceFile,
  at: PathSeg[],
  base: { object: string; name: string; label: I18nText },
  v: Record<string, unknown>,
  fields: Map<string, FieldInfo>,
  objects: ObjectFields,
): ViewDef {
  const header = v['header'] as string[] | undefined;
  const totals = v['totals'] as string[] | undefined;
  const raw = v['sections'] as { label?: string; fields: string[] }[] | undefined;
  farRefs(src, [...at, 'header'], header, fields, objects);
  const seen = new Set<string>();
  raw?.forEach((s, i) =>
    farRefs(src, [...at, 'sections', i, 'fields'], s.fields, fields, objects, seen),
  );
  fieldRefs(src, [...at, 'totals'], totals, fields);
  const tables = Object.entries((v['tables'] as Record<string, string[]> | undefined) ?? {});
  for (const [t, cols] of tables) {
    const p: PathSeg[] = [...at, 'tables', t];
    const info = fieldRef(src, p, t, fields, {
      types: ['table'],
      what: 'print tables list the columns of a table field',
    });
    if (!info?.columns) continue;
    cols.forEach((c, i) => {
      if (!info.columns!.includes(c))
        src.diag('VW002', [...p, i], `unknown column '${c}' of ${t}`, {
          hint: hintFor(c, info.columns!, 'columns'),
        });
    });
  }
  const out: ViewDef = {
    ...base,
    type: 'print',
    header: header ? [...header] : [],
    sections: (raw ?? []).map((s) => ({
      fields: [...s.fields],
      ...(s.label !== undefined ? { label: i18n(s.label, 'section') } : {}),
    })),
    tables: tables.map(([field, columns]) => ({ field, columns: [...columns] })),
    totals: totals ? [...totals] : [],
  };
  if (v['title'] !== undefined) out.title = i18n(v['title'] as string, base.object);
  const footer = footerOf(src, at, v);
  if (footer) out.footer = footer;
  if (v['code'] !== undefined) out.code = v['code'] as CodeKind;
  Object.assign(out, checkLabel(src, at, v));
  const said = v['draft'] as string[] | { states?: string[]; where?: string } | undefined;
  const listed = Array.isArray(said);
  const draft = listed ? said : said?.states;
  if (said && !listed) {
    const p = [...at, 'draft'];
    if (!draft && said.where === undefined)
      src.diag('VW022', p, 'draft says neither states nor where', { key: true });
    checkQuery(src, [...p, 'where'], said.where, 'filter', fields);
    // Asked of the record in hand, by the page as by the server (D-336).
    if (filterTerms(said.where ?? '').some((x) => x.key !== undefined && x.op === 'like'))
      src.diag('VW022', [...p, 'where'], 'like does not work here', {
        hint: 'compare whole values: status=open, code[in]=a,b',
      });
    if (said.where !== undefined) out.draft_where = said.where;
  }
  if (draft) {
    out.draft = [...draft];
    const p = [...at, 'draft', ...(listed ? [] : ['states'])];
    const states = [...fields.values()].find((f) => f.states)?.options;
    if (!states) src.diag('VW022', p, `${base.object} has no workflow`, { key: true });
    draft.forEach((s, i) => {
      if (states && !states.includes(s))
        src.diag('VW022', [...p, i], `'${s}' is not a state of ${base.object}`, {
          hint: hintFor(s, states, 'states'),
        });
    });
  }
  const send = v['send'] as { to: string | string[]; subject?: string; text?: string } | undefined;
  if (send) {
    const to = typeof send.to === 'string' ? [send.to] : send.to;
    to.forEach((r, i) => {
      const p = [...at, 'send', 'to', ...(typeof send.to === 'string' ? [] : [i])];
      const info = farRef(src, p, r, fields, objects);
      if (info && info.type !== 'text')
        src.diag('VW003', p, `'${r}' is ${info.type}; an address comes from a text field`, {
          hint: 'use a field of type text, or one of a link: supplier.email',
        });
    });
    out.send = { to: [...to] };
    for (const key of ['subject', 'text'] as const) {
      if (send[key] === undefined) continue;
      const texts = (out.send[key] = i18n(send[key], key));
      for (const text of Object.values(texts))
        for (const [, ref] of text.matchAll(SEND_REF)) {
          const p = [...at, 'send', key];
          if (ref!.startsWith('company.')) companyRef(src, p, ref!.slice(8));
          else farRef(src, p, ref!, fields, objects);
        }
    }
  }
  return out;
}

/** The text below a document, with the details of the organisation in it. */
function footerOf(
  src: SourceFile,
  at: PathSeg[],
  v: Record<string, unknown>,
): I18nText | undefined {
  if (v['footer'] === undefined) return undefined;
  const out = i18n(v['footer'] as string, 'footer');
  for (const text of Object.values(out))
    for (const [, key] of text.matchAll(COMPANY_TEXT)) companyRef(src, [...at, 'footer'], key!);
  return out;
}

function checkReport(
  src: SourceFile,
  at: PathSeg[],
  base: { object: string; name: string; label: I18nText },
  v: Record<string, unknown>,
  parentFields: Map<string, FieldInfo>,
  objects: ObjectFields,
): ViewDef {
  // Child-row reports (D-133): `<table>.<field>` reads the rows of one table field,
  // joined to their parent; plain names stay the parent's fields.
  const fields = new Map(parentFields);
  for (const [t, info] of parentFields)
    for (const [c, sub] of info.sub ?? []) fields.set(`${t}.${c}`, sub);
  const tablesUsed = new Map<string, PathSeg[]>();
  const noteTable = (path: PathSeg[], ref: string | undefined): void => {
    const t = ref?.includes('.') ? ref.split('.')[0]! : undefined;
    if (t === undefined) return;
    if (!parentFields.get(t)?.sub) {
      src.diag('VW009', path, `'${t}' is not a table field`, {
        hint: `child rows: ${
          [...parentFields]
            .filter(([, i]) => i.sub)
            .map(([n]) => `${n}.<field>`)
            .join(', ') || 'this object has no table field'
        }; over links only group_by and filter`,
      });
      return;
    }
    if (!tablesUsed.has(t)) tablesUsed.set(t, path);
    if (tablesUsed.size > 1 && tablesUsed.keys().next().value !== t)
      src.diag('VW009', path, `'${ref}' reads table '${t}'; a report reads one child table`, {
        hint: `use ${tablesUsed.keys().next().value as string}.<field> or a second report`,
      });
  };
  const raw = v['group_by'];
  const list = raw === undefined ? [] : Array.isArray(raw) ? (raw as string[]) : [raw as string];
  const groups: ReportGroup[] = [];
  const path = (i: number): PathSeg[] =>
    Array.isArray(raw) ? [...at, 'group_by', i] : [...at, 'group_by'];
  if (list.length > REPORT_MAX_GROUPS)
    src.diag('VW008', [...at, 'group_by'], `${list.length} group_by fields`, {
      hint: `at most ${REPORT_MAX_GROUPS}; use a filter or a second report`,
    });
  const seen = new Map<string, (string | undefined)[]>();
  let sided = false;
  list.forEach((g, i) => {
    const [field = '', by] = g.split(':');
    // The weekday and the hour of one date are two groups.
    if (seen.get(field)?.some((x) => x === by || !(isDatePart(x) || isDatePart(by))))
      src.diag('VW005', path(i), `'${field}' is listed twice`);
    seen.set(field, [...(seen.get(field) ?? []), by]);
    const sides = parseSides(field);
    if (sides) {
      // `to_warehouse|-from_warehouse` (faz-10/02): one row per side with a value.
      const bad = (what: string, hint: string) => src.diag('VW010', path(i), what, { hint });
      if (sided) bad('a report has one group over several sides', 'keep one a|-b group');
      sided = true;
      if (by !== undefined) bad(`a group over sides takes no ':${by}'`, 'drop the date unit');
      const infos = sides.map((x) => {
        noteTable(path(i), x.field);
        return fieldRef(src, path(i), x.field, fields, {
          types: GROUPABLE,
          what: `reports group by ${GROUPABLE.join('/')} fields`,
        });
      });
      const [a, ...rest] = infos;
      if (a && rest.some((b) => b && (b.type !== a.type || b.to !== a.to)))
        bad(
          `the sides of '${field}' differ in type`,
          'join fields of one type (links to the same object)',
        );
      groups.push({ field });
      return;
    }
    /** `session.course.name` (D-285); a dot after a table names its rows. */
    const first = field.includes('.') ? parentFields.get(field.split('.')[0]!) : undefined;
    const far = first !== undefined && first.type !== 'table';
    if (!far) noteTable(path(i), field);
    if (by !== undefined && !(GROUP_BY as readonly string[]).includes(by)) {
      src.diag('VW004', path(i), `unknown date unit '${by}'`, {
        hint: `units: ${GROUP_BY.join(', ')}`,
      });
      return;
    }
    const allowed = by
      ? {
          types: datesFor(by),
          what: `':${by}' needs a ${by === 'hour' ? 'datetime' : 'date'} field`,
        }
      : { types: GROUPABLE, what: `reports group by ${GROUPABLE.join('/')} fields` };
    const info = far
      ? farRef(src, path(i), field, parentFields, objects, allowed)
      : fieldRef(src, path(i), field, fields, allowed);
    groups.push({
      field,
      ...(by ? { by: by as DateUnit | DatePart } : {}),
      ...(far && info?.options ? { options: info.options } : {}),
    });
  });
  const measures = (
    (v['measures'] as (
      | string
      | (Omit<ReportMeasure, 'label' | 'watch'> & { label?: string; watch?: z.infer<typeof watch> })
    )[]) ?? ['count']
  ).map((m, i): ReportMeasure => {
    const one = typeof m === 'string' ? { measure: m, label: undefined } : m;
    const mp: PathSeg[] =
      typeof m === 'string' ? [...at, 'measures', i] : [...at, 'measures', i, 'measure'];
    const parts = parseMeasure(one.measure);
    for (const ref of [
      parts?.field,
      ...[parts?.where, parts?.of, parts?.minus].flatMap((q) =>
        (q ?? '').split('&').map((x) => /^([a-z0-9_.]+)/.exec(x)?.[1]),
      ),
    ])
      noteTable(mp, ref);
    const ok = checkMeasure(src, mp, one.measure, fields, true);
    if (sided && ok && ok.fn !== 'sum' && ok.fn !== 'count')
      src.diag('VW010', mp, `'${ok.fn}' does not add up over the sides of a group`, {
        hint: 'use sum or count with an a|-b group',
      });
    const { running, before }: Pick<ReportMeasure, 'running' | 'before'> =
      typeof m === 'string' ? {} : m;
    if (running || before) {
      const key = running ? 'running' : 'before';
      const bad = (k: string, what: string, hint: string) =>
        src.diag('VW004', [...at, 'measures', i, k], what, { hint });
      const date = groups[yearGroup(groups)]?.field;
      if (!date)
        bad(
          key,
          `${key} needs a group by month or quarter`,
          'group_by: <a date of the object itself>:month',
        );
      else if (
        [ok?.where, ok?.of, ok?.minus].some((q) =>
          q?.split('&').some((x) => /^[a-z0-9_]+/.exec(x)?.[0] === date),
        )
      )
        bad(
          'measure',
          `a condition of the measure names '${date}', which ${key} chooses itself`,
          'put it in the filter of the report',
        );
      if (running && ok && ok.fn !== 'count' && ok.fn !== 'sum')
        bad('running', `running adds up: '${one.measure}' does not`, 'use count or sum:<field>');
    }
    const own = typeof m === 'string' ? undefined : m.marks;
    const stands = peersKey(own);
    if (running && stands)
      src.diag(
        'VW019',
        [...at, 'measures', i, 'marks', stands],
        'a running total grows by itself: its first and last numbers are no peers',
        { hint: 'compare the measure without running' },
      );
    return {
      measure: one.measure,
      ...(one.label !== undefined ? { label: i18n(one.label, one.measure) } : {}),
      ...(running ? { running } : {}),
      ...(before ? { before } : {}),
      ...marksOf(src, [...at, 'measures', i, 'marks'], typeof m === 'string' ? undefined : m.marks),
      ...(typeof m === 'string' ? {} : watchOf(src, [...at, 'measures', i], m)),
    };
  });
  const filter = v['filter'] as string | undefined;
  for (const part of filter?.split('&') ?? []) {
    const ref = /^([a-z0-9_.]+)/.exec(part)?.[1];
    if (parentFields.get(ref?.split('.')[0] ?? '')?.type !== 'link')
      noteTable([...at, 'filter'], ref);
  }
  checkQuery(src, [...at, 'filter'], filter, 'filter', fields, objects);
  const sort = v['sort'] as string | undefined;
  for (const key of sort?.split(',') ?? []) {
    const k = key.replace(/^-/, '');
    const ok = groups.some((g) => g.field === k) || measures.some((m) => m.measure === k);
    if (!ok)
      src.diag('VW004', [...at, 'sort'], `'${k}' is not a group or measure of the report`, {
        hint: `sort by ${[...groups.map((g) => g.field), ...measures.map((m) => m.measure)].join(', ')}`,
      });
  }
  // `order_date` or, as the group is written, `order_date:month`.
  const across = v['columns'] as string | undefined;
  const chosen = groups.find((g) => across === g.field || across === `${g.field}:${g.by}`);
  // The field is its name, unless another group reads the same date.
  const column =
    chosen && groups.filter((g) => g.field === chosen.field).length > 1
      ? `${chosen.field}:${chosen.by}`
      : chosen?.field;
  if (across !== undefined && column === undefined)
    src.diag('VW004', [...at, 'columns'], `'${across}' is not a group of the report`, {
      hint: groups.length
        ? groups.length < REPORT_MAX_GROUPS &&
          fields.has(across.split(':')[0]!) &&
          !groups.some((g) => g.field === across.split(':')[0])
          ? `add it: group_by: [${[...((v['group_by'] as string[] | undefined) ?? []), across].join(', ')}]`
          : `use one of ${groups.map((g) => g.field).join(', ')}`
        : 'add group_by: [<field for rows>, <field for columns>]',
    });
  else if (across !== undefined && groups.length < 2)
    src.diag('VW004', [...at, 'columns'], 'columns need a second group for the rows', {
      hint: `add a field to group_by beside '${across}'`,
    });
  const own = v['chart'] === 'funnel' || v['chart'] === 'scatter';
  const { chart, steps, x, y } = v;
  /** The chart counts records by itself, beside the groups of the table (D-348). */
  const shape =
    own || [steps, x, y].some((k) => k !== undefined)
      ? checkOwnShape(
          src,
          at,
          // Another chart has its groups; only what is not its own is said here.
          { chart, steps, x, y, object: base.object, ...(own ? {} : { group: '' }) },
          parentFields,
        )
      : undefined;
  if (
    own &&
    [...filterTerms((v['filter'] as string | undefined) ?? '')].some((f) => f.key?.includes('.'))
  )
    src.diag(
      'VW004',
      [...at, 'chart'],
      `chart: ${String(chart)} is of records, not of child rows`,
      {
        hint: 'filter by fields of the record, or draw another chart',
      },
    );
  if (v['chart'] !== undefined && !own && !groups.length)
    src.diag('VW004', [...at, 'chart'], 'a chart needs group_by', {
      hint: 'add group_by: [<field>] or drop chart',
    });
  else if (v['chart'] === 'heat' && groups.length !== 2)
    src.diag('VW004', [...at, 'chart'], 'a heat map goes by two groups', {
      hint: 'e.g. group_by: [created_at:weekday, created_at:hour]',
    });
  const out: ViewDef = {
    ...base,
    type: 'report',
    group_by: groups,
    measures,
    totals: !!v['totals'],
  };
  if (v['filter'] !== undefined) out.filter = v['filter'] as string;
  if (sort !== undefined) out.sort = sort;
  if (column !== undefined) out.columns = column;
  if (v['chart'] !== undefined) out.chart = v['chart'] as 'bar';
  if (shape?.steps) out.steps = shape.steps;
  if (shape?.x) Object.assign(out, { x: shape.x, y: shape.y });
  const footer = footerOf(src, at, v);
  if (footer) out.footer = footer;
  const sign = v['sign'] as string[] | undefined;
  if (sign) out.sign = sign.map((s) => i18n(s, 'sign'));
  return out;
}

/** Marks of a list stand on columns that are numbers (D-299). */
function listMarks(
  src: SourceFile,
  at: PathSeg[],
  v: Record<string, unknown>,
  fields: Map<string, FieldInfo>,
  objects: ObjectFields,
): { marks?: Record<string, Marks> } {
  const raw = Object.entries((v['marks'] as Record<string, Marks> | undefined) ?? {});
  const columns = v['columns'] as string[] | undefined;
  const out: Record<string, Marks> = {};
  for (const [field, m] of raw) {
    const p = [...at, 'marks', field];
    const info = farRef(src, p, field, fields, objects, {
      types: [...NUMERIC],
      what: 'marks need a number column',
    });
    if (info && columns && !columns.includes(field))
      src.diag('VW004', p, `'${field}' is not a column of the list`, {
        hint: `add ${field} to columns`,
      });
    const { marks } = marksOf(src, p, m);
    if (marks) out[field] = marks;
  }
  return raw.length ? { marks: out } : {};
}

/** `totals` of a list: number fields of the object itself that stand in its columns. */
function listTotals(
  src: SourceFile,
  at: PathSeg[],
  v: Record<string, unknown>,
  fields: Map<string, FieldInfo>,
): { totals?: string[] } {
  const totals = v['totals'] as string[] | undefined;
  if (!totals) return {};
  const columns = v['columns'] as string[] | undefined;
  totals.forEach((name, i) => {
    const p = [...at, 'totals', i];
    if (totals.indexOf(name) < i) src.diag('VW005', p, `'${name}' is listed twice`);
    const info = fieldRef(src, p, name, fields, {
      types: [...NUMERIC],
      what: 'a total needs a number field of the object',
    });
    if (info && columns && !columns.includes(name))
      src.diag('VW004', p, `'${name}' is not a column of the list`, {
        hint: `add ${name} to columns`,
      });
  });
  return { totals };
}

function listStrip(
  src: SourceFile,
  at: PathSeg[],
  v: Record<string, unknown>,
  fields: Map<string, FieldInfo>,
): { strip?: string } {
  if (v['type'] !== 'list' || v['strip'] === undefined) return {};
  const strip = v['strip'] as string;
  return fieldRef(src, [...at, 'strip'], strip, fields, STRIP) ? { strip } : {};
}

/** `cards` of a list (D-316): fields of the record or over links, each once. */
function listCards(
  src: SourceFile,
  at: PathSeg[],
  v: Record<string, unknown>,
  fields: Map<string, FieldInfo>,
  objects: ObjectFields,
): { cards?: CardsDef } {
  const c = v['cards'] as z.infer<typeof cards> | undefined;
  if (v['type'] !== 'list' || !c) return {};
  const ref = (
    key: PathSeg[],
    name: string | undefined,
    allowed?: { types: readonly string[]; what: string },
  ) => {
    if (name !== undefined) farRef(src, [...at, 'cards', ...key], name, fields, objects, allowed);
  };
  const number = { types: [...NUMERIC], what: 'it needs a number field' };
  ref(['title'], c.title, {
    types: ['text', 'select', 'link', 'date', 'datetime', 'int'],
    what: 'a card is headed by a short text',
  });
  ref(['status'], c.status, {
    types: ['select'],
    what: 'the badge is an option of a select field',
  });
  ref(['number'], c.number, number);
  ref(['fill', 'value'], c.fill?.value, number);
  if (typeof c.fill?.of === 'string') ref(['fill', 'of'], c.fill.of, number);
  if (c.picture !== undefined && c.picture.split('.').length > 2)
    src.diag('VW003', [...at, 'cards', 'picture'], `'${c.picture}' goes over more than one link`, {
      hint: 'a picture comes from the record or over one link: machine.photo',
    });
  else
    ref(['picture'], c.picture, {
      types: ['attachment'],
      what: 'a picture is in an attachment field',
    });
  const seen = new Set<string>();
  c.show?.forEach((name, i) => {
    if (seen.has(name)) src.diag('VW005', [...at, 'cards', 'show', i], `'${name}' is listed twice`);
    seen.add(name);
    const info = farRef(src, [...at, 'cards', 'show', i], name, fields, objects);
    if (info && (info.type === 'table' || info.type === 'attachment'))
      src.diag('VW003', [...at, 'cards', 'show', i], `'${name}' is ${info.type}`, {
        hint:
          info.type === 'table'
            ? 'a card shows single values'
            : `the first picture of a record is on its card by itself; another: picture: ${name}`,
      });
  });
  const status = c.status ?? [...fields].find(([, f]) => f.states)?.[0];
  return {
    cards: {
      ...(c.title ? { title: c.title } : {}),
      ...(status ? { status } : {}),
      ...(c.number ? { number: c.number } : {}),
      ...(c.fill ? { fill: { value: c.fill.value, of: c.fill.of } } : {}),
      ...(c.picture ? { picture: c.picture } : {}),
      show: [...(c.show ?? [])],
    },
  };
}
