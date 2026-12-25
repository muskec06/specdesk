// SPDX-License-Identifier: AGPL-3.0-or-later
/** Objects proposed from sheets, as people look through them before they are written (faz-25/03b). */
import type { FieldType } from '@specdesk/spec/browser';
import { nameFrom } from './object-editor.js';

export interface SheetField {
  name: string;
  /** The header of its column, until people change it. */
  label: string;
  type: FieldType;
  required?: true;
  unique?: true;
  format?: 'email' | 'url';
  to?: string;
  options?: { value: string; label: string }[];
  scale?: number;
}

/** What `/_studio/objects` writes. */
export interface SheetSpec {
  name: string;
  label: string;
  title_field?: string;
  fields: SheetField[];
}

/** What `/_studio/propose` answers for each sheet with rows. */
export interface SheetObject extends SheetSpec {
  left: { header: string; why: string }[];
  rows: number;
  /** Position in the files sent. */
  file: number;
  sheet?: string;
}

export interface DraftField extends SheetField {
  header: string;
  /** What was proposed: its types to choose from start there. */
  proposed: SheetField;
  on: boolean;
}

export interface DraftObject extends Omit<SheetObject, 'fields'> {
  on: boolean;
  fields: DraftField[];
}

/** `x` without some of its keys. */
export const omit = <T extends object, K extends keyof T>(x: T, ...keys: K[]): Omit<T, K> =>
  Object.fromEntries(Object.entries(x).filter(([k]) => !keys.includes(k as K))) as Omit<T, K>;

export const draftObjects = (found: readonly SheetObject[]): DraftObject[] =>
  found.map((o) => ({
    ...o,
    on: true,
    fields: o.fields.map((f) => ({ ...f, header: f.label, proposed: f, on: true })),
  }));

/** Types that hold every cell of the column as well. */
const WIDER: Partial<Record<FieldType, FieldType[]>> = {
  text: ['longtext'],
  int: ['decimal', 'money', 'text'],
  decimal: ['money', 'text'],
  money: ['decimal', 'text'],
};
export const typesFor = (f: DraftField): FieldType[] => [
  f.proposed.type,
  ...(WIDER[f.proposed.type] ?? (f.proposed.type === 'longtext' ? [] : ['text' as const])),
];

/** The field with another of its types; the proposed one brings its settings back. */
export function withType(f: DraftField, type: FieldType): DraftField {
  const { name, label, header, proposed, on, required } = f;
  const of = type === proposed.type ? proposed : { type };
  const rest = omit({ ...of, name, label, header, proposed, on } as DraftField, 'required');
  return { ...rest, ...(required ? { required } : {}) };
}

/** Whether anything of an object is written. */
export const isTaken = (o: DraftObject): boolean => o.on && o.fields.some((f) => f.on);

/** The name an object gets; its proposed one while its label is unchanged. */
const nameOf = (o: DraftObject, found: string): string =>
  o.label === found ? o.name : nameFrom(o.label);

/** What is written: without what was left out, links to an object left out as text. */
export function sheetSpecs(
  drafts: readonly DraftObject[],
  proposed: readonly SheetObject[],
): SheetSpec[] {
  const names = new Map(
    drafts.map((o, i) => [o.name, isTaken(o) ? nameOf(o, proposed[i]!.label) : undefined]),
  );
  return drafts.filter(isTaken).map((o) => {
    const fields = o.fields
      .filter((f) => f.on)
      .map((f) => {
        const gone = f.to !== undefined && names.has(f.to) && !names.get(f.to);
        const x = omit(gone ? withType(f, 'text') : f, 'header', 'proposed', 'on');
        return { ...x, ...(x.to ? { to: names.get(x.to) ?? x.to } : {}) };
      });
    const texts = fields.filter((f) => f.type === 'text');
    const title = texts.find((f) => f.name === o.title_field) ?? texts[0];
    return {
      name: names.get(o.name)!,
      label: o.label.trim(),
      ...(title ? { title_field: title.name } : {}),
      fields,
    };
  });
}

/** Column → field for the import of its rows; what was left out stays out. */
export const sheetColumns = (o: DraftObject): Record<string, string | null> =>
  Object.fromEntries([
    ...o.left.map((l) => [l.header, null] as const),
    ...o.fields.map((f) => [f.header, f.on ? f.name : null] as const),
  ]);
