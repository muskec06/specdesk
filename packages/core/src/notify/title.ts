// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The titles an app gives its notices (faz-38/05a, D-370). A notice keeps the text as the spec has
 * it, in each language, with the values it names: the screen and the email put it in words for who
 * reads it. `title` is the same in the first language of the app, for who asks without a screen.
 */
import {
  decText,
  namedField,
  placesOf,
  toDec,
  type I18nText,
  type ObjectDef,
} from '@specdesk/spec';

/** What a title is made of; kept with the notice. */
export interface TitleWords {
  text: I18nText;
  /** Values of the fields it names, and the currency of their amounts. */
  values: Record<string, unknown>;
  /** Titles of the records those fields link to. */
  linked?: Record<string, string>;
}

/** A long text says its beginning: a title is one line, kept once for each reader. */
const LONGEST = 200;
const short = <T>(v: T): T | string =>
  typeof v === 'string' && v.length > LONGEST ? `${v.slice(0, LONGEST - 1)}…` : v;

const PLACE = /\{([^}]*)\}/g;

/** The fields a title names, in whichever language. */
export const titleRefs = (text: I18nText): string[] => [
  ...new Set(Object.values(text).flatMap((x) => [...x.matchAll(PLACE)].map((m) => m[1]!))),
];

export const inLang = (text: I18nText, lang: string): string =>
  text[lang] ?? text['en'] ?? Object.values(text)[0] ?? '';

/** The words of a rule's title for one record. */
export function titleWords(
  text: I18nText,
  doc: Record<string, unknown>,
  def: ObjectDef,
  linked: Record<string, string> = {},
  /** The linked records a name leads to, as the reader may see them, by the link. */
  far: Record<string, Record<string, unknown>> = {},
  objects: readonly ObjectDef[] = [],
): TitleWords {
  const values: Record<string, unknown> = {};
  for (const name of titleRefs(text)) {
    const there = namedField(objects, def, name);
    if (there?.link) {
      const { link, field } = there;
      const doc2 = far[link.name] ?? {};
      // The id stays beside it: who may not open that record any more reads nothing of it.
      values[link.name] = doc[link.name] ?? null;
      values[name] = short(doc2[field.name] ?? null);
      if (field.currency_field !== undefined)
        values[`${link.name}.${field.currency_field}`] = doc2[field.currency_field] ?? null;
      continue;
    }
    values[name] = short(doc[name] ?? null);
    const currency = def.fields.find((f) => f.name === name)?.currency_field;
    if (currency !== undefined) values[currency] = doc[currency] ?? null;
  }
  const titles = Object.entries(linked).map(([k, v]) => [k, short(v)] as const);
  return { text, values, ...(titles.length ? { linked: Object.fromEntries(titles) } : {}) };
}

/** A title in one language without a screen: labels and titles, numbers at their places. */
export function plainTitle(
  w: TitleWords,
  def: ObjectDef | undefined,
  lang = 'en',
  objects: readonly ObjectDef[] = [],
): string {
  return inLang(w.text, lang).replace(PLACE, (whole, name: string) => {
    if (!Object.hasOwn(w.values, name)) return whole;
    const v = w.values[name];
    if (v === null || v === undefined) return '';
    const f = namedField(objects, def, name)?.field;
    if (f?.type === 'link') return w.linked?.[name] ?? '';
    if (f?.options)
      return [v]
        .flat()
        .map((x) => {
          const o = f.options!.find((y) => y.value === x);
          return o ? inLang(o.label, lang) : String(x);
        })
        .join(', ');
    const places = f ? placesOf(f) : undefined;
    const d = places === undefined ? undefined : toDec(v);
    return d ? decText(d, places) : String(v);
  });
}

/** What a hook says: one text, or one for each language; braces in it are its own. */
export function saidTitle(
  title: string | I18nText,
  lang = 'en',
): { title: string; words?: TitleWords } {
  return typeof title === 'string'
    ? { title }
    : { title: inLang(title, lang), words: { text: { ...title }, values: {} } };
}
