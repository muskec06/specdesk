// SPDX-License-Identifier: AGPL-3.0-or-later
/** Records as cards (faz-32/02, D-316): what the `cards` of a list say of each record. */
import type { CardsDef, Field, FileRef, ObjectDef, SpecModel } from '@specdesk/spec/browser';
import { t } from '../i18n-more.js';
import { label, type Lang } from '../i18n.js';
import { recordTitle } from './format.js';
import type { DocLike } from './source.js';
import { cellOf, fieldAt, fmtOf, objectDef, type Cell, type ViewOptions } from './views.js';
import type { ListViewModel } from './list-view.js';

export interface CardValue extends Cell {
  field: string;
  label: string;
}

export interface RecordCard {
  title: string;
  status?: CardValue;
  number?: CardValue;
  /** `8 of 12 (67%)`; the percent is over 100 when it is too much. */
  fill?: { label: string; text: string; percent: number };
  /** The values below, without the empty ones. */
  show: CardValue[];
  /** The first picture of the object's attachment field, or of the field named for it. */
  image?: {
    object: string;
    id: string;
    field: string;
    file: Pick<FileRef, 'id' | 'size'>;
    multiple: boolean;
  };
}

/** The fields a card reads besides the columns. */
export const cardFields = (c: CardsDef): string[] => [
  ...[c.title, c.status, c.number, c.fill?.value, c.picture].flatMap((f) => f ?? []),
  ...(typeof c.fill?.of === 'string' ? [c.fill.of] : []),
  ...c.show,
];

const TILE_TYPES = /^image\/(png|jpe?g|gif|webp|avif)$/;

/** The list with a card beside the cells of each row. */
export function withCards(
  vm: ListViewModel,
  model: SpecModel,
  c: CardsDef,
  docs: readonly DocLike[],
  o: ViewOptions,
  titles: Map<string, string>,
): ListViewModel {
  const def = objectDef(model, vm.object);
  const fmt = fmtOf(model, o, titles);
  const field = (name: string) => fieldAt(model, def, name, o.lang);
  const column = new Map(vm.columns.map((x, i) => [x.field, i]));
  return {
    ...vm,
    rows: vm.rows.map((r, i) => {
      const d = docs[i]!;
      const card = recordCard(def, c, d, {
        lang: o.lang,
        title: recordTitle(def, d),
        field,
        cell: (f, v) => cellOf(def, f, v, fmt, d),
      });
      // What a number means stands on its column (D-299).
      for (const x of [card.number, ...card.show]) {
        const mark = x && r.cells[column.get(x.field) ?? -1]?.mark;
        if (mark) x.mark = mark;
      }
      return { ...r, card };
    }),
  };
}

function recordCard(
  def: ObjectDef,
  c: CardsDef,
  doc: Record<string, unknown>,
  o: {
    lang: Lang;
    title: string;
    field: (name: string) => Field;
    cell: (f: Field, v: unknown) => Cell;
  },
): RecordCard {
  const value = (name: string): CardValue => {
    const f = o.field(name);
    return { ...o.cell(f, doc[name]), field: name, label: label(f.label, o.lang) };
  };
  const number = (v: unknown) => (v === null || v === undefined || v === '' ? NaN : Number(v));
  const out: RecordCard = {
    title: (c.title && value(c.title).text) || o.title,
    show: c.show.map(value).filter((x) => x.text),
  };
  if (c.status) out.status = value(c.status);
  if (c.number) {
    const n = value(c.number);
    if (n.text) out.number = n;
  }
  if (c.fill) {
    const part = value(c.fill.value);
    const whole = typeof c.fill.of === 'number' ? c.fill.of : number(doc[c.fill.of]);
    // Of nothing there is no share.
    if (whole > 0 && !Number.isNaN(number(part.value))) {
      const percent = Math.round((100 * number(part.value)) / whole);
      const goal = o.cell(
        o.field(typeof c.fill.of === 'number' ? c.fill.value : c.fill.of),
        typeof c.fill.of === 'number' ? c.fill.of : doc[c.fill.of],
      ).text;
      out.fill = {
        label: part.label,
        text: `${part.text} ${t('dash.ofGoal', o.lang, { goal, percent })}`,
        percent,
      };
    }
  }
  const own = def.fields.find((f) => f.type === 'attachment' && !f.hidden)?.name;
  const at = c.picture ?? own;
  if (at) {
    // Of a linked record the reader may not see there is no value, so no picture and no word of it.
    const v = doc[at];
    const [link, far] = at.split('.') as [string, string?];
    const object = far ? def.fields.find((f) => f.name === link)!.to! : def.name;
    const picture = (Array.isArray(v) ? v : [v]).find((x: { type?: string } | null | undefined) =>
      TILE_TYPES.test(x?.type ?? ''),
    ) as FileRef | undefined;
    if (picture)
      out.image = {
        object,
        id: String(far ? doc[link] : doc['id']),
        field: far ?? at,
        file: { id: picture.id, size: picture.size },
        multiple: Array.isArray(v),
      };
  }
  return out;
}
