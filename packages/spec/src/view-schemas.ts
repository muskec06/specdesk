// SPDX-License-Identifier: AGPL-3.0-or-later
/** The keys of views, pages and their blocks, as Zod schemas. */
import { z } from 'zod';
import { SEND_TO_MAX } from './company-text.js';
import { ICON_NAMES } from './icons.js';
import { LABEL_MM } from './labels.js';
import { FIELD_LIMIT, LIMIT, PEERS } from './marks.js';
import { CODES_DRAWN } from './schema.js';
import { WATCH_FOR } from './watch.js';

export const name = z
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

/** `component`: one app component instead of blocks (D-418). */
export const PAGE_TYPES = ['dashboard', 'page', 'component'] as const;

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
export const STACKABLE = ['text', 'select', 'bool', 'link'];

/** Date grouping of charts and KPI periods. */
export const DATE_UNITS = ['day', 'week', 'month', 'quarter', 'year'] as const;

/** Parts of a date that come again, for the groups of charts and reports (D-320). */
export const DATE_PARTS = ['weekday', 'hour'] as const;

export const GROUP_BY = [...DATE_UNITS, ...DATE_PARTS] as const;

/** The type of the date a unit is read from; only a time has an hour. */
export const datesFor = (by: string) => (by === 'hour' ? ['datetime'] : ['date', 'datetime']);

export const section = z.strictObject({
  section: label.optional(),
  tab: label.optional(),
  columns: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  fields: fieldList,
});

export const related = z.strictObject({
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
export const marks = z.strictObject({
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
export const watch = z.strictObject({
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

export const cards = z.strictObject({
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
    /** A day with one column for each value: who works when (faz-42/04c). */
    group_by: z.string().optional(),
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

export const objectViewsSchema = z.strictObject({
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
  blocks: z.array(z.unknown()).min(1).optional(),
  /** What a page of type `component` is. */
  component: z
    .strictObject({ name, props: z.record(z.string(), z.unknown()).optional() })
    .optional(),
  /** Over the whole window, without the menu and the top bar: a screen on a wall. */
  window: z.boolean().optional(),
});

/** At most this many group_by fields in a report. */
export const REPORT_MAX_GROUPS = 3;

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
