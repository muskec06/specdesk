// SPDX-License-Identifier: AGPL-3.0-or-later
import type { PaperSize, SheetDef } from './labels.js';
import type { Rollup } from './rollup.js';
import type { LinkedField } from './linked.js';
import type { CheckRule, GuardRule } from './checks.js';
import type { EmailRule } from './emails.js';
import type { Keep } from './keep.js';
import type { CodeKind, FieldType, HookEvent, Operation } from './schema.js';
import type { IconName } from './icons.js';
import type { ThemeDef } from './theme.js';
import type { Marks } from './marks.js';
import type { Watch } from './watch.js';
import type { SignalType, SignalValue } from './signals.js';
import type { OptionTone } from './tone.js';

/** Canonical (normalized) spec model: what the rest of the platform consumes. */
export type I18nText = Record<string, string>;

export interface SelectOption {
  value: string;
  label: I18nText;
  /** Meaning of its color as written; `optionTones` adds the defaults (D-203). */
  tone?: OptionTone;
}

export interface Field {
  name: string;
  type: FieldType;
  label: I18nText;
  description?: string;
  required: boolean;
  readonly: boolean;
  hidden: boolean;
  /** Roles that may see it, among those that may read the record (D-196); all when absent. */
  read?: string[];
  /** Roles that may set it; when absent, whoever may write the record and read the field. */
  write?: string[];
  unique: boolean;
  index: boolean;
  default?: string | number | boolean | string[];
  computed?: string;
  /** `default: = <expression>`: worked out while nobody typed a value (D-382). */
  worked?: string;
  /** `<link>.<field>`: copied from the linked record on save when empty (D-067). */
  fetch?: string;
  /** The copy is taken again when its link leads elsewhere (faz-45/02). */
  refetch?: true;
  /** The copy follows its source (D-284); such a field is always readonly. */
  live?: true;
  /** Counts or sums the records that link here (D-279); such a field is always readonly. */
  rollup?: Rollup;
  /** A copy of the record starts without it. */
  copy?: false;
  /** Previous name; makes a migration rename instead of drop + add. */
  renamed_from?: string;
  max_length?: number;
  /** What the whole text looks like (D-306), with the words that refuse another. */
  pattern?: string;
  pattern_message?: I18nText;
  /** `percent` is of decimals: 0.05 reads 5% (D-414). */
  format?: 'email' | 'phone' | 'url' | 'percent';
  /** Drawn under the value on forms and prints (D-312). */
  code?: CodeKind;
  min?: number;
  max?: number;
  /** Exclusive bounds: the value must be above gt and below lt. */
  gt?: number;
  lt?: number;
  precision?: number;
  scale?: number;
  options?: SelectOption[];
  /** Money: the record's field that holds its currency (D-248); the app's currency when absent. */
  currency_field?: string;
  to?: string;
  /** Link fields: filter on the target; `{field}` is a value of this record (D-058, D-194). */
  filter?: string;
  /** The record is a part of the linked one: closed, deleted and restored with it (D-403). */
  belongs?: true;
  /** With `belongs`, set by the loader: that record may be replaced by a corrected one. */
  revisable?: true;
  /**
   * The `parent` of a tree view (faz-22/04, set by the loader): no record may stand under itself,
   * whoever writes it (DV025).
   */
  tree?: true;
  fields?: Field[];
  accept?: string[];
  /** Attachment fields: largest file in bytes (spec `max_size`, e.g. `5MB`). */
  max_size?: number;
  multiple?: boolean;
  /** Holds personal data (faz-26/03, D-268); on a table, all its rows' fields. */
  personal?: true;
  /** App component that shows the value on forms and lists (faz-12/04b). */
  widget?: string;
  /** Values sample data takes in turn. */
  sample?: (string | number)[];
}

export interface ObjectDef {
  name: string;
  /** The package that defines it (D-125); its hooks come from that package. */
  package?: string;
  label: I18nText;
  description?: string;
  icon?: IconName;
  naming?: string;
  /** The app's time zone, here too so that a rule or a formula of a record needs only its object. */
  timezone?: string;
  title_field?: string;
  renamed_from?: string;
  /** The select that holds the currency of its amounts, and the date whose rate counts (D-248). */
  currency?: { field: string; date?: string };
  fields: Field[];
  permissions: Record<string, Permission>;
  /** Hook names per event (D-064), resolved to TypeScript exports by the server. */
  hooks?: Partial<Record<HookEvent, string[]>>;
  workflow?: Workflow;
  /** false turns record comments off (faz-15/01a); on when absent. */
  comments?: false;
  /** Records may come back on a rhythm a person sets (D-249). */
  repeat?: true;
  /** Rules between its fields (D-283). */
  checks?: CheckRule[];
  /** Rules that no other record may be there (faz-40/01b). */
  guards?: GuardRule[];
  /** Fields no two records have the same values in, together (D-306). */
  unique?: string[][];
  /** Notices from its dates (D-252). */
  reminders?: Reminder[];
  /** Emails to people outside, sent by themselves (D-277). */
  emails?: EmailRule[];
  /** How long records are kept, and what happens then (D-270). */
  keep?: Keep;
  /** Paths over links its `where` rules name (D-278). */
  linked?: Record<string, LinkedField>;
  /** Fields `q=` searches as written in the spec (faz-16/01); see `searchFields`. */
  search?: string[];
}

/** State machine on a select field (D-072); the field changes only through transitions. */
export interface Workflow {
  field: string;
  initial: string;
  final: string[];
  /** States whose records nobody changes or deletes (D-253). */
  locked?: string[];
  /** In spec order (the order of the buttons). */
  transitions: Transition[];
  amend?: AmendRule;
}

export interface Transition {
  name: string;
  label: I18nText;
  from: string[];
  to: string;
  /** Explicit list (defaults resolved by the loader). */
  roles: string[];
  if?: string;
  require?: string[];
  /** field → expression; `$user` is the acting user, `now()` the time it runs. */
  set?: Record<string, string>;
  hook?: string;
  /** Notifications sent when it runs (D-076). */
  notify?: NotifyRule[];
  /** Print view whose `send` window opens after it. */
  send?: string;
  approvals?: Approvals;
  /** Who may not run it (D-318): `created_by`, link-to-user fields and transitions, by name. */
  notBy?: string[];
}

/** How many people must agree before a transition runs, or one of each of its roles (D-254). */
export interface Approvals {
  need: number | 'each';
  /** Expression: only records where it is true; the others need nobody else. */
  if?: string;
}

/** Tells `notify` so many days before or after the day in `date` (D-252); one of the two is set. */
export interface Reminder {
  name: string;
  date: string;
  before?: number;
  after?: number;
  /** Filter that limits it to some records. */
  where?: string;
  notify: NotifyRule[];
}

/** Who may replace a record with a corrected one, and from which states (D-250). */
export interface AmendRule {
  from: string[];
  roles: string[];
}

/** `to`: a role, a link-to-user field of the object, or `$creator`; `title`: text with {field}, by language. */
export interface NotifyRule {
  to: string;
  title: I18nText;
}

/**
 * Operations a role may do; `only: own` limits read/update/delete to rows it created, `where`
 * (a filter on the record, D-195) every operation to the rows that meet it.
 */
export interface Permission {
  ops: Operation[];
  only?: 'own';
  where?: string;
}

export interface AppDef {
  name: string;
  label: I18nText;
  description?: string;
  roles: string[];
  /** What people read for a role; one without it is read from its name (D-376). */
  role_labels?: Record<string, I18nText>;
  /** Objects by the name they had before, from the server: an old address leads on (D-387). */
  renamed?: Record<string, string>;
  /** app.yaml `use` entries as written (D-125). */
  use?: string[];
  currency?: string;
  /** Other currencies records may use, without the app's own (D-248). */
  currencies?: string[];
  /** The object with the rates: fields currency, date and rate. */
  rates?: string;
  /** Whose days, months and hours the app uses; unset = UTC (D-240). */
  timezone?: string;
  /** Of its documents and reports; unset = A4 (D-360). */
  paper?: 'Letter';
  /** Declared languages, first = default (D-115). */
  languages?: string[];
  /** Company shown on print formats (D-111). */
  company?: { name: string; address?: string; logo?: string };
  /** UI theme as written in app.yaml (faz-12/01). */
  theme?: ThemeDef;
  /** Opened records stay readable without a network for this many days (faz-18/05). */
  offline?: { days: number };
  /** Days until a deleted record is removed for good; unset = never (faz-21/02a). */
  keep_deleted?: number;
  /** Scheduled hooks in spec order (D-078). */
  jobs?: JobDef[];
  /** Outgoing webhooks in name order (faz-11/02). */
  webhooks?: WebhookDef[];
  /** Forms for people without an account, in spec order (faz-21/04a). */
  forms?: PublicFormDef[];
  /** Values from outside, in spec order (D-322). */
  signals?: SignalDef[];
  /** Addresses the app adds to its API, in spec order (D-420). */
  routes?: RouteDef[];
  /** Other servers its routes may ask (D-422); never in the model of a role. */
  servers?: ServerDef[];
}

/** The newest value of each key is kept in memory; there is no table. */
export interface SignalDef {
  name: string;
  type: SignalType;
  label: I18nText;
  description?: string;
  unit?: string;
  /** Places shown of a decimal. */
  decimals?: number;
  options?: NonNullable<Field['options']>;
  /** Each key is a record of this object, for those who may read it; unset = a free text. */
  of?: string;
  read: string[];
  write: string[];
  /** Milliseconds. */
  stale_after: number;
  every: number;
  alerts?: SignalAlert[];
  sample?: SignalValue[];
}

/** Who is told of a value past its limit, or of one that no longer comes (D-340). */
export interface SignalAlert {
  /** A limit like `>80`, or `>max_temperature` of the record; of a choice or a yes/no the value; without it the alert is about silence. */
  when?: string;
  /** Milliseconds it has to last, and to be well again before it is over. */
  for: number;
  back?: number;
  /** Roles and user link fields of the record. */
  to: string[];
}

/** `/f/<name>`: anybody makes a record of `object` as `role`, from `fields` and `set`. */
export interface FormOffer {
  where?: string;
  show: string[];
}

export interface PublicFormDef {
  name: string;
  object: string;
  role: string;
  label: I18nText;
  intro?: I18nText;
  thanks?: I18nText;
  fields: string[];
  /** Needed here although the object does not need them. */
  required: string[];
  /** Names of fields on this form only. */
  labels?: Record<string, I18nText>;
  /** Link fields asked: the records on offer and the fields of them that are public (D-280). */
  offer?: Record<string, FormOffer>;
  set: Record<string, string | number | boolean | string[]>;
}

/** POSTs a signed JSON body to `url` for each event in `on`. */
export interface WebhookDef {
  name: string;
  url: string;
  /** `<object>.insert|update|delete|restore|<transition>`. */
  on: string[];
  /** Environment variable with the HMAC secret; unsigned when absent. */
  secretEnv?: string;
}

/** `/api/v1/_app/<name>`: a function of hooks/_routes.ts with what it takes and gives (D-420). */
export interface RouteDef {
  name: string;
  method: 'get' | 'post';
  /** Who may call it. */
  roles: string[];
  description?: string;
  takes: Field[];
  gives: Field[];
  /** The answer is a list of `gives`. */
  many: boolean;
  hook: string;
  /** Runs before it, outside the transaction: may ask the servers (D-422). */
  ask?: string;
  /** Milliseconds all of it may take. */
  timeout: number;
}

/** Another server the routes of the app may ask (D-422). */
export interface ServerDef {
  name: string;
  /** `${NAME}` parts here and in the headers come from the environment. */
  url: string;
  headers: Record<string, string>;
  /** Milliseconds one answer may take. */
  timeout: number;
}

/** A hook run on a cron schedule (UTC), once per tenant. */
export interface JobDef {
  name: string;
  label: I18nText;
  cron: string;
  hook: string;
  tenant: 'each';
}

export interface SpecModel {
  specVersion: 0;
  app: AppDef;
  objects: ObjectDef[];
  /** Configured object views (views/*.yaml); absent = D-043 defaults only. */
  views?: ViewDef[];
  menu?: MenuGroup[];
  /** Objects the menu leaves out (views/_app.yaml `hidden`); not a permission. */
  hidden?: string[];
  pages?: PageDef[];
  /** Packages the app uses (D-125), as resolved from app.yaml `use`. */
  packages?: { name: string; version: string }[];
  /** App components (components/<name>.ts, faz-12/04a): declared props, data, a view. */
  components?: {
    name: string;
    props: Record<string, PropSpec>;
    data: boolean;
    view: boolean;
    /** The field types it edits (D-324). */
    edits?: string[];
    /** The objects it changes, or its props that name one (D-417). */
    writes?: string[];
    /** The routes of the app it asks (D-421). */
    calls?: string[];
  }[];
}

/** Common keys of a view of one object (views/<object>.yaml, D-052). */
interface ViewBase {
  object: string;
  name: string;
  label: I18nText;
  /** Who gets to see it; undefined: everyone who may read the object. It hides no data (D-350). */
  roles?: string[];
}

/** What a record's card says (D-316); the title of the record where none is named. */
export interface CardsDef {
  title?: string;
  /** Its badge: a select field, the workflow's unless it says otherwise. */
  status?: string;
  number?: string;
  /** A bar: `value` of `of`, a field or a number. */
  fill?: { value: string; of: string | number };
  /** Whose picture stands on it, `bike.photo` too; the first one of the record otherwise (D-337). */
  picture?: string;
  show: string[];
}

/** Where the rows of an `attention` block come from (D-317). */
export type AttentionSource = { object: string; why?: I18nText } & (
  | {
      kind: 'records';
      filter: string;
      why: I18nText;
      sort?: string;
      show: string[];
      tone: 'warning' | 'danger';
    }
  /** What a watched report found past its limit. */
  | { kind: 'report'; view: string }
  /** What waits for the reader's approval. */
  | { kind: 'approvals'; tone: 'warning' | 'danger' }
);

export interface ListViewDef extends ViewBase {
  type: 'list';
  columns?: string[];
  /** Query-language sort, e.g. `-order_date,record_name`. */
  sort?: string;
  /** Query-language filter, e.g. `status[ne]=cancelled`. */
  filter?: string;
  page_size?: number;
  /** The list stands in groups: `status`, `course.kind`, `-starts_at:month` (faz-29/03c). */
  group_by?: string;
  /** Columns whose sum over all records of the filter is shown, also for each group (D-305). */
  totals?: string[];
  /** The select field whose values are counted above the list (faz-32/01). */
  strip?: string;
  /** It opens as cards; a person can turn it into a table (D-316). */
  cards?: CardsDef;
  /** Its cells can be written into, where the person may (D-304). */
  edit?: boolean;
  /** What the numbers of a column mean, by its field (D-299). */
  marks?: Record<string, Marks>;
}

export interface FormSection {
  kind: 'section' | 'tab';
  label?: I18nText;
  columns: 1 | 2 | 3;
  fields: string[];
}

/** Conditions in the query language over the record's own fields. */
export interface FieldRule {
  show_if?: string;
  require_if?: string;
}

export interface RelatedList {
  object: string;
  /** Link field in `object` that points at the form's record. */
  link_field: string;
  /** Link field of the form's object: list the records with the same link instead (D-194). */
  match?: string;
  columns?: string[];
  sort?: string;
}

export interface FormViewDef extends ViewBase {
  type: 'form';
  layout?: FormSection[];
  rules?: Record<string, FieldRule>;
  related?: RelatedList[];
  code?: CodeKind;
}

export interface KanbanViewDef extends ViewBase {
  type: 'kanban';
  group_by: string;
  /** A select field whose value marks the cards with a color and its label. */
  color_by?: string;
  card?: string[];
  filter?: string;
  /** Work-in-progress limit per option value. */
  limits?: Record<string, number>;
}

export interface CalendarViewDef extends ViewBase {
  type: 'calendar';
  date_field: string;
  end_field?: string;
  /** Select or link field: the columns of a day. */
  group_by?: string;
  color_by?: string;
  /** What an entry says, in this order, in place of the record's title. */
  show?: string[];
  filter?: string;
}

/** Records from a start to an end on one time line (faz-22/05). */
export interface GanttViewDef extends ViewBase {
  type: 'gantt';
  start: string;
  end: string;
  /** Select or link field. */
  group_by?: string;
  color_by?: string;
  filter?: string;
}

export interface MasterDetailViewDef extends ViewBase {
  type: 'master_detail';
  columns?: string[];
  sort?: string;
  filter?: string;
}

/** Records under each other, by a link of the object to itself (faz-22/04). */
export interface TreeViewDef extends ViewBase {
  type: 'tree';
  /** The link to the record above; see `Field.tree`. */
  parent: string;
  columns?: string[];
  sort?: string;
  filter?: string;
}

/** A report group: a field, dates truncated to a unit. */
export interface ReportGroup {
  /** A field, `<table>.<field>`, `a|-b`, or a field of a linked record (`session.course.name`). */
  field: string;
  by?: DateUnit | DatePart;
  /** The order of a select over a link, for `sort`. */
  options?: string[];
}

/** A report measure: `count` or `sum|avg|min|max:<field>`, conditions, or `share where …`; an optional label. */
export interface ReportMeasure {
  measure: Measure;
  label?: I18nText;
  /** From 1 January up to the row's month or quarter (D-296). */
  running?: true;
  /** Beside it the same days a year before, and the change in percent. */
  before?: 'year';
  /** Limits that say what its value means in a row, and a bar (D-298). */
  marks?: Marks;
  /** Who is told when a row passes its warning or danger limit (D-310). */
  watch?: Watch;
}

/** Grouped counts and sums computed in the database (D-108). */
export interface ReportViewDef extends ViewBase {
  type: 'report';
  filter?: string;
  group_by: ReportGroup[];
  measures: ReportMeasure[];
  /** The group that goes across, one column per value (D-295): its `field`, with `:unit` when two groups read one date. */
  columns?: string;
  /** A group field or a measure (`sum:grand_total`), `-` for descending; default: groups. */
  sort?: string;
  /** Adds a total row (the measures over every row of the report). */
  totals: boolean;
  /** Below the table on paper, as on a print; and lines to sign on, side by side (D-360). */
  footer?: I18nText;
  sign?: I18nText[];
  chart?: 'bar' | 'line' | 'donut' | 'heat' | 'funnel' | 'scatter';
  /** Of a funnel: its states in order; all but the bad ends when left out. */
  steps?: string[];
  /** Of a scatter chart: two number fields of the record. */
  x?: string;
  y?: string;
}

/** A record laid out for printing (D-111); empty lists fall back to the default format. */
export interface PrintViewDef extends ViewBase {
  type: 'print';
  /** Document title (default: the object label). */
  title?: I18nText;
  /** Key fields beside the title. */
  header: string[];
  sections: { label?: I18nText; fields: string[] }[];
  /** Child tables with their printed columns, in order. */
  tables: { field: string; columns: string[] }[];
  /** Fields in the totals block under the tables. */
  totals: string[];
  footer?: I18nText;
  /** Of the record: `qr` is its address, `code128` its number (D-312). */
  code?: CodeKind;
  /** States in which every page says DRAFT (D-318). */
  draft?: string[];
  /** Records that say it too, whatever their state (D-336). */
  draft_where?: string;
  /** A label of this size, or a sheet of labels (D-319); neither: pages of A4 or Letter. */
  paper?: PaperSize;
  sheet?: SheetDef;
  /** Sending it to somebody outside by email, from the record (faz-25/05). */
  send?: SendDef;
}

export interface SendDef {
  /** Where the addresses come from: `email`, or `supplier.email` through a link. */
  to: string[];
  /** Templates: `{field}`, `{link.field}`, `{company.name}`. */
  subject?: I18nText;
  text?: I18nText;
}

export type ViewDef =
  | ListViewDef
  | FormViewDef
  | KanbanViewDef
  | CalendarViewDef
  | MasterDetailViewDef
  | TreeViewDef
  | GanttViewDef
  | ReportViewDef
  | PrintViewDef;
export type ViewType = ViewDef['type'];

/** A menu group; items are object names or `page:<name>`. */
export interface MenuGroup {
  label?: I18nText;
  items: string[];
  /** Who sees the group (faz-20/03); absent: everyone. The items' own rights still count. */
  roles?: string[];
}

export type DateUnit = 'day' | 'week' | 'month' | 'quarter' | 'year';
/** Parts of a date that come again: Monday is `1`, nine in the morning `09` (D-320). */
export type DatePart = 'weekday' | 'hour';

/** `count`, or `sum|avg|min|max:<field>`. */
export type Measure = string;

export type { PropSpec, PropType } from './components.js';
import type { PropSpec } from './components.js';

export type ImageFit = 'cover' | 'contain';
export type ImageHeight = 'small' | 'medium' | 'large';

interface BlockBase {
  /** Grid cells out of the page's (or section's) columns on wide screens (faz-12/02). */
  span: number;
  /** Cells out of 2 on tablets; phones stack every block. */
  spanMd: number;
  /** false: no card frame (kpi, chart and list blocks have one by default). */
  card?: boolean;
  /** No span written: numbers may share out a row they do not fill. */
  grow?: true;
  label?: I18nText;
}

export type Block =
  | (BlockBase & { kind: 'text'; text: I18nText })
  | (BlockBase & {
      kind: 'kpi';
      object: string;
      measure: Measure;
      filter?: string;
      /** With `period`: the value of the current period, compared to the previous one. */
      date?: string;
      period?: DateUnit;
      /** From the start of the year (D-296); then without `period` too. */
      running?: true;
      /** Compared to the same days a year before, not to the period before. */
      before?: 'year';
      /** The good direction of the change; without it the change has no color. */
      better?: 'up' | 'down';
    })
  | (BlockBase & {
      kind: 'chart';
      object: string;
      chart: 'bar' | 'hbar' | 'line' | 'donut' | 'heat' | 'funnel' | 'scatter';
      /** Of a funnel the field of the workflow; of a scatter chart ''. */
      group: string;
      /** Groups a date field by this unit. */
      by?: DateUnit | DatePart;
      /**
       * What each bar, or the area under the line, is made of (D-307); of `heat` the group that
       * goes across, dates as `<field>:<unit>` (D-320).
       */
      stack?: string;
      /** States of a funnel in their order (D-321). */
      steps?: string[];
      /** The two numbers of a scatter chart (D-321). */
      x?: string;
      y?: string;
      /** The same parts side by side (D-309). */
      beside?: string;
      /** The first groups by size, the others together: lying bars only. */
      limit?: number;
      measure: Measure;
      filter?: string;
      /** A line by month or quarter (D-296): each adds to the ones before in its year. */
      running?: true;
      /** A second line: the same months a year before. */
      before?: 'year';
      /** Of bars that are not made of parts (D-349). */
      marks?: Marks;
    })
  /** `kpi` or `chart` with `signal` (D-322): what a value from outside is now. */
  | (BlockBase & {
      kind: 'signal';
      show: 'number' | 'bar' | 'hbar' | 'line';
      signal: string;
      /** What its keys are records of (`of`). */
      object?: string;
      /** One of them; or the first that meets `filter`, of bars all of them. */
      key?: string;
      filter?: string;
      limit?: number;
      marks?: Marks;
    })
  | (BlockBase & {
      kind: 'list';
      object: string;
      view?: string;
      filter?: string;
      sort?: string;
      limit?: number;
    })
  | (BlockBase & { kind: 'links'; links: { label: I18nText; to: string }[] })
  | (BlockBase & {
      kind: 'timeline';
      object: string;
      date: string;
      fields?: string[];
      filter?: string;
      limit?: number;
    })
  | (BlockBase & { kind: 'activity'; object: string; limit?: number })
  | (BlockBase & {
      kind: 'progress';
      object: string;
      measure: Measure;
      filter?: string;
      /** A number, or a measure of the same object (with `goalFilter`). */
      goal: number | Measure;
      goalFilter?: string;
    })
  | (BlockBase & {
      kind: 'compare';
      object: string;
      measure: Measure;
      filter?: string;
      date: string;
      period: DateUnit;
      group?: string;
      better?: 'up' | 'down';
    })
  | (BlockBase & { kind: 'status'; object: string; field: string; filter?: string })
  | (BlockBase & { kind: 'attention'; from: AttentionSource[]; limit: number })
  | (BlockBase & {
      kind: 'image';
      fit: ImageFit;
      height: ImageHeight;
      /** An image under assets/, or `field` of the newest `object` record with a file. */
      src?: string;
      object?: string;
      field?: string;
      filter?: string;
      alt?: I18nText;
      to?: string;
    })
  | (BlockBase & {
      kind: 'gallery';
      fit: ImageFit;
      height: ImageHeight;
      images?: { src: string; alt?: I18nText; to?: string }[];
      object?: string;
      field?: string;
      filter?: string;
      limit?: number;
    })
  | (BlockBase & {
      kind: 'record';
      object: string;
      id?: string;
      filter?: string;
      sort?: string;
      mine?: true;
      fields?: string[];
      /** A quick-entry form that creates a record. */
      form?: true;
      history?: number;
    })
  | (BlockBase & {
      kind: 'component';
      /** components/<name>.ts of the app. */
      name: string;
      props: Record<string, unknown>;
    })
  | (BlockBase & {
      kind: 'section';
      description?: I18nText;
      columns: number;
      collapsible?: boolean;
      collapsed?: boolean;
      blocks: Block[];
    })
  | (BlockBase & { kind: 'tabs'; tabs: { label: I18nText; blocks: Block[] }[] });

/** An app page (views/_app.yaml `pages`), at `/p/<name>`. */
export interface PageDef {
  name: string;
  type: 'dashboard' | 'page' | 'component';
  /** One component, its only block, over the whole page or window (D-418). */
  full?: 'page' | 'window';
  label: I18nText;
  icon?: IconName;
  /** Who sees the page (faz-20/03); absent: everyone. */
  roles?: string[];
  /** Grid columns on wide screens, 1..4 (faz-12/02). */
  columns: number;
  header?: PageHeader;
  filters?: PageFilter[];
  blocks: Block[];
}

/** A choice at the top of a page that narrows its blocks (faz-30/02a). */
export interface PageFilter {
  name: string;
  /** By the fields it reads: dates; a select or yes/no; a link, or `id` of the object itself. */
  kind: 'period' | 'choice' | 'link' | 'value';
  /** Default: the label of the first field. */
  label?: I18nText;
  /** The field it reads, by object; blocks over other objects do not follow. */
  on: Record<string, string>;
  /** Used while the address names none: a period, an option, `true`, `$user`. */
  default?: string;
  /** The object a link leads to, or `user`. */
  to?: string;
}

/** Page header (faz-12/02): subtitle, cover image or accent band, action buttons. */
export interface PageHeader {
  subtitle?: I18nText;
  cover?: string;
  band?: boolean;
  actions?: { label: I18nText; to: string }[];
}
