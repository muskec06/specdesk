// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * App components (faz-12/04a). An app's components/<name>.ts module is registered here by
 * name: the CLI imports it for the text form, the served UI from its bundle (faz-12/04c).
 * Components read records only through `data(props)`, a list query the user must be
 * allowed to read; they never get the data source itself.
 */
import type { I18nText, ObjectDef } from '@specdesk/spec/browser';
import type { Lang } from '../i18n.js';
import type { DocLike } from './source.js';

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
  /** A field value of `object` as the UI shows it (select labels, money, dates). */
  format(field: string, value: unknown): string;
}

/** What components/<name>.ts exports. */
export interface ComponentModule<P = Record<string, unknown>> {
  /** Declared props: name → 'string' | 'number' | 'boolean' | 'object' | 'string[]', '?' = optional. */
  props: Readonly<Record<string, string>>;
  /** The records to read: a list query on one object. */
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
