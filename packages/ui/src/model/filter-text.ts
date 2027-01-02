// SPDX-License-Identifier: AGPL-3.0-or-later
/** Filters in words: on the chips above a list and on paper. */
import {
  isPercent,
  nearOrFar,
  type Field,
  type ObjectDef,
  type SpecModel,
} from '@specdesk/spec/browser';
import { label, t, type Lang } from '../i18n.js';
import { partLabel } from './cross.js';
import { dynamicText, type Filter } from './filters.js';
import { formatValue } from './format.js';
import { fieldAt, fieldOf } from './views.js';

/** A day without a time: on a datetime it means the whole day (D-246). */
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function valueText(field: Field | undefined, f: Filter, lang: Lang, timeZone = 'UTC'): string {
  if (f.op === 'null') return '';
  if (f.op === 'weekday' || f.op === 'hour') {
    const { op } = f;
    return f.value
      .split(',')
      .map((v) => partLabel(v, op, lang))
      .join(', ');
  }
  if (field?.type === 'bool') return t(f.value === 'true' ? 'value.yes' : 'value.no', lang);
  if (field?.options) {
    return f.value
      .split(',')
      .map((v) => {
        const o = field.options?.find((x) => x.value === v);
        return o ? label(o.label, lang) : v;
      })
      .join(', ');
  }
  return f.value
    .split(',')
    .map((v) =>
      field?.type === 'datetime' && !DAY.test(v) && !Number.isNaN(Date.parse(v))
        ? formatValue(field, v, { lang, timeZone })
        : field?.type === 'datetime' && DAY.test(v)
          ? formatValue({ ...field, type: 'date' }, v, { lang })
          : isPercent(field) && Number.isFinite(Number(v))
            ? formatValue(field!, v, { lang })
            : dynamicText(v, lang),
    )
    .join(', ');
}

/** The records filters ask for by id, by object: their names are loaded with `loadTitles`. */
export function filterTargets(
  model: SpecModel,
  def: ObjectDef,
  filters: readonly Filter[],
  lang: Lang,
): Map<string, Set<string>> {
  const targets = new Map<string, Set<string>>();
  for (const f of filters) {
    const to = f.field === 'id' ? def.name : fieldAt(model, def, f.field, lang).to;
    if (f.op !== 'eq' || !to || f.value.startsWith('$')) continue;
    targets.set(to, (targets.get(to) ?? new Set()).add(f.value));
  }
  return targets;
}

/** The word of an operator: dates come before and after, numbers are less and more. */
export function opWord(op: Filter['op'], type: string | undefined, lang: Lang): string {
  const word = t(`op.${op}`, lang);
  const [date, number] = word.split(' / ');
  if (number === undefined || !type) return word;
  return type.startsWith('date') ? date! : number;
}

/** What one filter says; `names` as `loadTitles` gives them. */
export function filterText(
  model: SpecModel,
  def: ObjectDef,
  f: Filter,
  names: ReadonlyMap<string, string> | undefined,
  o: { lang: Lang; timeZone?: string | undefined },
): string {
  const { lang } = o;
  if (f.field === 'replaced_by' && f.op === 'null')
    return t(f.value === 'false' ? 'amend.only' : 'amend.without', lang);
  const field = nearOrFar(model.objects, def, f.field);
  const known = field ?? fieldOf(def, f.field, lang);
  const name = label((f.field === 'id' ? def : known).label, lang);
  if (f.op === 'null') return `${name} ${t(f.value === 'false' ? 'op.notnull' : 'op.null', lang)}`;
  const to = f.field === 'id' ? def.name : fieldAt(model, def, f.field, lang).to;
  const title = f.op === 'eq' && to ? names?.get(`${to}:${f.value}`) : undefined;
  return `${name} ${opWord(f.op, known.type, lang)} ${title ?? valueText(field, f, lang, o.timeZone)}`;
}
