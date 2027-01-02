// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * App components (faz-12/04a). An app's components/<name>.ts module is registered here by
 * name: the CLI imports it for the text form, the served UI from its bundle (faz-12/04c).
 * Their text form reads records only through `data(props)`, a list query the user must be
 * allowed to read; components never get the data source itself. Their
 * views read and change records with the hooks of app/view-records.ts (D-417).
 */
import type { Field, I18nText, ObjectDef, RouteDef } from '@specdesk/spec/browser';
import { label, type Lang } from '../i18n.js';
import { formatValue, type FormatOptions } from './format.js';
import type { Watched } from './signals.js';
import type { DocLike } from './source.js';
import { tonesOf, type StateTone } from './workflow.js';

/** What a signal says of one key (D-332). */
export interface SignalNow {
  signal: string;
  /** With `of` the id of the record, else what the source named it. */
  key: string;
  value: string | number | boolean;
  /** The value as the UI shows it, with its unit. */
  text: string;
  /** When it was so, in UTC. */
  at: string;
  /** Milliseconds since then. */
  age: number;
  /** Older than the signal's `stale_after`: the source fell silent. */
  stale: boolean;
}

/** The records a component asked for with `data(props)`, the values it asked for with `signals`. */
export interface ComponentData {
  rows: DocLike[];
  total: number;
  /** What `also` of `data(props)` asked for, by its names; empty for who may not read it. */
  also: Record<string, { rows: DocLike[]; total: number }>;
  /** As they were when the page was loaded; a view follows them with `useSignal`. */
  signals: SignalNow[];
  /** What the routes in `asks` gave, by their names; none of one the reader may not call. */
  answers: Record<string, unknown>;
}

/** Helpers a component gets beside its props and data. */
export interface ComponentContext {
  lang: Lang;
  /** The object `data(props)` read, if any. */
  object?: ObjectDef;
  /** Text of a spec label in the user's language. */
  label(text: I18nText | undefined): string;
  /**
   * A field value of `object` as the UI shows it (select labels, money, dates). An amount in the
   * currency of its record needs the `record`, or it has no sign.
   */
  format(field: string, value: unknown, record?: object): string;
  /** Meaning of a select value's color; none when the options are plain categories. */
  tone(field: string, value: unknown): StateTone | undefined;
  /**
   * The address of a record (`href('machine', id)`), of a list, with a filter if wanted
   * (`href('machine?hall=north')`), or of a page (`href('page:home')`). Undefined where this
   * reader cannot open it: `Link` then shows its text alone.
   */
  href(to: string, id?: string): string | undefined;
  /** The same helpers for another object: `ctx.of('stay').format('status', r.status)`. */
  of(object: string): ComponentContext;
  /** The same for what a route gives: `ctx.ofRoute('free_rooms').format('price', r.price)`. */
  ofRoute(route: string): ComponentContext;
}

/** A list query: `status[ne]=done&sort=-created_at&limit=20`. */
export interface Asked {
  object: string;
  query?: string;
}

/** What components/<name>.ts exports. */
export interface ComponentModule<P = Record<string, unknown>> {
  /** Declared props: name → 'string' | 'number' | 'boolean' | 'object' | 'string[]', '?' = optional. */
  props: Readonly<Record<string, string>>;
  /** As a field widget: the field types it also edits, e.g. ['text'] (D-324). */
  edits?: readonly string[];
  /** The objects its view changes, each by its name or by a prop that names it (D-417). */
  writes?: readonly string[];
  /** The routes of the app it asks and calls (D-421). */
  calls?: readonly string[];
  /**
   * The records to read: a list query on one object, and on others in `also`. Who may not read
   * `object` does not see the component.
   */
  data?(props: P): (Asked & { also?: Readonly<Record<string, Asked>> }) | undefined;
  /** The signals to read, each whole or one key of it; `data` has the records already. */
  signals?(props: P, data: ComponentData): readonly Watched[];
  /** Routes with `method: get` to ask, by name, and what to send each: `{ free_rooms: { from } }`. */
  asks?(props: P): Readonly<Record<string, object>> | undefined;
  /** The text form (`render --text`, D-059): plain lines, no markup. */
  text(props: P, data: ComponentData, ctx: ComponentContext): string;
}

const modules = new Map<string, ComponentModule>();

/** Registers an app component module under its file name. */
export function registerComponent<P>(name: string, mod: ComponentModule<P>): void {
  modules.set(name, mod as unknown as ComponentModule);
}

export function componentModule(name: string): ComponentModule | undefined {
  return modules.get(name);
}

/** Forgets every registered component (tests, a reloaded app). */
export function clearComponents(): void {
  modules.clear();
}

/** What a route takes or gives, for what reads the fields of an object. */
export const asObject = (r: RouteDef, side: 'takes' | 'gives'): ObjectDef => ({
  name: r.name,
  label: {},
  fields: r[side],
  permissions: {},
});

/** A route, where one of these roles may call it: that one may not is no mistake of the view. */
export const routeFor = (
  routes: readonly RouteDef[] | undefined,
  name: string,
  roles: readonly string[] | undefined,
): RouteDef | undefined =>
  routes?.find((r) => r.name === name && r.roles.some((x) => roles?.includes(x)));

/** What a view sends a route: a filter of the page with the name of a value fills what it leaves out. */
export function sent(
  route: RouteDef,
  takes: object,
  chosen: Readonly<Record<string, string>>,
): Record<string, unknown> {
  const own = Object.entries(takes).filter(([, v]) => v !== undefined);
  const page = Object.entries(chosen).filter(([k]) => route.takes.some((f) => f.name === k));
  return { ...Object.fromEntries(page), ...Object.fromEntries(own) };
}

/** Context helpers for components reading `def` (none for a component without data). */
export function contextOf(
  def: ObjectDef | undefined,
  fmt: FormatOptions,
  own?: object,
  all: readonly ObjectDef[] = [],
  routes: readonly RouteDef[] = [],
): ComponentContext {
  const other = (d: ObjectDef | undefined) => contextOf(d, fmt, undefined, all, routes);
  return {
    of: (object) => other(all.find((d) => d.name === object)),
    ofRoute: (route) => {
      const r = routes.find((x) => x.name === route);
      return other(r && asObject(r, 'gives'));
    },
    lang: fmt.lang,
    ...(def ? { object: def } : {}),
    tone: (field, value) => (def ? tonesOf(def, field)?.[String(value)] : undefined),
    label: (text) => (text ? label(text, fmt.lang) : ''),
    href: (to, id) => fmt.href?.(to, id),
    format: (field, value, record = own) => {
      const f = def?.fields.find((x) => x.name === field);
      if (f) return formatValue(f, value, fmt, record);
      return value === null || value === undefined ? '' : String(value);
    },
  };
}

/** Props a field widget gets (faz-12/04b). */
export interface WidgetProps extends Record<string, unknown> {
  value: unknown;
  field: string;
  /** The record as saved; where the field is edited, with what is typed so far. */
  record: DocLike | undefined;
  /** Only shown: in lists, for a field the user may not change. */
  readonly: boolean;
  /** Where the field is edited: takes the new value, null for none. */
  onChange?(value: unknown): void;
  /** What is wrong with the value, in the user's language; the form shows it below. */
  error?: string;
  /** For the element that takes the value: the form's label points at it. */
  id?: string;
  label?: string;
  required?: boolean;
  /** Id of the shown error, for `aria-describedby`. */
  describedBy?: string;
}

/** Whether the field's widget also edits it; false while its code is not loaded. */
export const widgetEdits = (f: Field): boolean =>
  f.widget !== undefined && (modules.get(f.widget)?.edits?.includes(f.type) ?? false);

export const NO_DATA: ComponentData = { rows: [], total: 0, also: {}, signals: [], answers: {} };

/**
 * The text of a field through its widget component, when the field has one and its module
 * is registered; undefined otherwise (the caller formats the value itself).
 */
export function widgetText(
  def: ObjectDef,
  f: Field,
  value: unknown,
  record: DocLike | undefined,
  fmt: FormatOptions,
): string | undefined {
  const mod = f.widget ? modules.get(f.widget) : undefined;
  if (!mod) return undefined;
  const props: WidgetProps = { value, field: f.name, record, readonly: true };
  return mod.text(props, NO_DATA, contextOf(def, fmt, record));
}
