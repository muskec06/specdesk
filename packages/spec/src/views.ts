// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * View files (D-052): `views/<object>.yaml` (`object:` + named `views:`) and `views/_app.yaml`
 * (`menu:`, `pages:`). Parsed with positions, checked against the objects, made canonical.
 */
import { parseGroupBy } from './far.js';
import { isDatePart } from './over-time.js';
import { yearGroup } from './over-time.js';
import { COMPANY_KEYS, COMPANY_TEXT, SEND_REF, SEND_TO_MAX } from './company-text.js';
import {
  FILTER_OPS,
  filterProblem,
  filterRef,
  filterTerms,
  AMEND_FIELDS,
  SYSTEM_FILTER_FIELDS,
  type FilterOp,
} from './filter.js';
import { z } from 'zod';
import { checkProps, type ComponentInfo } from './components.js';
import { ICON_NAMES } from './icons.js';
import type { Diagnostic } from './diagnostics.js';
import {
  PAGE_FILTER_KINDS,
  unlikeFilter,
  PAGE_PERIODS,
  allBlocks,
  filteredObject,
  parsePagePeriod,
} from './page-filter.js';
import { parseWith } from './issues.js';
import {
  FIELD_LIMIT,
  LIMIT,
  limitClash,
  limitField,
  MARK_TONES,
  PEERS,
  type Marks,
} from './marks.js';
import { WATCH_FOR, watchMinutes, type Watch } from './watch.js';
import { parseMeasure, parseSides, type MeasureParts } from './measure.js';
import type {
  AttentionSource,
  CardsDef,
  Block,
  FormSection,
  I18nText,
  MenuGroup,
  PageDef,
  PageFilter,
  RelatedList,
  DatePart,
  DateUnit,
  ReportGroup,
  ReportMeasure,
  ViewDef,
  ViewType,
} from './model.js';
import { LABEL_MM, sheetPlaces, type PaperSize } from './labels.js';
import { CODES_DRAWN, type CodeKind, type FieldType } from './schema.js';
import type { SourceFile, PathSeg } from './source.js';
import { didYouMean, humanize, isName, isPlainObject } from './util.js';

const name = z
  .string()
  .regex(/^[a-z][a-z0-9_]*$/)
  .max(63);
const label = z.union([
  z.string().min(1),
  z.record(z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/), z.string().min(1)),
]);
const fieldList = z.array(z.string()).min(1);
const query = z.string();

export const VIEW_TYPES = [
  'list',
  'form',
  'kanban',
  'calendar',
  'master_detail',
  'tree',
  'gantt',
  'report',
  'print',
] as const;
export const PAGE_TYPES = ['dashboard', 'page'] as const;
export const BLOCK_KINDS = [
  'text',
  'kpi',
  'chart',
  'list',
  'links',
  'timeline',
  'activity',
  'progress',
  'compare',
  'status',
  'attention',
  'image',
  'gallery',
  'record',
  'component',
  'section',
  'tabs',
] as const;
/** How a picture fills its box, and the box height (faz-12/03b). */
export const IMAGE_FITS = ['cover', 'contain'] as const;
export const IMAGE_HEIGHTS = ['small', 'medium', 'large'] as const;
export const CHARTS = ['bar', 'line', 'donut', 'heat', 'funnel', 'scatter'] as const;
/** Of pages; `hbar` are lying bars, for names. */
export const PAGE_CHARTS = ['bar', 'hbar', 'line', 'donut', 'heat', 'funnel', 'scatter'] as const;
/** What a chart can stack by: values that name a part. */
const STACKABLE = ['text', 'select', 'bool', 'link'];

/** Date grouping of charts and KPI periods. */
export const DATE_UNITS = ['day', 'week', 'month', 'quarter', 'year'] as const;
/** Parts of a date that come again, for the groups of charts and reports (D-320). */
export const DATE_PARTS = ['weekday', 'hour'] as const;
const GROUP_BY = [...DATE_UNITS, ...DATE_PARTS] as const;
/** The type of the date a unit is read from; only a time has an hour. */
const datesFor = (by: string) => (by === 'hour' ? ['datetime'] : ['date', 'datetime']);

const section = z.strictObject({
  section: label.optional(),
  tab: label.optional(),
  columns: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  fields: fieldList,
});
const related = z.strictObject({
  object: name,
  link_field: name,
  match: name.optional(),
  columns: fieldList.optional(),
  sort: query.optional(),
});
const roleList = z.array(name).min(1);
/** `roles`: who gets to see the view; without them everyone who may read the object (D-350). */
const common = { type: z.enum(VIEW_TYPES), label: label.optional(), roles: roleList.optional() };

const limit = z.string().regex(LIMIT);
/** What a number means by its limits, and a bar (D-298). */
const marks = z.strictObject({
  danger: limit.optional(),
  warning: limit.optional(),
  success: limit.optional(),
  bar: z.boolean().optional(),
});
/** In a report a number has others beside it to be compared with (D-338). */
const peers = z.string().regex(PEERS).optional();
const reportMarks = marks.extend({ below_peers: peers, above_peers: peers });
/** Of the bars of a page: how long a bar is says the rest. */
const chartMarks = reportMarks.omit({ bar: true });
/** Who is told when a number passes its limit (D-310). */
const watch = z.strictObject({
  to: z.union([z.string(), z.array(z.string()).min(1)]),
  for: z.string().regex(WATCH_FOR).optional(),
  back: z.number().positive().optional(),
});
/** For a tile, a line by month or quarter and a measure of a report (D-296). */
const overTime = {
  /** Adds up from the start of the year. */
  running: z.boolean().optional(),
  /** Beside it the same days a year before. */
  before: z.enum(['year']).optional(),
};
/** The most important of each record at a glance (D-316). */
const CARD_VALUES = 6;
/** Millimetres (D-319). */
const side = z.number().min(LABEL_MM.min).max(LABEL_MM.max);
const gap = z.number().min(0).max(100);
/** Both ways, or [top and bottom, left and right]. */
const room = z.union([gap, z.array(gap).length(2)]);

const cards = z.strictObject({
  title: z.string().optional(),
  status: z.string().optional(),
  number: z.string().optional(),
  fill: z
    .strictObject({ value: z.string(), of: z.union([z.number().min(1), z.string()]) })
    .optional(),
  picture: z.string().optional(),
  show: z.array(z.string()).max(CARD_VALUES).optional(),
});
export const VIEW_SCHEMAS = {
  list: z.strictObject({
    ...common,
    columns: fieldList.optional(),
    sort: query.optional(),
    filter: query.optional(),
    page_size: z.number().int().min(1).max(500).optional(),
    group_by: z.string().optional(),
    marks: z.record(z.string(), marks).optional(),
    edit: z.boolean().optional(),
    totals: fieldList.optional(),
    strip: name.optional(),
    cards: cards.optional(),
  }),
  form: z.strictObject({
    ...common,
    layout: z.array(section).min(1).optional(),
    rules: z
      .record(
        z.string(),
        z.strictObject({ show_if: query.optional(), require_if: query.optional() }),
      )
      .optional(),
    related: z.array(related).optional(),
    /** Of the record (D-312): `qr` is its address, `code128` its number. */
    code: z.enum(CODES_DRAWN).optional(),
  }),
  kanban: z.strictObject({
    ...common,
    group_by: z.string(),
    color_by: z.string().optional(),
    card: fieldList.optional(),
    filter: query.optional(),
    limits: z.record(z.string(), z.number().int().min(1)).optional(),
  }),
  calendar: z.strictObject({
    ...common,
    date_field: z.string(),
    end_field: z.string().optional(),
    color_by: z.string().optional(),
    show: fieldList.optional(),
    filter: query.optional(),
  }),
  gantt: z.strictObject({
    ...common,
    start: z.string(),
    end: z.string(),
    group_by: z.string().optional(),
    color_by: z.string().optional(),
    filter: query.optional(),
  }),
  master_detail: z.strictObject({
    ...common,
    columns: fieldList.optional(),
    sort: query.optional(),
    filter: query.optional(),
  }),
  tree: z.strictObject({
    ...common,
    parent: z.string(),
    columns: fieldList.optional(),
    sort: query.optional(),
    filter: query.optional(),
  }),
  report: z.strictObject({
    ...common,
    filter: query.optional(),
    group_by: z.union([z.string(), fieldList]).optional(),
    /** One of the groups goes across (a cross table, D-295). */
    columns: z.string().optional(),
    measures: z
      .array(
        z.union([
          z.string(),
          z.strictObject({
            measure: z.string(),
            label: label.optional(),
            ...overTime,
            marks: reportMarks.optional(),
            watch: watch.optional(),
          }),
        ]),
      )
      .min(1)
      .optional(),
    sort: query.optional(),
    totals: z.boolean().optional(),
    /** On paper, below the table; `sign`: who signs it, a line for each (D-360). */
    footer: label.optional(),
    sign: z.array(label).min(1).max(4).optional(),
    chart: z.enum(CHARTS).optional(),
    /** Of a funnel, and of a scatter chart. */
    steps: fieldList.optional(),
    x: z.string().optional(),
    y: z.string().optional(),
  }),
  print: z.strictObject({
    ...common,
    title: label.optional(),
    header: fieldList.optional(),
    sections: z
      .array(z.strictObject({ label: label.optional(), fields: fieldList }))
      .min(1)
      .optional(),
    tables: z.record(z.string(), fieldList).optional(),
    totals: fieldList.optional(),
    footer: label.optional(),
    code: z.enum(CODES_DRAWN).optional(),
    draft: z
      .union([
        z.array(z.string()).min(1),
        z.strictObject({ states: z.array(z.string()).min(1).optional(), where: query.optional() }),
      ])
      .optional(),
    paper: z.strictObject({ width: side, height: side }).optional(),
    sheet: z
      .strictObject({
        columns: z.number().int().min(1).max(10),
        rows: z.number().int().min(1).max(40),
        margin: room.optional(),
        gap: room.optional(),
      })
      .optional(),
    send: z
      .strictObject({
        to: z.union([z.string(), z.array(z.string()).min(1).max(SEND_TO_MAX)]),
        subject: label.optional(),
        text: label.optional(),
      })
      .optional(),
  }),
} as const;

/** Grid cells (faz-12/02): `span` out of the page columns, `span_md` out of 2 on tablets. */
const blockCommon = {
  span: z.number().int().min(1).max(4).optional(),
  span_md: z.number().int().min(1).max(2).optional(),
  card: z.boolean().optional(),
  label: label.optional(),
};
/** An image under the app's assets/ folder (served at /_app-assets/). */
const assetPath = z.string().regex(/^assets\/(?!.*\.\.)[A-Za-z0-9_./-]+\.(png|jpe?g|svg|webp)$/, {
  message: 'an image under assets/: png, jpg, svg or webp',
});
const picture = {
  fit: z.enum(IMAGE_FITS).optional(),
  height: z.enum(IMAGE_HEIGHTS).optional(),
};
const linkList = z.array(z.strictObject({ label, to: z.string().min(1) })).min(1);
/** Whether more or less of a number is good news: colors its change (D-226). */
export const BETTER = ['up', 'down'] as const;
export const BLOCK_SCHEMAS = {
  text: label,
  kpi: z.strictObject({
    ...blockCommon,
    object: name,
    measure: z.string(),
    filter: query.optional(),
    date: name.optional(),
    period: z.enum(DATE_UNITS).optional(),
    ...overTime,
    better: z.enum(BETTER).optional(),
  }),
  chart: z.strictObject({
    ...blockCommon,
    object: name,
    chart: z.enum(PAGE_CHARTS),
    /** All but `funnel` (the workflow's own field) and `scatter` need it. */
    group: z.string().optional(),
    by: z.enum(GROUP_BY).optional(),
    stack: z.string().optional(),
    steps: z.array(name).optional(),
    x: name.optional(),
    y: name.optional(),
    beside: z.string().optional(),
    limit: z.number().int().min(1).max(50).optional(),
    measure: z.string().optional(),
    filter: query.optional(),
    ...overTime,
    marks: chartMarks.optional(),
  }),
  list: z.strictObject({
    ...blockCommon,
    object: name,
    view: name.optional(),
    filter: query.optional(),
    /** Instead of the view's own (faz-20/01). */
    sort: query.optional(),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  links: linkList,
  /** Records by a date field, newest first, grouped by day (faz-12/03a). */
  timeline: z.strictObject({
    ...blockCommon,
    object: name,
    date: name,
    /** Up to 3 fields shown after the record's title. */
    fields: z.array(name).max(3).optional(),
    filter: query.optional(),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  /** Recent activity of the object's records: changes, comments, assignments (faz-15/03b). */
  activity: z.strictObject({
    ...blockCommon,
    object: name,
    limit: z.number().int().min(1).max(50).optional(),
  }),
  /** A measure against a goal: a number or another measure of the object. */
  progress: z.strictObject({
    ...blockCommon,
    object: name,
    measure: z.string(),
    filter: query.optional(),
    goal: z.union([z.number().positive(), z.string().min(1)]),
    goal_filter: query.optional(),
  }),
  /** This period against the previous one, optionally per group. */
  compare: z.strictObject({
    ...blockCommon,
    object: name,
    measure: z.string().optional(),
    filter: query.optional(),
    date: name,
    period: z.enum(DATE_UNITS).optional(),
    group: name.optional(),
    better: z.enum(BETTER).optional(),
  }),
  /** How many records are in each status, on one line (faz-32/01); the field of the workflow. */
  status: z.strictObject({
    ...blockCommon,
    object: name,
    field: name.optional(),
    filter: query.optional(),
  }),
  /** Which records need somebody, and why (faz-32/03, D-317). */
  attention: z.strictObject({
    ...blockCommon,
    from: z
      .array(
        z.strictObject({
          object: name,
          where: query.optional(),
          report: name.optional(),
          approvals: z.literal(true).optional(),
          why: label.optional(),
          tone: z.enum(['warning', 'danger']).optional(),
          sort: query.optional(),
          show: z.array(z.string()).max(3).optional(),
        }),
      )
      .min(1)
      .max(8),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  /** One picture: an asset (`src`) or a record's attachment field (faz-12/03b). */
  image: z.strictObject({
    ...blockCommon,
    ...picture,
    src: assetPath.optional(),
    object: name.optional(),
    field: name.optional(),
    filter: query.optional(),
    alt: label.optional(),
    to: z.string().min(1).optional(),
  }),
  /** Several pictures: assets (`images`) or the attachment field of up to `limit` records. */
  gallery: z.strictObject({
    ...blockCommon,
    ...picture,
    images: z
      .array(
        z.strictObject({ src: assetPath, alt: label.optional(), to: z.string().min(1).optional() }),
      )
      .min(1)
      .max(24)
      .optional(),
    object: name.optional(),
    field: name.optional(),
    filter: query.optional(),
    limit: z.number().int().min(1).max(24).optional(),
  }),
  /** One record (faz-12/03c): picked by id, filter or the signed-in user, or a quick-entry form. */
  record: z.strictObject({
    ...blockCommon,
    object: name,
    id: z.string().min(1).optional(),
    filter: query.optional(),
    /** Which matching record: the first by this sort (default -updated_at). */
    sort: z.string().min(1).optional(),
    /** The newest record the signed-in user created. */
    mine: z.boolean().optional(),
    fields: z.array(name).max(12).optional(),
    /** A small create form of `fields` instead of a record. */
    form: z.boolean().optional(),
    /** The record's last N changes. */
    history: z.number().int().min(1).max(20).optional(),
  }),
  /** An app component (faz-12/04a): components/<name>.ts and .tsx. */
  component: z.strictObject({
    ...blockCommon,
    name,
    props: z.record(z.string(), z.unknown()).optional(),
  }),
  section: z.strictObject({
    label: label.optional(),
    description: label.optional(),
    /** Columns inside the section; default: the page's. */
    columns: z.number().int().min(1).max(4).optional(),
    collapsible: z.boolean().optional(),
    collapsed: z.boolean().optional(),
    card: z.boolean().optional(),
    blocks: z.array(z.unknown()),
  }),
  tabs: z.array(z.strictObject({ label, blocks: z.array(z.unknown()) })),
} as const;

const objectViewsSchema = z.strictObject({
  object: name,
  views: z.record(z.string(), z.unknown()),
});
export const appViewsSchema = z.strictObject({
  /** `roles` of a group or page: who gets to see it; without them everyone (faz-20/03). */
  menu: z
    .array(
      z.strictObject({ group: label.optional(), items: fieldList, roles: roleList.optional() }),
    )
    .optional(),
  /** Objects without a menu entry: the menu lists every other object it does not name. */
  hidden: z.array(name).optional(),
  pages: z.record(z.string(), z.unknown()).optional(),
});
export const pageSchema = z.strictObject({
  type: z.enum(PAGE_TYPES),
  label: label.optional(),
  icon: z.enum(ICON_NAMES).optional(),
  roles: roleList.optional(),
  /** Grid columns on wide screens (faz-12/02); 2 on tablets, 1 on phones. */
  columns: z.number().int().min(1).max(4).optional(),
  header: z
    .strictObject({
      subtitle: label.optional(),
      /** Image under the app's assets/ across the top of the page. */
      cover: z
        .string()
        .regex(/^assets\/(?!.*\.\.)[A-Za-z0-9_./-]+\.(png|jpe?g|svg|webp)$/)
        .optional(),
      /** An accent-colored band behind the title. */
      band: z.boolean().optional(),
      /** Buttons in the header: /<object>/new is a primary button. */
      actions: linkList.optional(),
    })
    .optional(),
  /** One choice for all blocks, kept in the address (faz-30/02a). */
  filters: z
    .record(
      z.string(),
      z.strictObject({
        label: label.optional(),
        on: z.record(z.string(), z.string()),
        default: z.union([z.string(), z.boolean()]).optional(),
      }),
    )
    .optional(),
  blocks: z.array(z.unknown()).min(1),
});

/** What view checks need to know about an object's fields. */
export interface FieldInfo {
  type: FieldType | 'system';
  /** The field of the object's workflow. */
  states?: true;
  options?: string[];
  to?: string;
  /** Table fields: the child field names. */
  columns?: string[];
  /** Table fields: the child fields, for reports over child rows (`lines.item`). */
  sub?: Map<string, FieldInfo>;
}
export type ObjectFields = Map<string, Map<string, FieldInfo>>;

const SYSTEM = [
  'id',
  'record_name',
  'version',
  'created_at',
  'created_by',
  'updated_at',
  'updated_by',
];
const SYSTEM_TYPES: Record<string, FieldType | 'system'> = {
  created_at: 'datetime',
  updated_at: 'datetime',
  created_by: 'link',
  updated_by: 'link',
};
const NUMERIC = new Set<string>(['int', 'decimal', 'money']);
/** Field types a report (and the aggregate API) can group by. */
const GROUPABLE = ['text', 'select', 'bool', 'link', 'int', 'date', 'datetime'];
/** At most this many group_by fields in a report. */
export const REPORT_MAX_GROUPS = 3;

export interface ParsedViews {
  views: ViewDef[];
  menu?: MenuGroup[];
  hidden?: string[];
  pages?: PageDef[];
  /** Warnings: pages nobody finds (VW017). */
  unseen: Diagnostic[];
}

function i18n(text: string | Record<string, string> | undefined, fallback: string): I18nText {
  if (text === undefined) return { en: humanize(fallback) };
  return typeof text === 'string' ? { en: text } : { ...text };
}

/** Parses and checks all view files; diagnostics go to each file. */
export function parseViews(
  objectFiles: { src: SourceFile; data: Record<string, unknown>; pkg?: string }[],
  appFiles: { src: SourceFile; data: Record<string, unknown> }[],
  objects: ObjectFields,
  components: Map<string, ComponentInfo> = new Map(),
  /** Roles of app.yaml; undefined when it names none. */
  roles?: readonly string[],
  /** Signals of app.yaml, as given. */
  signals: Record<string, { type: string; of?: string | undefined }> = {},
): ParsedViews {
  const views: ViewDef[] = [];
  const seen = new Map<string, { path: string; pkg: string | undefined }>();
  const viewNames = new Map<string, Set<string>>();
  const viewTypes = new Map<string, string>();
  /** Where each view name of an object is defined, for clashes across files (D-125). */
  const viewAt = new Map<string, string>();

  for (const { src, data, pkg } of objectFiles) {
    const def = parseWith(src, objectViewsSchema, data, [], () => ['object', 'views']);
    if (!def) continue;
    const fields = objects.get(def.object);
    if (!fields) {
      src.diag('VW001', ['object'], `unknown object '${def.object}'`, {
        hint: hintFor(def.object, objects.keys(), 'objects'),
      });
      continue;
    }
    // One views file per object, plus one in the app for a package's object (D-125).
    const first = seen.get(def.object);
    if (first && first.pkg === pkg) {
      src.diag('VW005', ['object'], `second views file for '${def.object}'`, {
        hint: `already in ${first.path}`,
      });
      continue;
    }
    if (!first) seen.set(def.object, { path: src.path, pkg });
    const names = viewNames.get(def.object) ?? new Set<string>();
    viewNames.set(def.object, names);
    for (const [vname, raw] of Object.entries(def.views)) {
      const at: PathSeg[] = ['views', vname];
      if (!isName(vname)) {
        src.diag('SD014', at, `invalid view name '${vname}'`, { key: true });
        continue;
      }
      const where = viewAt.get(`${def.object}.${vname}`);
      if (where !== undefined) {
        src.diag('VW005', at, `view '${vname}' of '${def.object}' is already defined`, {
          key: true,
          hint: `in ${where}; give this view another name`,
        });
        continue;
      }
      viewAt.set(`${def.object}.${vname}`, src.path);
      const type = isPlainObject(raw) ? raw['type'] : undefined;
      viewTypes.set(`${def.object}.${vname}`, String(type));
      if (typeof type !== 'string' || !(VIEW_TYPES as readonly string[]).includes(type)) {
        src.diag(
          'VW007',
          type === undefined ? at : [...at, 'type'],
          `unknown view type '${String(type ?? '')}'`,
          {
            key: type === undefined,
            hint: `types: ${VIEW_TYPES.join(', ')}`,
          },
        );
        continue;
      }
      const schema = VIEW_SCHEMAS[type as ViewType];
      const v = parseWith(
        src,
        schema,
        raw,
        at,
        (rel) => (type === 'print' && PRINT_PARTS[rel.join('.')]) || Object.keys(schema.shape),
      );
      if (!v) continue;
      names.add(vname);
      const view = checkView(
        src,
        at,
        def.object,
        vname,
        v as Record<string, unknown>,
        fields,
        objects,
      );
      const shownTo = (v as { roles?: string[] }).roles;
      if (shownTo) {
        checkRoles(src, at, shownTo, roles);
        // Without them the app shows ones it makes itself, with all fields.
        if (type === 'form' || vname === 'list')
          src.diag('VW004', [...at, 'roles'], `everybody needs the ${type} '${vname}'`, {
            hint: 'name a second view for some; read: [<role>] on a field hides the field',
          });
        if (view) view.roles = [...shownTo];
      }
      if (view) views.push(view);
    }
  }

  const out: ParsedViews = {
    views: views.sort((a, b) => a.object.localeCompare(b.object) || a.name.localeCompare(b.name)),
    unseen: [],
  };
  const app = appFiles[0];
  for (const extra of appFiles.slice(1)) {
    extra.src.diag('VW005', [], 'second app views file', { hint: `already in ${app!.src.path}` });
  }
  if (!app) return out;
  const def = parseWith(app.src, appViewsSchema, app.data, [], () => ['menu', 'hidden', 'pages']);
  if (!def) return out;
  const linked = new Set<string>();
  const keys = namedKeys(def.pages);
  const pages: PageDef[] = [];
  const pageNames = new Set(Object.keys(def.pages ?? {}));
  for (const [pname, raw] of Object.entries(def.pages ?? {})) {
    const at: PathSeg[] = ['pages', pname];
    if (!isName(pname)) {
      app.src.diag('SD014', at, `invalid page name '${pname}'`, { key: true });
      continue;
    }
    const p = parseWith(app.src, pageSchema, raw, at, () => Object.keys(pageSchema.shape));
    if (!p) continue;
    const columns = p.columns ?? 4;
    const ctx: BlockCtx = {
      src: app.src,
      objects,
      viewNames,
      viewTypes,
      pages: pageNames,
      components,
      linked,
      signals,
      keys,
    };
    checkRoles(app.src, at, p.roles, roles);
    const blocks = checkBlocks(ctx, [...at, 'blocks'], p.blocks, columns, 0);
    const page: PageDef = {
      name: pname,
      type: p.type,
      label: i18n(p.label, pname),
      ...(p.icon ? { icon: p.icon } : {}),
      ...(p.roles ? { roles: [...p.roles] } : {}),
      columns,
      blocks,
    };
    if (p.header) {
      const h: NonNullable<PageDef['header']> = {};
      if (p.header.subtitle !== undefined) h.subtitle = i18n(p.header.subtitle, 'subtitle');
      if (p.header.cover !== undefined) h.cover = p.header.cover;
      if (p.header.band) h.band = true;
      if (p.header.actions)
        h.actions = checkLinks(ctx, [...at, 'header', 'actions'], p.header.actions);
      page.header = h;
    }
    if (p.filters) {
      const filters = Object.entries(p.filters).flatMap(
        ([n, f]) => pageFilter(ctx, [...at, 'filters', n], n, f, blocks) ?? [],
      );
      if (filters.length) page.filters = filters;
    }
    pages.push(page);
  }
  if (def.menu) {
    const seen = new Set<string>();
    out.menu = def.menu.map((g, gi) => {
      checkRoles(app.src, ['menu', gi], g.roles, roles);
      g.items.forEach((item, ii) => {
        if (seen.has(item))
          app.src.diag('VW011', ['menu', gi, 'items', ii], `menu item '${item}' is listed twice`);
        seen.add(item);
        // `<object>/<view>` opens a named view, e.g. a report (faz-10/04).
        const [obj = '', view] = item.split('/');
        const ok = item.startsWith('page:')
          ? pageNames.has(item.slice(5))
          : objects.has(obj) && (view === undefined || !!viewNames.get(obj)?.has(view));
        if (!ok) {
          const views = objects.has(obj) ? [...(viewNames.get(obj) ?? [])] : [];
          app.src.diag('VW006', ['menu', gi, 'items', ii], `unknown menu item '${item}'`, {
            hint:
              view !== undefined && objects.has(obj)
                ? `views of ${obj}: ${views.join(', ') || 'none'}`
                : `use <object>, <object>/<view> or page:<name>; pages: ${[...pageNames].join(', ') || 'none'}`,
          });
        }
      });
      const group: MenuGroup = { items: [...g.items] };
      if (g.group !== undefined) group.label = i18n(g.group, 'group');
      if (g.roles) group.roles = [...g.roles];
      return group;
    });
  }
  def.hidden?.forEach((o, i) => {
    const at: PathSeg[] = ['hidden', i];
    if (!objects.has(o))
      app.src.diag('VW006', at, `unknown object '${o}'`, {
        hint: hintFor(o, objects.keys(), 'objects'),
      });
    else if (def.menu?.some((g) => g.items.includes(o)))
      app.src.diag('VW011', at, `'${o}' is hidden and in the menu`, { hint: 'keep one of them' });
  });
  if (def.hidden?.length) out.hidden = def.hidden;
  for (const p of pages) {
    if (p.name === 'home' || linked.has(p.name)) continue;
    const groups = out.menu?.filter((g) => g.items.includes(`page:${p.name}`)) ?? [];
    if (groups.some((g) => !g.roles || !p.roles || g.roles.some((r) => p.roles!.includes(r))))
      continue;
    out.unseen.push({
      file: app.src.path,
      ...app.src.at(['pages', p.name], { key: true }),
      code: 'VW017',
      message: groups.length
        ? `nobody sees page '${p.name}': it is for ${p.roles!.join(', ')}, its menu group for ${groups[0]!.roles!.join(', ')}`
        : `page '${p.name}' is in no menu group and no page links to it`,
    });
  }
  if (def.pages) out.pages = pages.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

/** Of a view, a page or a menu group. */
function checkRoles(
  src: SourceFile,
  at: PathSeg[],
  list: readonly string[] | undefined,
  roles: readonly string[] | undefined,
): void {
  list?.forEach((r, i) => {
    if (roles && !roles.includes(r))
      src.diag('SD036', [...at, 'roles', i], `role '${r}' is not declared in app.yaml`, {
        hint: hintFor(r, roles, 'roles'),
      });
  });
}

function hintFor(input: string, candidates: Iterable<string>, what: string): string {
  const list = [...candidates];
  const near = didYouMean(input, list);
  return near ?? `${what}: ${list.join(', ') || 'none'}`;
}

/** Checks a field reference; returns its info when it exists and has an allowed type. */
function fieldRef(
  src: SourceFile,
  path: readonly PathSeg[],
  ref: unknown,
  fields: Map<string, FieldInfo>,
  allowed?: { types: readonly string[]; what: string },
): FieldInfo | undefined {
  if (typeof ref !== 'string') return undefined;
  const info = fields.get(ref);
  if (!info) {
    src.diag('VW002', path, `unknown field '${ref}'`, {
      hint: hintFor(ref, fields.keys(), 'fields'),
    });
    return undefined;
  }
  if (allowed && !allowed.types.includes(info.type)) {
    src.diag('VW003', path, `'${ref}' is ${info.type}; ${allowed.what}`, {
      hint: `use a field of type ${allowed.types.join('/')}`,
    });
    return undefined;
  }
  return info;
}

function fieldRefs(
  src: SourceFile,
  path: readonly PathSeg[],
  refs: readonly string[] | undefined,
  fields: Map<string, FieldInfo>,
  seen = new Set<string>(),
): void {
  refs?.forEach((r, i) => {
    if (seen.has(r)) src.diag('VW005', [...path, i], `'${r}' is listed twice`);
    seen.add(r);
    fieldRef(src, [...path, i], r, fields);
  });
}

/**
 * Checks query-language text, values included: `filter` (params), `rule` (a filter on the form's
 * own values, which can also ask whether a table or attachment is empty) or `sort` (comma list).
 * With `objects` a filter may ask for a field over one or two links (`machine.hall=north`, D-355).
 */
function checkQuery(
  src: SourceFile,
  path: readonly PathSeg[],
  text: string | undefined,
  kind: 'filter' | 'rule' | 'sort',
  fields: Map<string, FieldInfo>,
  objects?: ObjectFields,
): void {
  if (text === undefined) return;
  const bad = (message: string, hint?: string) =>
    src.diag('VW004', path, message, { hint: hint ?? 'see `specdesk schema` (query:)' });
  if (kind === 'sort') {
    for (const key of text.split(',')) {
      const f = key.replace(/^-/, '');
      if (!fields.has(f)) bad(`unknown sort field '${f}'`, hintFor(f, fields.keys(), 'fields'));
      else if (fields.get(f)!.type === 'multiselect')
        bad(`cannot sort by multiselect field '${f}'`, 'a list of values has no order');
    }
    return;
  }
  for (const term of filterTerms(text)) {
    if (term.key === undefined) {
      const path = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+/.exec(term.text)?.[0] ?? '';
      const links = path.split('.').length - 1;
      if (links > FAR_LINKS) bad(`'${path}' goes over ${links} links`, `at most ${FAR_LINKS}`);
      else bad(`'${term.text}' is not field=value or field[op]=value`);
      continue;
    }
    const { field: f, op, value } = term;
    const way = f.split('.');
    const name = way.pop()!;
    // The fields where the links lead; nowhere, when a name on the way is no link.
    const to =
      fields.has(f) || !way.length
        ? undefined
        : way.reduce<Map<string, FieldInfo> | undefined>(
            (at, link) => objects?.get(at?.get(link)?.to ?? ''),
            fields,
          );
    const far = to?.get(name);
    const info = fields.get(f) ?? (far?.type === 'system' ? undefined : far);
    if (!info)
      bad(
        `unknown filter field '${f}'`,
        // Agents write a whole query here (faz-19/05).
        f === 'sort'
          ? "a filter has no sort: write 'sort: -a,b' beside the filter, in a list view or list block"
          : to
            ? hintFor(name, to.keys(), `fields of ${way.join('.')}`)
            : hintFor(f, fields.keys(), 'fields'),
      );
    else if (!(FILTER_OPS as readonly string[]).includes(op))
      bad(`unknown operator '${op}'`, `operators: ${FILTER_OPS.join(', ')}`);
    else if (kind === 'filter' && (info.type === 'table' || info.type === 'attachment'))
      bad(`cannot filter on ${info.type} field '${f}'`, 'use a scalar or link field');
    else {
      const ff = info.type === 'system' ? SYSTEM_FILTER_FIELDS[f] : { ...info, type: info.type };
      const p = ff && filterProblem(f, ff, op as FilterOp, value);
      if (p)
        bad(
          p.message,
          filterRef(value) ? "{field} works in a link field's own filter only" : p.hint,
        );
    }
  }
}

function checkView(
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
        ...copy(['date_field', 'end_field', 'color_by', 'show', 'filter']),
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
const PRINT_PARTS: Record<string, readonly string[]> = {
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

export function companyRef(src: SourceFile, path: PathSeg[], key: string): void {
  if (!(COMPANY_KEYS as readonly string[]).includes(key))
    src.diag('VW002', path, `unknown detail '{company.${key}}'`, {
      hint: hintFor(key, COMPANY_KEYS, 'details'),
    });
}

/** Two links are the most, as for `fetch` (D-278). */
const FAR_LINKS = 2;

/** A field of the record, or of a linked one over one or two links (D-285). */
export function farRef(
  src: SourceFile,
  path: readonly PathSeg[],
  ref: string,
  fields: Map<string, FieldInfo>,
  objects: ObjectFields,
  allowed?: { types: readonly string[]; what: string },
): FieldInfo | undefined {
  const names = ref.split('.');
  const last = names.pop()!;
  if (names.length > FAR_LINKS) {
    src.diag('VW003', path, `'${ref}' goes over ${names.length} links`, {
      hint: `at most ${FAR_LINKS}`,
    });
    return undefined;
  }
  let at = fields;
  for (const n of names) {
    const link = fieldRef(src, path, n, at, {
      types: ['link'],
      what: 'a dot leads through a link',
    });
    if (!link) return undefined;
    const next = objects.get(link.to ?? '');
    if (!next) {
      src.diag('VW003', path, `'${ref}' leads to ${link.to}, which has no fields here`, {
        hint: 'use a link to an object of the app',
      });
      return undefined;
    }
    at = next;
  }
  const info = fieldRef(src, path, last, at, allowed);
  const file = info?.type === 'attachment' && !allowed?.types.includes('attachment');
  if (info && names.length && (info.type === 'table' || file)) {
    src.diag('VW003', path, `'${ref}' is ${info.type}: only single values show over a link`);
    return undefined;
  }
  return info;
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

function farRefs(
  src: SourceFile,
  path: readonly PathSeg[],
  refs: readonly string[] | undefined,
  fields: Map<string, FieldInfo>,
  objects: ObjectFields,
  seen = new Set<string>(),
): void {
  refs?.forEach((r, i) => {
    if (seen.has(r)) src.diag('VW005', [...path, i], `'${r}' is listed twice`);
    seen.add(r);
    farRef(src, [...path, i], r, fields, objects);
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

/** What stands on the line of counts (faz-32/01). */
const STRIP = { types: ['select'], what: 'the counts are of the options of a select field' };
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

/** The first of the two marks that compare with the numbers beside it. */
const peersKey = (m: Marks | undefined) =>
  m?.below_peers ? 'below_peers' : m?.above_peers ? 'above_peers' : undefined;

/** The marks as given; VW019 where two limits contradict each other. */
function marksOf(src: SourceFile, at: PathSeg[], raw: Marks | undefined): { marks?: Marks } {
  if (!raw) return {};
  const { bar, ...limits } = raw;
  const clash = limitClash(raw);
  if (clash) {
    const { worse, other, why } = clash;
    src.diag(
      'VW019',
      [...at, other],
      why === 'never'
        ? `${other} '${raw[other]!}' is never shown: ${worse} '${raw[worse]!}' holds there too`
        : `${worse} '${raw[worse]!}' and ${other} '${raw[other]!}' hold for the same numbers`,
      { hint: 'let the limits leave each other room' },
    );
  }
  return { marks: { ...limits, ...(bar ? { bar } : {}) } };
}

/** The watch of a measure; who may be told is checked with the whole model (`checkWatches`). */
function watchOf(
  src: SourceFile,
  at: PathSeg[],
  m: { marks?: Marks | undefined; watch?: z.infer<typeof watch> | undefined },
): { watch?: Watch } {
  if (!m.watch) return {};
  if (!m.marks?.danger && !m.marks?.warning && !peersKey(m.marks))
    src.diag('VW020', [...at, 'watch'], 'watch needs a limit that means warning or danger', {
      key: true,
      hint: "add marks: { danger: '<10' } or { below_peers: 20% } to the measure",
    });
  const { to, back } = m.watch;
  const minutes = m.watch.for === undefined ? undefined : watchMinutes(m.watch.for);
  return {
    watch: {
      to: typeof to === 'string' ? [to] : [...to],
      ...(minutes ? { for: minutes } : {}),
      ...(back ? { back } : {}),
    },
  };
}

function checkMeasure(
  src: SourceFile,
  path: readonly PathSeg[],
  measure: string,
  fields: Map<string, FieldInfo>,
  report = false,
): MeasureParts | undefined {
  const m = parseMeasure(measure);
  if (!m) {
    src.diag('VW004', path, `invalid measure '${measure}'`, {
      hint: report
        ? 'count or sum|avg|min|max:<field>, then optional " where <filter>" and " minus <filter>"; or "share where <filter> of <filter>"'
        : 'count or sum|avg|min|max:<field>',
    });
    return undefined;
  }
  if (!report && (m.where !== undefined || m.minus !== undefined)) {
    src.diag('VW004', path, `'${measure}': where/minus work in report measures only`, {
      hint: 'use a report view, or put the condition in the block filter',
    });
    return undefined;
  }
  if (m.minus !== undefined && m.fn !== 'sum' && m.fn !== 'count')
    src.diag('VW010', path, `'${m.fn}' cannot take minus`, {
      hint: 'minus works with sum and count',
    });
  if (m.field !== undefined)
    fieldRef(src, path, m.field, fields, {
      types: [...NUMERIC],
      what: `${m.fn} needs a number field`,
    });
  checkQuery(src, path, m.where, 'filter', fields);
  checkQuery(src, path, m.of, 'filter', fields);
  checkQuery(src, path, m.minus, 'filter', fields);
  return m;
}

interface BlockCtx {
  src: SourceFile;
  objects: ObjectFields;
  viewNames: Map<string, Set<string>>;
  /** `<object>.<view>` → its type. */
  viewTypes: Map<string, string>;
  pages: Set<string>;
  components: Map<string, ComponentInfo>;
  signals: Record<string, { type: string; of?: string | undefined }>;
  /** The keys the pages name of each signal, for a block that names none. */
  keys: Map<string, Set<string>>;
  /** Pages some link leads to, filled while links are checked. */
  linked: Set<string>;
}

/** `key` beside `signal`, wherever it stands in the pages as written. */
function namedKeys(raw: unknown, out = new Map<string, Set<string>>()): Map<string, Set<string>> {
  if (Array.isArray(raw)) for (const x of raw) namedKeys(x, out);
  else if (isPlainObject(raw)) {
    const { signal, key } = raw;
    if (typeof signal === 'string' && typeof key === 'string')
      out.set(signal, (out.get(signal) ?? new Set()).add(key));
    for (const x of Object.values(raw)) namedKeys(x, out);
  }
  return out;
}

/** Blocks of a page, section or tab on a grid of `columns`; `depth` 1 = inside a group. */
function checkBlocks(
  ctx: BlockCtx,
  at: PathSeg[],
  raw: unknown[],
  columns: number,
  depth: number,
): Block[] {
  const out: Block[] = [];
  raw.forEach((b, i) => {
    const blk = checkBlock(ctx, [...at, i], b, columns, depth);
    if (blk) out.push(blk);
  });
  return out;
}

function checkLinks(
  ctx: BlockCtx,
  at: PathSeg[],
  raw: { label: unknown; to: string }[],
): { label: I18nText; to: string }[] {
  return raw.map((l, i) => ({
    label: i18n(l.label as Parameters<typeof i18n>[0], 'link'),
    to: checkTo(ctx, [...at, i, 'to'], l.to),
  }));
}

/** A filter of a page (faz-30/02a): its fields mean one thing, and some block follows it. */
function pageFilter(
  ctx: BlockCtx,
  at: PathSeg[],
  fname: string,
  f: {
    label?: string | Record<string, string> | undefined;
    on: Record<string, string>;
    default?: string | boolean | undefined;
  },
  blocks: Block[],
): PageFilter | undefined {
  const { src, objects } = ctx;
  if (!isName(fname)) {
    src.diag('SD014', at, `invalid filter name '${fname}'`, { key: true });
    return undefined;
  }
  let out: PageFilter | undefined;
  let first: { name: string; info: FieldInfo } | undefined;
  let good = true;
  for (const [object, fieldName] of Object.entries(f.on)) {
    const p = [...at, 'on', object];
    const fields = objects.get(object);
    if (!fields) {
      src.diag('VW001', p, `unknown object '${object}'`, {
        hint: hintFor(object, objects.keys(), 'objects'),
        key: true,
      });
      good = false;
      continue;
    }
    const info: FieldInfo | undefined =
      fieldName === 'id'
        ? { type: 'link', to: object }
        : farRef(src, p, fieldName, fields, objects, {
            types: Object.keys(PAGE_FILTER_KINDS),
            what: 'a page filter reads a date, select, bool, link or text field, or id',
          });
    if (!info) {
      good = false;
      continue;
    }
    if (!first) {
      first = { name: `${object}.${fieldName}`, info };
      out = {
        name: fname,
        kind: PAGE_FILTER_KINDS[info.type]!,
        ...(f.label !== undefined ? { label: i18n(f.label, fname) } : {}),
        on: {},
        ...(info.to ? { to: info.to } : {}),
      };
    } else {
      const differs = unlikeFilter(first.info, info);
      if (differs) {
        src.diag('VW018', p, `'${object}.${fieldName}' ${differs} '${first.name}'`, {
          hint: 'one choice must mean the same in every object; make two filters',
        });
        good = false;
        continue;
      }
    }
    out!.on[object] = fieldName;
    if (f.default === undefined) continue;
    const value = String(f.default);
    const problem =
      out!.kind === 'period'
        ? parsePagePeriod(value)
          ? undefined
          : {
              message: `'${value}' is not a period`,
              hint: `use ${PAGE_PERIODS.join(', ')} or 2026-01-01..2026-03-31`,
            }
        : filterProblem(fieldName, { ...info, type: info.type as FieldType }, 'eq', value);
    if (problem) {
      src.diag('VW004', [...at, 'default'], problem.message, { hint: problem.hint });
      return undefined;
    }
    out!.default = value;
  }
  if (!out) {
    if (good)
      src.diag('VW018', at, `filter '${fname}' names no object`, {
        hint: 'e.g. on: { order: order_date, invoice: issued_on }',
        key: true,
      });
    return undefined;
  }
  // What a component reads is in its code.
  const all = allBlocks(blocks);
  if (
    good &&
    !all.some((b) => b.kind === 'component' || out!.on[filteredObject(b) ?? ''] !== undefined)
  )
    src.diag('VW018', at, `no block follows filter '${fname}'`, {
      hint: `blocks over ${Object.keys(f.on).join(', ')} would; activity, record by id and forms do not`,
      key: true,
    });
  return out;
}

/** A link target: /<object>[/new|?query] or /p/<page> (VW006). */
function checkTo(ctx: BlockCtx, at: PathSeg[], to: string): string {
  const target = to.replace(/^\//, '').split(/[/?]/)[0] ?? '';
  const ok = to.startsWith('/p/')
    ? ctx.pages.has(to.slice(3).split(/[/?]/)[0]!)
    : ctx.objects.has(target);
  if (ok && to.startsWith('/p/')) ctx.linked.add(to.slice(3).split(/[/?]/)[0]!);
  if (!ok)
    ctx.src.diag('VW006', at, `unknown link target '${to}'`, {
      hint: 'use /<object>[/new|?query] or /p/<page>',
    });
  return to;
}

/** component (faz-12/04a): a known app component and props that match its declaration. */
function componentBlock(
  ctx: BlockCtx,
  p: PathSeg[],
  o: { name: string; props?: Record<string, unknown> } & Record<string, unknown>,
  columns: number,
): Block | undefined {
  const { src } = ctx;
  const c = ctx.components.get(o.name);
  if (!c) {
    src.diag('CM001', [...p, 'name'], `unknown component '${o.name}'`, {
      hint: ctx.components.size
        ? hintFor(o.name, ctx.components.keys(), 'components')
        : `add or mend components/${o.name}.ts (props, text) and components/${o.name}.tsx (the view)`,
    });
    return undefined;
  }
  const props = o.props ?? {};
  for (const [k, message] of checkProps(c.props, props, ctx.objects))
    src.diag(
      'CM003',
      k ? [...p, 'props', k] : o.props ? [...p, 'props'] : [...p, 'name'],
      message,
      {
        hint: `props of ${o.name}: ${
          Object.entries(c.props)
            .map(([n, s]) => `${n}: ${s.type}${s.optional ? '?' : ''}`)
            .join(', ') || 'none'
        }`,
        key: k !== '',
      },
    );
  if (o['span'] !== undefined && (o['span'] as number) > columns)
    src.diag(
      'VW012',
      [...p, 'span'],
      `span ${String(o['span'])} is wider than the ${columns} columns`,
      {
        hint: `use span 1..${columns}, or raise columns`,
      },
    );
  const span = Math.min((o['span'] as number | undefined) ?? 2, columns);
  const out: Record<string, unknown> = {
    kind: 'component',
    span,
    spanMd: Math.min((o['span_md'] as number | undefined) ?? span, 2, columns),
    name: o.name,
    props: { ...props },
  };
  if (o['card'] === false) out['card'] = false;
  if (o['label'] !== undefined)
    out['label'] = i18n(o['label'] as Parameters<typeof i18n>[0], o.name);
  return out as unknown as Block;
}

/** image and gallery (faz-12/03b): assets, or an attachment field of records. */
function pictureBlock(
  ctx: BlockCtx,
  p: PathSeg[],
  kind: 'image' | 'gallery',
  o: Record<string, unknown>,
  columns: number,
  raw: unknown,
): Block | undefined {
  const { src } = ctx;
  const assets = kind === 'image' ? 'src' : 'images';
  const hasAssets = o[assets] !== undefined;
  // A source the schema refused (SD012) already has its message.
  const written = (raw as Record<string, Record<string, unknown> | undefined>)[kind];
  if (!hasAssets && written?.[assets] !== undefined) return undefined;
  const fromRecords = o['object'] !== undefined || o['field'] !== undefined;
  if (hasAssets === fromRecords) {
    src.diag(
      'VW015',
      p,
      `${kind} needs ${assets} or object and field, not ${hasAssets ? 'both' : 'neither'}`,
      {
        hint:
          kind === 'image'
            ? 'e.g. {image: {src: assets/cover.png}} or {image: {object: item, field: image}}'
            : 'e.g. {gallery: {images: [{src: assets/a.png}]}} or {gallery: {object: item, field: image}}',
        key: true,
      },
    );
    return undefined;
  }
  if (fromRecords && (o['object'] === undefined || o['field'] === undefined)) {
    src.diag(
      'VW015',
      [...p, o['object'] === undefined ? 'field' : 'object'],
      'object and field go together',
      {
        hint: 'name the object and its attachment field',
        key: true,
      },
    );
    return undefined;
  }
  const extra = ['filter', 'limit'].find((k) => hasAssets && o[k] !== undefined);
  if (extra) {
    src.diag('VW015', [...p, extra], `${extra} goes with object and field`, {
      hint: `remove ${extra}, or show pictures of records`,
      key: true,
    });
    return undefined;
  }
  if (o['span'] !== undefined && (o['span'] as number) > columns)
    src.diag(
      'VW012',
      [...p, 'span'],
      `span ${String(o['span'])} is wider than the ${columns} columns`,
      {
        hint: `use span 1..${columns}, or raise columns`,
      },
    );
  const span = Math.min(
    (o['span'] as number | undefined) ?? (kind === 'image' ? 2 : columns),
    columns,
  );
  const out: Record<string, unknown> = {
    kind,
    span,
    spanMd: Math.min((o['span_md'] as number | undefined) ?? span, 2, columns),
    fit: o['fit'] ?? 'cover',
    height: o['height'] ?? 'medium',
  };
  if (o['card'] === false) out['card'] = false;
  if (o['label'] !== undefined) out['label'] = i18n(o['label'] as Parameters<typeof i18n>[0], kind);
  if (o['alt'] !== undefined) out['alt'] = i18n(o['alt'] as Parameters<typeof i18n>[0], 'image');
  if (o['to'] !== undefined) out['to'] = checkTo(ctx, [...p, 'to'], o['to'] as string);
  if (o['src'] !== undefined) out['src'] = o['src'];
  if (o['images'] !== undefined)
    out['images'] = (o['images'] as { src: string; alt?: unknown; to?: string }[]).map((im, i) => ({
      src: im.src,
      ...(im.alt !== undefined ? { alt: i18n(im.alt as Parameters<typeof i18n>[0], 'image') } : {}),
      ...(im.to !== undefined ? { to: checkTo(ctx, [...p, 'images', i, 'to'], im.to) } : {}),
    }));
  if (fromRecords) {
    const object = o['object'] as string;
    const fields = ctx.objects.get(object);
    if (!fields) {
      src.diag('VW001', [...p, 'object'], `unknown object '${object}'`, {
        hint: hintFor(object, ctx.objects.keys(), 'objects'),
      });
      return undefined;
    }
    fieldRef(src, [...p, 'field'], o['field'], fields, {
      types: ['attachment'],
      what: `${kind} needs an attachment field`,
    });
    checkQuery(
      src,
      [...p, 'filter'],
      o['filter'] as string | undefined,
      'filter',
      fields,
      ctx.objects,
    );
    for (const k of ['object', 'field', 'filter']) if (o[k] !== undefined) out[k] = o[k];
    if (kind === 'gallery') out['limit'] = o['limit'] ?? 8;
  }
  return out as unknown as Block;
}

/** `attention`: each source is one of records, a watched report or approvals (D-317). */
function attentionBlock(
  ctx: BlockCtx,
  p: PathSeg[],
  b: z.infer<(typeof BLOCK_SCHEMAS)['attention']>,
  columns: number,
): Block {
  const { src, objects, viewNames } = ctx;
  if (b.span !== undefined && b.span > columns)
    src.diag('VW012', [...p, 'span'], `span ${b.span} is wider than the ${columns} columns`, {
      hint: `use span 1..${columns}, or raise columns`,
    });
  const span = Math.min(b.span ?? 2, columns);
  const from = b.from.flatMap((s, i): AttentionSource[] => {
    const at = [...p, 'from', i];
    const fields = objects.get(s.object);
    if (!fields) {
      src.diag('VW001', [...at, 'object'], `unknown object '${s.object}'`, {
        hint: hintFor(s.object, objects.keys(), 'objects'),
      });
      return [];
    }
    const kinds = (['where', 'report', 'approvals'] as const).filter((k) => s[k] !== undefined);
    if (kinds.length !== 1) {
      src.diag(
        'VW004',
        at,
        kinds.length ? `${kinds.join(' and ')} do not go together` : 'nothing says which records',
        { hint: "one of where: 'due[lt]=$today', report: <a report with watch>, approvals: true" },
      );
      return [];
    }
    const [kind] = kinds;
    for (const k of ['sort', 'show', 'tone'] as const)
      if (s[k] !== undefined && kind !== 'where' && !(k === 'tone' && kind === 'approvals'))
        src.diag('VW004', [...at, k], `${k} does not go with ${kind}`, {
          hint: k === 'tone' ? 'its limits say it' : `${k} goes with where`,
        });
    const base = {
      object: s.object,
      ...(s.why === undefined ? {} : { why: i18n(s.why, 'why') }),
    };
    const tone = s.tone ?? 'warning';
    if (kind === 'approvals') return [{ kind: 'approvals', ...base, tone }];
    if (kind === 'report') {
      const names = viewNames.get(s.object);
      if (!names?.has(s.report!)) {
        src.diag('VW006', [...at, 'report'], `unknown view '${s.report}' of ${s.object}`, {
          hint: `views: ${[...(names ?? [])].join(', ') || 'none (defaults only)'}`,
        });
        return [];
      }
      return [{ kind: 'report', ...base, view: s.report! }];
    }
    checkQuery(src, [...at, 'where'], s.where, 'filter', fields, objects);
    checkQuery(src, [...at, 'sort'], s.sort, 'sort', fields);
    s.show?.forEach((f, j) => {
      const info = farRef(src, [...at, 'show', j], f, fields, objects);
      if (info && (info.type === 'table' || info.type === 'attachment'))
        src.diag('VW003', [...at, 'show', j], `'${f}' is ${info.type}`, {
          hint: 'show single values',
        });
    });
    if (s.why === undefined) {
      src.diag('VW004', at, 'where needs why: the reason people read', {
        hint: 'e.g. why: { en: Late, tr: Gecikti }',
      });
      return [];
    }
    return [
      {
        kind: 'records',
        object: s.object,
        filter: s.where!,
        why: i18n(s.why, 'why'),
        tone,
        ...(s.sort === undefined ? {} : { sort: s.sort }),
        show: [...(s.show ?? [])],
      },
    ];
  });
  return {
    kind: 'attention',
    span,
    spanMd: Math.min(b.span_md ?? span, 2, columns),
    ...(b.card === false ? { card: false as const } : {}),
    ...(b.label === undefined ? {} : { label: i18n(b.label, 'attention') }),
    from,
    limit: b.limit ?? 8,
  };
}

/** Of a live value: a number, or a number field of its record (D-344). */
const ownLimit = z
  .string()
  .regex(new RegExp(`${LIMIT.source}|${FIELD_LIMIT.source}`))
  .optional();

/** `kpi` and `chart` with `signal` (D-322): the value of now instead of records. */
const signalBlock = {
  ...blockCommon,
  signal: name,
  filter: query.optional(),
  marks: z.strictObject({ danger: ownLimit, warning: ownLimit, success: ownLimit }).optional(),
};
export const SIGNAL_BLOCKS = {
  kpi: z.strictObject({ ...signalBlock, key: z.string().min(1).max(200).optional() }),
  chart: z.strictObject({
    ...signalBlock,
    chart: z.enum(['bar', 'hbar', 'line']),
    /** Of a line. */
    key: z.string().min(1).max(200).optional(),
    marks: z
      .strictObject({
        danger: ownLimit,
        warning: ownLimit,
        success: ownLimit,
        below_peers: peers,
        above_peers: peers,
      })
      .optional(),
    /** Of bars: this many keys, 20 unless said. */
    limit: z.number().int().min(1).max(50).optional(),
  }),
};

function checkSignalBlock(
  ctx: BlockCtx,
  p: PathSeg[],
  kind: 'kpi' | 'chart',
  raw: unknown,
  columns: number,
): Block | undefined {
  const { src, objects, signals } = ctx;
  const schema = SIGNAL_BLOCKS[kind];
  const o = parseWith(src, schema as (typeof SIGNAL_BLOCKS)['chart'], raw, p, () =>
    Object.keys(schema.shape),
  );
  if (!o) return undefined;
  const s = signals[o.signal];
  if (!s) {
    src.diag('VW001', [...p, 'signal'], `unknown signal '${o.signal}'`, {
      hint: hintFor(o.signal, Object.keys(signals), 'signals in app.yaml'),
    });
    return undefined;
  }
  const bad = (key: string | undefined, what: string, hint: string) =>
    src.diag('VW004', key ? [...p, key] : p, what, { hint });
  const show = kind === 'kpi' ? 'number' : o.chart;
  const numeric = s.type === 'int' || s.type === 'decimal';
  if (!numeric && show !== 'number')
    bad('signal', `a chart needs numbers; ${o.signal} is ${s.type}`, 'show it with kpi');
  if (!numeric && o.marks)
    bad('marks', `marks are limits of a number; ${o.signal} is ${s.type}`, 'leave them out');
  const fields = s.of === undefined ? undefined : objects.get(s.of);
  if (s.of !== undefined && !fields) return undefined; // said in app.yaml
  if (fields) checkQuery(src, [...p, 'filter'], o.filter, 'filter', fields, objects);
  else if (o.filter !== undefined)
    bad('filter', `${o.signal} is of no object, so there is nothing to filter`, 'key: <text>');
  for (const tone of MARK_TONES) {
    const by = limitField((o.marks as Marks | undefined)?.[tone]);
    if (!by) continue;
    if (!fields)
      bad('marks', `${o.signal} is of no object, so '${by.field}' is no limit`, "a number: '>80'");
    else
      fieldRef(src, [...p, 'marks', tone], by.field, fields, {
        types: ['int', 'decimal'],
        what: 'a limit is a number field of the record',
      });
  }
  const one = show === 'number' || show === 'line';
  const stands = peersKey(o.marks as Marks | undefined);
  if (one && stands)
    src.diag('VW019', [...p, 'marks', stands], 'a line has one key: there is nothing beside it', {
      hint: 'chart: bar or hbar shows many; or give a fixed limit',
    });
  if (one && (fields ? (o.key === undefined) === (o.filter === undefined) : o.key === undefined))
    bad(
      o.key === undefined ? undefined : 'key',
      o.key === undefined
        ? `which value of ${o.signal}? it has one for each ${s.of ?? 'key'}`
        : 'key and filter: one says it',
      s.of
        ? 'filter: name=<..> (the first that matches), or key: <id>'
        : o.key === undefined && ctx.keys.has(o.signal)
          ? `key: <text>; shown elsewhere: ${[...ctx.keys.get(o.signal)!].slice(0, 8).join(', ')}`
          : 'key: <text>, as its source names it',
    );
  else if (one && fields && o.key !== undefined && !/^[0-9a-f-]{36}$/i.test(o.key))
    bad('key', `'${o.key}' is not the id of a ${s.of!}`, 'filter: name=<..> finds it by a field');
  if (!one && o.key !== undefined)
    bad('key', `${show} shows many keys`, 'chart: line or kpi for one; filter narrows them');
  if (one && o.limit !== undefined) bad('limit', 'a line has one key', 'leave limit out');
  if (o.span !== undefined && o.span > columns)
    src.diag('VW012', [...p, 'span'], `span ${o.span} is wider than the ${columns} columns`, {
      hint: `use span 1..${columns}, or raise columns`,
    });
  const span = Math.min(o.span ?? (kind === 'kpi' ? 1 : 2), columns);
  return {
    kind: 'signal',
    show,
    signal: o.signal,
    span,
    spanMd: Math.min(o.span_md ?? span, 2, columns),
    ...(o.span === undefined && kind === 'kpi' ? { grow: true } : {}),
    ...(o.card === false ? { card: false } : {}),
    ...(o.label !== undefined ? { label: i18n(o.label, o.signal) } : {}),
    ...(s.of !== undefined ? { object: s.of } : {}),
    ...(o.key !== undefined ? { key: o.key } : {}),
    ...(o.filter !== undefined ? { filter: o.filter } : {}),
    ...(o.limit !== undefined ? { limit: o.limit } : {}),
    ...marksOf(src, [...p, 'marks'], o.marks as Marks | undefined),
  };
}

function checkBlock(
  ctx: BlockCtx,
  at: PathSeg[],
  raw: unknown,
  columns: number,
  depth: number,
): Block | undefined {
  const { src, objects, viewNames } = ctx;
  const kind =
    isPlainObject(raw) && Object.keys(raw).length === 1 ? Object.keys(raw)[0]! : undefined;
  if (!kind || !(BLOCK_KINDS as readonly string[]).includes(kind)) {
    // Several keys usually means the block's settings were written beside its kind.
    const keys = isPlainObject(raw) ? Object.keys(raw) : [];
    const kinds = keys.filter((k) => (BLOCK_KINDS as readonly string[]).includes(k));
    const rest = keys.filter((k) => !kinds.includes(k));
    // The common slip (agent evals, faz-12/06): `- kpi: {...}` with `label:` beside it.
    const what =
      kinds.length === 1 && rest.length
        ? `block has ${rest.join(', ')} beside ${kinds[0]}: move ${rest.length > 1 ? 'them' : 'it'} into ${kinds[0]}: {..., ${rest.join(', ')}}`
        : keys.length > 1
          ? `block has keys ${keys.join(', ')}; it needs exactly one`
          : `unknown block '${kind ?? typeof raw}'`;
    src.diag('VW007', at, what, {
      hint: `one key per block, settings inside it, e.g. {kpi: {object, measure, label}}; kinds: ${BLOCK_KINDS.join(', ')}`,
    });
    return undefined;
  }
  const p: PathSeg[] = [...at, kind];
  if ((kind === 'section' || kind === 'tabs') && depth > 0) {
    src.diag('VW014', [...at, kind], `${kind} inside a section or tab`, {
      hint: 'put sections and tabs at the top of the page blocks',
      key: true,
    });
    return undefined;
  }
  const inside = (raw as Record<string, unknown>)[kind];
  if ((kind === 'kpi' || kind === 'chart') && isPlainObject(inside) && 'signal' in inside)
    return checkSignalBlock(ctx, p, kind, inside, columns);
  const schema = BLOCK_SCHEMAS[kind as keyof typeof BLOCK_SCHEMAS];
  const keys =
    'shape' in schema
      ? Object.keys(schema.shape)
      : kind === 'tabs' || kind === 'links'
        ? ['label', kind === 'tabs' ? 'blocks' : 'to']
        : [];
  const b = parseWith(src, schema, (raw as Record<string, unknown>)[kind], p, () => keys);
  if (b === undefined) return undefined;
  const full = { span: columns, spanMd: Math.min(columns, 2) };
  if (kind === 'text') return { kind: 'text', ...full, text: i18n(b as string, 'text') };
  if (kind === 'links')
    return {
      kind: 'links',
      ...full,
      links: checkLinks(ctx, p, b as { label: unknown; to: string }[]),
    };
  const empty = (where: PathSeg[], what: string) =>
    src.diag('VW013', where, `empty ${what}`, {
      hint: `add blocks to the ${what}, or remove it`,
      key: true,
    });
  if (kind === 'section') {
    const s = b as z.infer<(typeof BLOCK_SCHEMAS)['section']>;
    const inner = s.columns ?? columns;
    if (!s.blocks.length) empty(p, 'section');
    const out: Block = {
      kind: 'section',
      ...full,
      columns: inner,
      blocks: checkBlocks(ctx, [...p, 'blocks'], s.blocks, inner, depth + 1),
    };
    if (s.label !== undefined) out.label = i18n(s.label, 'section');
    if (s.description !== undefined) out.description = i18n(s.description, 'description');
    if (s.collapsible || s.collapsed) out.collapsible = true;
    if (s.collapsed) out.collapsed = true;
    if (s.card) out.card = true;
    return out;
  }
  if (kind === 'tabs') {
    const tabs = b as z.infer<(typeof BLOCK_SCHEMAS)['tabs']>;
    if (!tabs.length) empty(p, 'tabs');
    return {
      kind: 'tabs',
      ...full,
      tabs: tabs.map((tab, i) => {
        if (!tab.blocks.length) empty([...p, i], 'tab');
        return {
          label: i18n(tab.label, `tab ${i + 1}`),
          blocks: checkBlocks(ctx, [...p, i, 'blocks'], tab.blocks, columns, depth + 1),
        };
      }),
    };
  }
  if (kind === 'component')
    return componentBlock(
      ctx,
      p,
      b as { name: string; props?: Record<string, unknown> } & Record<string, unknown>,
      columns,
    );
  if (kind === 'attention')
    return attentionBlock(ctx, p, b as z.infer<(typeof BLOCK_SCHEMAS)['attention']>, columns);
  if (kind === 'image' || kind === 'gallery')
    return pictureBlock(ctx, p, kind, b as Record<string, unknown>, columns, raw);
  const o = b as Record<string, unknown> & {
    object: string;
    span?: number;
    span_md?: number;
    card?: boolean;
    label?: string;
  };
  const fields = objects.get(o.object);
  if (!fields) {
    src.diag('VW001', [...p, 'object'], `unknown object '${o.object}'`, {
      hint: hintFor(o.object, objects.keys(), 'objects'),
    });
    return undefined;
  }
  checkQuery(src, [...p, 'filter'], o['filter'] as string | undefined, 'filter', fields, objects);
  if (kind === 'list')
    checkQuery(src, [...p, 'sort'], o['sort'] as string | undefined, 'sort', fields);
  if (o.span !== undefined && o.span > columns)
    src.diag('VW012', [...p, 'span'], `span ${o.span} is wider than the ${columns} columns`, {
      hint: `use span 1..${columns}, or raise columns`,
    });
  const span = Math.min(
    o.span ?? (kind === 'kpi' || kind === 'progress' ? 1 : kind === 'status' ? columns : 2),
    columns,
  );
  const out: Record<string, unknown> = {
    kind,
    span,
    spanMd: Math.min(o.span_md ?? span, 2, columns),
  };
  if (o.span === undefined && (kind === 'kpi' || kind === 'progress')) out['grow'] = true;
  if (o.card === false) out['card'] = false;
  if (o.label !== undefined) out['label'] = i18n(o.label, kind);
  if (kind === 'list' && o['sort'] !== undefined) out['sort'] = o['sort'];
  for (const k of [
    'object',
    'filter',
    'chart',
    'group',
    'by',
    'stack',
    'beside',
    'view',
    'limit',
    'date',
    'period',
    'better',
    'before',
  ])
    if (o[k] !== undefined) out[k] = o[k];
  if (o['running']) out['running'] = true;
  if (kind === 'timeline' || kind === 'progress' || kind === 'compare')
    return dataBlock(src, p, kind, o, fields, objects, out);
  if (kind === 'record') return recordBlock(src, p, o, fields, out);
  if (kind === 'status') {
    const states = [...fields].find(([, f]) => f.states)?.[0];
    const field = o['field'] ?? states;
    if (field === undefined) {
      const selects = [...fields].filter(([, f]) => f.type === 'select').map(([n]) => n);
      src.diag('VW004', p, `${o.object} has no workflow, so status needs a field`, {
        hint: selects.length ? `field: ${selects.join(' | ')}` : 'give the object a select field',
      });
      return undefined;
    }
    if (!fieldRef(src, [...p, 'field'], field, fields, STRIP)) return undefined;
    out['field'] = field;
    return out as unknown as Block;
  }
  if (o['marks'] !== undefined) {
    const parts = o['stack'] === undefined ? 'beside' : 'stack';
    const why =
      o['chart'] !== 'bar' && o['chart'] !== 'hbar'
        ? `marks go with bars, not with chart: ${String(o['chart'])}`
        : o[parts] !== undefined
          ? `marks color a whole bar, and ${parts} colors its parts`
          : undefined;
    if (why) src.diag('VW004', [...p, 'marks'], why, { hint: 'use chart: bar or hbar alone' });
  }
  if (kind === 'chart') {
    const own = checkOwnShape(src, p, o, fields);
    if (own === null) return undefined;
    if (own) return { ...out, ...own, measure: 'count' } as unknown as Block;
  }
  const dateRef = (key: string) =>
    fieldRef(src, [...p, key], o[key], fields, {
      types: ['date', 'datetime'],
      what: 'periods need a date field',
    });
  const timed = o['running'] ? 'running' : o['before'] !== undefined ? 'before' : undefined;
  if (
    kind === 'kpi' &&
    (o['date'] !== undefined) !== (o['period'] !== undefined) &&
    !(o['running'] && o['date'] !== undefined)
  )
    src.diag(
      'VW004',
      [...p, o['date'] === undefined ? 'period' : 'date'],
      'date and period go together',
      {
        hint:
          o['before'] !== undefined && o['date'] !== undefined
            ? 'add running: true for the year so far, or period: month'
            : 'e.g. date: order_date, period: month',
      },
    );
  else if (kind === 'kpi' && o['date'] !== undefined) dateRef('date');
  if (kind === 'kpi' || kind === 'chart') {
    const measure = (o['measure'] as string | undefined) ?? 'count';
    checkMeasure(src, [...p, 'measure'], measure, fields);
    out['measure'] = measure;
    if (timed) checkOverTime(src, p, kind, timed, o, measure);
  }
  if (kind === 'chart' && typeof o['group'] === 'string')
    farRef(
      src,
      [...p, 'group'],
      o['group'],
      fields,
      objects,
      o['by'] === undefined
        ? undefined
        : {
            types: datesFor(o['by'] as string),
            what: `'by${o['by'] === 'hour' ? ": hour' needs a datetime" : "' needs a date"} field`,
          },
    );
  if (kind === 'chart') {
    checkParts(src, p, o, out['measure'] as string, fields, objects, timed);
    Object.assign(out, marksOf(src, [...p, 'marks'], o['marks'] as Marks | undefined));
  }
  if (
    kind === 'list' &&
    o['view'] !== undefined &&
    !viewNames.get(o.object)?.has(o['view'] as string)
  )
    src.diag('VW006', [...p, 'view'], `unknown view '${String(o['view'])}' of ${o.object}`, {
      hint: `views: ${[...(viewNames.get(o.object) ?? [])].join(', ') || 'none (defaults only)'}`,
    });
  const type = kind === 'list' ? ctx.viewTypes.get(`${o.object}.${String(o['view'])}`) : undefined;
  if (type === 'report' || type === 'print' || type === 'form')
    src.diag('VW006', [...p, 'view'], `view '${String(o['view'])}' of ${o.object} is a ${type}`, {
      hint: `a list block shows a list view${type === 'report' ? '; draw its numbers with chart, or link to it' : ''}`,
    });
  return out as unknown as Block;
}

/**
 * A funnel or a scatter chart (D-321): they go by other settings than the charts of groups.
 * undefined: another chart; null: not to be drawn.
 */
function checkOwnShape(
  src: SourceFile,
  p: PathSeg[],
  o: Record<string, unknown>,
  fields: Map<string, FieldInfo>,
): Partial<Extract<Block, { kind: 'chart' }>> | null | undefined {
  const chart = o['chart'] as string;
  const bad = (what: string, hint: string, at?: string) => {
    src.diag('VW004', at ? [...p, at] : p, what, { hint });
    return null;
  };
  const mine = { funnel: ['group', 'steps'], scatter: ['x', 'y'] }[chart] ?? [];
  const other = [
    ...(mine.length
      ? ['group', 'by', 'stack', 'beside', 'limit', 'measure', 'running', 'before']
      : []),
    'steps',
    'x',
    'y',
  ].find((k) => o[k] !== undefined && !mine.includes(k));
  if (other)
    return bad(
      chart ? `chart: ${chart} takes no ${other}` : `${other} goes with a chart`,
      other === 'steps'
        ? 'steps are the states of chart: funnel'
        : other === 'x' || other === 'y'
          ? 'x and y are the numbers of chart: scatter'
          : chart === 'funnel'
            ? 'it counts records by the states of the workflow; filter narrows them'
            : 'it shows single records by two numbers: x and y',
      other,
    );
  if (chart === 'scatter') {
    const numbers = [...fields].filter(([, f]) => NUMERIC.has(f.type)).map(([n]) => n);
    for (const k of ['x', 'y'])
      if (o[k] === undefined)
        return bad(
          `a scatter chart needs ${k}`,
          `${k}: ${numbers.join(' | ') || '<number field>'}`,
        );
    const ok = ['x', 'y'].every((k) =>
      fieldRef(src, [...p, k], o[k] as string, fields, {
        types: [...NUMERIC],
        what: `${k} needs a number field`,
      }),
    );
    return ok ? { group: '', x: o['x'] as string, y: o['y'] as string } : null;
  }
  if (chart !== 'funnel') {
    if (o['group'] !== undefined) return undefined;
    return bad(
      `chart: ${chart} needs group`,
      typeof o['by'] === 'string' && fields.has(o['by'])
        ? `group: ${o['by']}; by is the unit of a date, as month`
        : 'group: <field>, dates with by: month',
    );
  }
  const [flow, info] = [...fields].find(([, f]) => f.states) ?? [];
  if (!flow || !info)
    return bad(`${String(o['object'])} has no workflow`, 'a funnel counts its states');
  if (o['group'] !== undefined && o['group'] !== flow)
    return bad(`a funnel goes by the states of the workflow, '${flow}'`, 'drop group', 'group');
  const steps = o['steps'] as string[] | undefined;
  for (const [i, s] of (steps ?? []).entries())
    if (!info.options?.includes(s))
      return bad(
        `'${s}' is no state of the workflow`,
        `states: ${info.options?.join(', ')}`,
        'steps',
      );
    else if (steps!.indexOf(s) !== i)
      return bad(`'${s}' is listed twice`, 'name each state once', 'steps');
  if (steps && steps.length < 2)
    return bad('a funnel has two steps or more', 'add a state', 'steps');
  return { group: flow, ...(steps ? { steps } : {}) };
}

/** `stack`, `beside` (D-307, D-309) and `limit` of a chart. */
function checkParts(
  src: SourceFile,
  p: PathSeg[],
  o: Record<string, unknown>,
  measure: string,
  fields: Map<string, FieldInfo>,
  objects: Parameters<typeof farRef>[4],
  timed: string | undefined,
): void {
  const key = o['beside'] === undefined ? 'stack' : 'beside';
  const bad = (what: string, hint: string, at: string = key) =>
    src.diag('VW004', [...p, at], what, { hint });
  const chart = o['chart'];
  if (o['limit'] !== undefined && (chart !== 'hbar' || o['by'] !== undefined))
    bad(
      chart === 'hbar' ? 'limit does not go with by' : 'limit needs chart: hbar',
      chart === 'hbar'
        ? 'dates stand in their order; narrow them with a filter'
        : 'only lying bars stand in the order of their size',
      'limit',
    );
  if (chart === 'heat') {
    checkHeat(src, p, o, fields, objects);
    return;
  }
  if (typeof o[key] !== 'string') return;
  if (o['stack'] !== undefined && o['beside'] !== undefined)
    bad('stack and beside show the same parts', 'on top of each other or side by side: keep one');
  else if (chart === 'donut')
    bad(
      `a donut has no ${key}`,
      key === 'stack' ? 'use chart: bar, or line for areas' : 'use chart: bar or hbar',
    );
  else if (key === 'beside' && chart === 'line')
    bad('beside needs chart: bar or hbar', 'or use stack for areas');
  else if (timed) bad(`${key} does not go with ${timed}`, 'one of the two; make a second chart');
  else if (o[key] === o['group'])
    bad(`${key} is the group itself`, 'name another field, e.g. a select or a link');
  else if (!/^(count$|sum:)/.test(measure))
    bad(`parts of '${measure}' do not add up`, 'use count or sum:<field>');
  else
    farRef(src, [...p, key], o[key], fields, objects, {
      types: STACKABLE,
      what: `${key} goes by ${STACKABLE.join('/')} fields`,
    });
}

/** The two groups of a heat map (D-320): `group` with `by`, and `stack`, a date as `field:unit`. */
function checkHeat(
  src: SourceFile,
  p: PathSeg[],
  o: Record<string, unknown>,
  fields: Map<string, FieldInfo>,
  objects: Parameters<typeof farRef>[4],
): void {
  const bad = (what: string, hint: string, at: string) =>
    src.diag('VW004', [...p, at], what, { hint });
  if (o['beside'] !== undefined) bad('a heat map has no beside', 'use stack', 'beside');
  if (typeof o['stack'] !== 'string') {
    bad('a heat map goes by two groups', 'add stack: <field> or <date>:<unit>', 'chart');
    return;
  }
  const { field, by }: { field: string; by?: string } = parseGroupBy(o['stack']);
  if (by !== undefined && !(GROUP_BY as readonly string[]).includes(by))
    bad(`unknown date unit '${by}'`, `units: ${GROUP_BY.join(', ')}`, 'stack');
  else if (field === o['group'] && by === o['by'])
    bad('stack is the group itself', 'name another field, or another unit of the date', 'stack');
  else {
    const info = farRef(
      src,
      [...p, 'stack'],
      field,
      fields,
      objects,
      by
        ? {
            types: datesFor(by),
            what: `':${by}' needs a ${by === 'hour' ? 'datetime' : 'date'} field`,
          }
        : { types: GROUPABLE, what: `stack goes by ${GROUPABLE.join('/')} fields` },
    );
    if (!by && info && ['date', 'datetime'].includes(info.type))
      bad(`'${field}' is a date and needs a unit`, `e.g. stack: ${field}:month`, 'stack');
  }
}

/** `running` and `before` (D-296): a year on a line, or a tile that counts by a date. */
function checkOverTime(
  src: SourceFile,
  p: PathSeg[],
  kind: 'kpi' | 'chart',
  key: 'running' | 'before',
  o: Record<string, unknown>,
  measure: string,
): void {
  const bad = (what: string, hint: string, at = key as string) =>
    src.diag('VW004', [...p, at], what, { hint });
  const date = o[kind === 'kpi' ? 'date' : 'group'];
  if (kind === 'kpi') {
    if (date === undefined && o['period'] === undefined)
      bad(`${key} needs a date`, 'e.g. date: order_date, period: month');
  } else if (o['chart'] !== 'line')
    bad(`${key} needs chart: line`, 'draw it as a line, or drop it');
  else if (o['by'] !== 'month' && o['by'] !== 'quarter')
    bad(`${key} needs by: month or quarter`, 'weeks do not begin with the year');
  else if (String(date).includes('.'))
    bad(`${key} goes by a date of the object itself`, `not '${String(date)}'; copy it with fetch`);
  if (o['running'] && !/^(count$|sum:)/.test(measure))
    bad(`running adds up: '${measure}' does not`, 'use count or sum:<field>', 'running');
  const same =
    date !== undefined &&
    ((o['filter'] as string | undefined) ?? '')
      .split('&')
      .some((x) => /^[a-z0-9_]+/.exec(x)?.[0] === date);
  if (same)
    bad(
      `the filter names '${String(date)}', which ${key} chooses itself`,
      'drop it from the filter; it shows this year, or the period chosen for the page',
    );
}

/** timeline, progress and compare (faz-12/03a): field refs, measures and the goal. */
function dataBlock(
  src: SourceFile,
  p: PathSeg[],
  kind: 'timeline' | 'progress' | 'compare',
  o: Record<string, unknown>,
  fields: Map<string, FieldInfo>,
  objects: ObjectFields,
  out: Record<string, unknown>,
): Block {
  const dates = { types: ['date', 'datetime'], what: `${kind} needs a date field` };
  if (kind === 'timeline') {
    fieldRef(src, [...p, 'date'], o['date'], fields, dates);
    fieldRefs(src, [...p, 'fields'], o['fields'] as string[] | undefined, fields);
    if (o['fields'] !== undefined) out['fields'] = [...(o['fields'] as string[])];
  } else if (kind === 'progress') {
    checkMeasure(src, [...p, 'measure'], o['measure'] as string, fields);
    out['measure'] = o['measure'];
    const goal = o['goal'];
    if (typeof goal === 'string') checkMeasure(src, [...p, 'goal'], goal, fields);
    else if (o['goal_filter'] !== undefined)
      src.diag('VW004', [...p, 'goal_filter'], 'goal_filter needs a measure goal', {
        hint: "e.g. goal: count, goal_filter: 'status[ne]=cancelled'",
      });
    checkQuery(
      src,
      [...p, 'goal_filter'],
      o['goal_filter'] as string | undefined,
      'filter',
      fields,
      objects,
    );
    out['goal'] = goal;
    if (o['goal_filter'] !== undefined) out['goalFilter'] = o['goal_filter'];
  } else {
    fieldRef(src, [...p, 'date'], o['date'], fields, dates);
    const measure = (o['measure'] as string | undefined) ?? 'count';
    checkMeasure(src, [...p, 'measure'], measure, fields);
    out['measure'] = measure;
    out['period'] = o['period'] ?? 'month';
    if (o['group'] !== undefined)
      fieldRef(src, [...p, 'group'], o['group'], fields, {
        types: ['select', 'link', 'bool'],
        what: 'compare groups by a select, link or bool field',
      });
  }
  return out as unknown as Block;
}

/** record (faz-12/03c): one way to pick the record, or a quick-entry form; shown fields. */
function recordBlock(
  src: SourceFile,
  p: PathSeg[],
  o: Record<string, unknown>,
  fields: Map<string, FieldInfo>,
  out: Record<string, unknown>,
): Block | undefined {
  const pickers = (['id', 'filter', 'sort', 'mine'] as const).filter(
    (k) => o[k] !== undefined && o[k] !== false,
  );
  if (o['form'] === true) {
    const extra = [...pickers, ...(o['history'] !== undefined ? ['history'] : [])];
    if (extra.length) {
      src.diag('VW016', [...p, extra[0]!], `${extra[0]} does not go with form: true`, {
        hint: 'a quick-entry form creates a new record; remove it',
        key: true,
      });
      return undefined;
    }
  } else if (!pickers.length || (pickers.includes('id') && pickers.length > 1)) {
    const other = pickers.find((k) => k !== 'id');
    src.diag(
      'VW016',
      other ? [...p, other] : p,
      other
        ? `record has an id; ${other} does not apply`
        : 'record needs id, filter, sort or mine: true',
      { hint: 'e.g. filter: "status=open", sort: -updated_at; or form: true', key: true },
    );
    return undefined;
  }
  const form = o['form'] === true;
  (o['fields'] as string[] | undefined)?.forEach((f, i) => {
    const at = [...p, 'fields', i];
    const info = fieldRef(src, at, f, fields);
    if (!info) return;
    if (info.type === 'table' || (form && (info.type === 'attachment' || info.type === 'system')))
      src.diag(
        'VW003',
        at,
        `'${f}' is ${info.type}; ${form ? 'a quick-entry form' : 'a record block'} cannot show it`,
        {
          hint: form
            ? 'use the full form for tables and files'
            : 'use a list or the record page for tables',
        },
      );
  });
  if (o['sort'] !== undefined) checkQuery(src, [...p, 'sort'], o['sort'] as string, 'sort', fields);
  for (const k of ['id', 'sort', 'mine', 'history'])
    if (o[k] !== undefined && o[k] !== false) out[k] = o[k];
  if (o['fields'] !== undefined) out['fields'] = [...(o['fields'] as string[])];
  if (form) out['form'] = true;
  return out as unknown as Block;
}

/** Field info of every object for the view checks (system columns included). */
export function objectFields(
  objects: {
    name: string;
    /** Records may be replaced by a corrected one (D-250). */
    amend?: boolean;
    fields: {
      name: string;
      type: FieldType;
      states?: true;
      options?: string[];
      to?: string;
      columns?: string[];
      sub?: Record<string, { type: FieldType; options?: string[]; to?: string }>;
    }[];
  }[],
): ObjectFields {
  const out: ObjectFields = new Map();
  for (const o of objects) {
    const m = new Map<string, FieldInfo>();
    for (const s of SYSTEM)
      m.set(s, { type: SYSTEM_TYPES[s] ?? 'system', ...(s.endsWith('_by') ? { to: 'user' } : {}) });
    if (o.amend) for (const s of AMEND_FIELDS) m.set(s, { type: 'link', to: o.name });
    for (const f of o.fields) {
      const info: FieldInfo = { type: f.type };
      if (f.states) info.states = true;
      if (f.options) info.options = f.options;
      if (f.to) info.to = f.to;
      if (f.columns) info.columns = f.columns;
      if (f.sub)
        info.sub = new Map(
          Object.entries(f.sub).map(([k, c]) => {
            const one: FieldInfo = { type: c.type };
            if (c.options) one.options = c.options;
            if (c.to) one.to = c.to;
            return [k, one];
          }),
        );
      m.set(f.name, info);
    }
    out.set(o.name, m);
  }
  return out;
}
