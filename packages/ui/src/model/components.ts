// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * App components (faz-12/04a). An app's components/<name>.ts module is registered here by
 * name: the CLI imports it for the text form, the served UI from its bundle (faz-12/04c).
 * Components read records only through `data(props)`, a list query the user must be
 * allowed to read; they never get the data source itself.
 */
import type { Field, I18nText, ObjectDef } from '@specdesk/spec/browser';
import { label, type Lang } from '../i18n.js';
import { formatValue, type FormatOptions } from './format.js';
import type { DocLike } from './source.js';
import { tonesOf, type StateTone } from './workflow.js';

/** The records a component asked for with `data(props)`. */
export interface ComponentData {
  rows: DocLike[];
  total: number;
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
}

/** What components/<name>.ts exports. */
export interface ComponentModule<P = Record<string, unknown>> {
  /** Declared props: name → 'string' | 'number' | 'boolean' | 'object' | 'string[]', '?' = optional. */
  props: Readonly<Record<string, string>>;
  /** The records to read: a list query on one object. */
  /** As a field widget: the field types it also edits, e.g. ['text'] (D-324). */
  edits?: readonly string[];
  data?(props: P): { object: string; query?: string } | undefined;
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

/** Context helpers for components reading `def` (none for a component without data). */
export function contextOf(
  def: ObjectDef | undefined,
  fmt: FormatOptions,
  own?: object,
): ComponentContext {
  return {
    lang: fmt.lang,
    ...(def ? { object: def } : {}),
    tone: (field, value) => (def ? tonesOf(def, field)?.[String(value)] : undefined),
    label: (text) => (text ? label(text, fmt.lang) : ''),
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

const NO_DATA: ComponentData = { rows: [], total: 0 };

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
