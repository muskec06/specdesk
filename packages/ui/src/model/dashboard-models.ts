// SPDX-License-Identifier: AGPL-3.0-or-later
/** What each block of a page shows, and how blocks lie in rows. */
import type {
  Block,
  DateUnit,
  Field,
  ImageFit,
  ImageHeight,
  MarkTone,
} from '@specdesk/spec/browser';
import type { ActivityModel } from './activity.js';
import type { AttentionList } from './attention.js';
import type { ComponentData } from './components.js';
import type { News } from './dashboard.js';
import type { FormViewModel } from './form-view.js';
import type { ListViewModel } from './list-view.js';
import type { PageFilterModel } from './page-filters.js';
import type { PickModel } from './picks.js';
import type { SignalModel } from './signal-values.js';
import type { KeptValue } from './signals.js';
import type { AuditEntry } from './source.js';
import type { StripModel } from './status.js';
import type { StateTone } from './workflow.js';

export interface KpiModel {
  kind: 'kpi';
  span: number;
  spanMd: number;
  card?: false;
  /** What its amounts are in, when they were converted (D-248). */
  note?: string;
  label: string;
  /** Formatted like the measured field. */
  value: string;
  /** With a period: the previous period's value and the change in percent. */
  previous?: string;
  change?: number;
  /** With `running` or `before`: what is counted and compared, in words. */
  about?: string;
  /** Whether the change is good news, when the app says which way is (D-226). */
  news?: News;
  period?: string;
  /** The period chosen for the page, when that is what it shows. */
  chosen?: string;
  /** The last periods, oldest first, the current one last; null without a value. */
  trend?: (number | null)[];
  /** The records behind the number. */
  href: string;
}

export interface ChartPoint {
  key: string | null;
  /** All groups after the first ones together (`limit`); it cannot be chosen. */
  rest?: true;
  label: string;
  value: number;
  text: string;
  /** Short label for the axis, when it differs. */
  axis?: string;
  /** The same period a year before (`before: year`). */
  before?: { value: number; text: string; change?: number };
  /** Funnel: how many of the step before got here, and the same in words. */
  share?: { percent: number; text: string };
  /** Funnel: those that got to no later step: still open, or in a final state (D-347). */
  stayed?: Record<'open' | 'ended', { value: number; text: string; href: string }>;
  /** Scatter chart: the number across, and the record. */
  x?: { value: number; text: string };
  href?: string;
  /** It has not begun yet: no value, but its place on the line. */
  later?: true;
  /** Meaning of a select value (D-203): a donut colors its parts by it. */
  tone?: StateTone;
  /** With `stack` (D-307): what it is made of, in the order of `ChartModel.stack.parts`. */
  parts?: ({ value: number; text: string; href?: string } | undefined)[];
  /** Past a limit (D-322): its color; the sign is in `text`. */
  mark?: MarkTone;
  /** Too old to be trusted, or never there: pale. */
  old?: true;
  /** The same in words. */
  detail?: string;
}

/** One side of a scatter chart. */
export interface Axis {
  label: string;
  from: number;
  to: number;
  ticks: { value: number; text: string }[];
}

/** One part of a stack, the same in every bar. */
export interface StackPart {
  id: string;
  label: string;
  /** Short label of a column, when it differs. */
  axis?: string;
  /** Place of its color. */
  color?: number;
  tone?: StateTone;
  /** How many choices before it have the same tone: its shade stays when fewer parts are shown. */
  nth?: number;
  /** Records without a value, or all small parts together: gray. */
  plain?: 'none' | 'rest';
}

export interface ChartModel {
  kind: 'chart';
  span: number;
  spanMd: number;
  card?: false;
  /** What its amounts are in, when they were converted (D-248). */
  note?: string;
  label: string;
  chart: 'bar' | 'hbar' | 'line' | 'donut' | 'heat' | 'funnel' | 'scatter';
  /** Scatter chart (D-321): `points` are records, their `value` stands on the y axis. */
  scatter?: { x: Axis; y: Axis; more?: string };
  /** Heat map (D-320): `points` are its rows, `stack.parts` its columns; the lowest and highest shade. */
  heat?: { from: number; to: number; low: string; high: string; left?: string };
  groupLabel: string;
  measureLabel: string;
  points: ChartPoint[];
  /** With `stack`: the field and its parts, the lowest first. */
  stack?: { label: string; parts: StackPart[]; beside?: true };
  /** With `before: year`: what its line and the one of the year before are called. */
  lines?: [string, string];
  /** Up to which day it counts, when the last period is not over. */
  soFar?: string;
  /** Donut of a count or a sum: all parts together. */
  total?: string;
  /** The records of all parts. */
  href?: string;
  /** A click on a part narrows the page: how the address calls these parts (`pickValue`). */
  picks?: string;
  /** The key of the chosen part; undefined when none is. */
  picked?: string | null;
  /** What a chosen part shows when it is opened. */
  inside?: DateUnit;
  /** It shows what is in this period; `back`: how the address calls the one around it, or ''. */
  opened?: { text: string; unit: DateUnit; back: string; part: string };
}

export interface ListBlockModel {
  kind: 'list';
  span: number;
  spanMd: number;
  card?: false;
  label: string;
  list: ListViewModel;
  href: string;
}

/** Records by day, newest first (faz-12/03a). */
export interface TimelineModel extends Cell {
  kind: 'timeline';
  label: string;
  days: { day: string; items: { title: string; href: string; details: string[] }[] }[];
  href: string;
}

/** Recent activity of an object's records (faz-15/03b). */
export interface ActivityBlockModel extends Cell {
  kind: 'activity';
  label: string;
  items: (ActivityModel & { title: string })[];
  href: string;
}

/** A measure against a goal (faz-12/03a). */
export interface ProgressModel extends Cell {
  kind: 'progress';
  label: string;
  value: string;
  goal: string;
  /** Rounded percent of the goal; may pass 100. */
  percent: number;
  tone: 'success' | 'accent' | 'warning';
  href: string;
}

/** This period against the previous one, per group or as one row (faz-12/03a). */
/** How many records are in each status (faz-32/01). */
export interface StatusModel extends Cell {
  kind: 'status';
  label: string;
  href: string;
  strip: StripModel;
}

/** What needs somebody (faz-32/03). */
export interface AttentionModel extends Cell, AttentionList {
  kind: 'attention';
  label: string;
}

export interface CompareModel extends Cell {
  kind: 'compare';
  label: string;
  period: string;
  /** The period chosen for the page, when that is what it shows. */
  chosen?: string;
  measureLabel: string;
  groupLabel?: string;
  rows: {
    label: string;
    current: string;
    previous: string;
    change?: number;
    direction: 'up' | 'down' | 'flat';
    news?: News;
  }[];
}

/** One picture of an image or gallery block (faz-12/03b). */
export interface Picture {
  /** Browser URL; absent when the source cannot serve files (text form). */
  url?: string;
  alt: string;
  /** The asset path or the file name, for the text form. */
  file: string;
  /** The record title under a record's picture. */
  caption?: string;
  href?: string;
}

export interface ImageModel extends Cell {
  kind: 'image';
  label?: string;
  picture?: Picture;
  fit: ImageFit;
  height: ImageHeight;
}

export interface GalleryModel extends Cell {
  kind: 'gallery';
  label?: string;
  pictures: Picture[];
  fit: ImageFit;
  height: ImageHeight;
  /** The records behind a gallery of record pictures. */
  href?: string;
}

/** One record's fields and recent changes, or a quick-entry form (faz-12/03c). */
export interface RecordBlockModel extends Cell {
  kind: 'record';
  label: string;
  object: string;
  /** Read mode: the record's title and page; absent when no record matches. */
  title?: string;
  href?: string;
  /** `href`: a linked record's page. */
  fields: { name: string; label: string; text: string; href?: string }[];
  /** Newest first. Text form leaves out `at` (it changes on every run). */
  history?: { at: string; action: AuditEntry['action']; what: string; changes: string[] }[];
  /** Quick entry: a create form of the block's fields (`fieldNames` as written). */
  form?: FormViewModel;
  fieldNames?: string[];
}

/** An app component (faz-12/04a): its props, the records it read and its text form. */
export interface ComponentBlockModel extends Cell {
  kind: 'component';
  name: string;
  label?: string;
  props: Record<string, unknown>;
  data: ComponentData;
  /** The values of `data.signals` as they are kept, for `useSignal` to go on from. */
  first?: KeptValue[];
  /** The object `data(props)` read. */
  object?: string;
  /** What the filters of the page say of each object they narrow, for `useRecords` (D-417). */
  narrowed?: Record<string, string>;
  /** What is chosen in the filters of the page, by their names: a route may take it (D-421). */
  chosen?: Record<string, string>;
  /** The component's text form; empty when its module is not loaded. */
  text: string;
  /** No module registered under `name` (the UI shows a notice). */
  missing?: true;
}

export type BlockModel = (
  | (Cell & { kind: 'text'; text: string })
  | KpiModel
  | ChartModel
  | SignalModel
  | ListBlockModel
  | TimelineModel
  | ActivityBlockModel
  | ProgressModel
  | CompareModel
  | StatusModel
  | AttentionModel
  | ImageModel
  | GalleryModel
  | RecordBlockModel
  | ComponentBlockModel
  | (Cell & { kind: 'links'; links: { label: string; href: string }[] })
  /** A block that could not load: `target CODE message`. */
  | (Cell & { kind: 'error'; label: string; lines: string[] })
  | SectionModel
  | TabsModel
) & {
  /** Labels of the page's chosen filters that do not narrow it (faz-30/02a). */
  unfollowed?: string[];
};

/** Where a block sits on the grid (faz-12/02). */
export interface Cell {
  span: number;
  spanMd: number;
  card?: false;
  /** No span written in the spec: see `shareRows`. */
  grow?: true;
  /** What its amounts are in, when they were converted (D-248). */
  note?: string;
}

export interface SectionModel extends Cell {
  kind: 'section';
  label?: string;
  description?: string;
  columns: number;
  collapsible: boolean;
  collapsed: boolean;
  /** A card frame around the whole section. */
  framed: boolean;
  blocks: BlockModel[];
}

export interface TabsModel extends Cell {
  kind: 'tabs';
  tabs: { label: string; blocks: BlockModel[] }[];
}

export interface DashboardModel {
  kind: 'dashboard';
  name: string;
  title: string;
  /** Grid columns on wide screens. */
  columns: number;
  /** One component alone, over the page or the whole window (D-418). */
  full?: 'page' | 'window';
  subtitle?: string;
  cover?: string;
  band?: boolean;
  /** Header buttons the user's roles can open. */
  actions: { label: string; href: string }[];
  /** The choices at the top, as they stand now. */
  filters?: PageFilterModel[];
  /** Some chart's parts can be chosen. */
  picks?: true;
  /** The part of a chart the page is narrowed to. */
  pick?: PickModel;
  blocks: BlockModel[];
}

export const cell = (b: Block): Cell => ({
  span: b.span,
  spanMd: b.spanMd,
  ...(b.card === false ? { card: false as const } : {}),
  ...(b.grow ? { grow: true as const } : {}),
});

/** Rows of a grid: blocks flow left to right and wrap when the next span does not fit. */
export function gridRows<T extends { span: number }>(blocks: T[], columns: number): T[][] {
  const rows: T[][] = [];
  let used = columns;
  for (const b of blocks) {
    if (used + b.span > columns) {
      rows.push([]);
      used = 0;
    }
    rows[rows.length - 1]!.push(b);
    used += b.span;
  }
  return rows;
}

/** Numbers alone in a row they do not fill take equal shares of it (faz-21/01d). */
export function shareRows(blocks: BlockModel[], columns: number): BlockModel[] {
  return gridRows(blocks, columns).flatMap((row) => {
    const share = columns / row.length;
    return Number.isInteger(share) && row.every((b) => 'grow' in b)
      ? row.map((b) => ({ ...b, span: share }))
      : row;
  });
}

/** `count` or `sum:field` → the aggregate parameter and the field measured. */
export function measureOf(measure: string): { param: string; fn: string; field?: string } {
  const [fn = 'count', field] = measure.split(':');
  return fn === 'count' || !field
    ? { param: 'count', fn: 'count' }
    : { param: `${fn}=${field}`, fn, field };
}

export const COUNT_FIELD: Field = {
  name: 'count',
  type: 'int',
  label: { en: 'Count', tr: 'Adet' },
  required: false,
  readonly: true,
  hidden: false,
  unique: false,
  index: false,
};
