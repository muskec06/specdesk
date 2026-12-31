// SPDX-License-Identifier: AGPL-3.0-or-later
/** Charts that are no groups (faz-32/06b, D-321): the steps of a workflow, and single records. */
import { optionTones, type Block, type Field, type SpecModel } from '@specdesk/spec/browser';
import { label, type Lang } from '../i18n.js';
import { t } from '../i18n-more.js';
import { COUNT_FIELD } from './dashboard.js';
import { cell, type Axis, type ChartModel, type ChartPoint } from './dashboard-models.js';
import { formatValue, measured, percentText } from './format.js';
import type { DataSource } from './source.js';
import { fieldOf, fmtOf, objectDef, type ViewOptions } from './views.js';

type ChartDef = Extract<Block, { kind: 'chart' }>;

/** How many records ever got to each state. */
export async function funnel(
  source: DataSource,
  model: SpecModel,
  b: ChartDef,
  o: ViewOptions,
): Promise<ChartModel> {
  const def = objectDef(model, b.object);
  const field = def.fields.find((f) => f.name === b.group)!;
  const tones = optionTones(field, def.workflow);
  const states = field.options ?? [];
  // A cancelled record goes no further: such a state is no step unless the page says so.
  const steps = b.steps ?? states.map((x) => x.value).filter((x) => tones?.[x] !== 'danger');
  const rows = await source.aggregate(
    b.object,
    [b.filter, `_reached=${b.group}`, `_steps=${steps.join(',')}`].filter(Boolean).join('&'),
  );
  const fmt = fmtOf(model, o, new Map());
  const names = steps.map((s) => {
    const x = states.find((y) => y.value === s);
    return x ? label(x.label, o.lang) : s;
  });
  const at = (part: string[]) => `/${b.object}?${[b.filter, ...part].filter(Boolean).join('&')}`;
  const final = def.workflow?.final ?? [];
  const going = states.map((x) => x.value).filter((x) => !final.includes(x));
  /** Records that got to this step and to none after it, by whether they can still go on. */
  const stayed = (i: number): ChartPoint['stayed'] => {
    const values = rows.find((r) => r.key === steps[i])?.values;
    const one = (n: number, now: string[]) => ({
      value: Number(values?.[n] ?? 0),
      text: formatValue(COUNT_FIELD, Number(values?.[n] ?? 0), fmt) || '0',
      href: at([
        `${b.group}[was]=${steps[i]!}`,
        `${b.group}[never]=${steps.slice(i + 1).join(',')}`,
        `${b.group}[in]=${now.join(',')}`,
      ]),
    });
    return { open: one(1, going), ended: one(2, final) };
  };
  const counts = steps.map((s) => Number(rows.find((r) => r.key === s)?.values[0] ?? 0));
  return {
    kind: 'chart',
    ...cell(b),
    label: b.label
      ? label(b.label, o.lang)
      : `${label(def.label, o.lang)} · ${label(field.label, o.lang)}`,
    chart: 'funnel',
    groupLabel: label(field.label, o.lang),
    measureLabel: t('funnel.reached', o.lang),
    href: `/${b.object}${b.filter ? `?${b.filter}` : ''}`,
    points: rows.length
      ? steps.map((key, i) => {
          const before = counts[i - 1];
          const percent = before ? Math.round((counts[i]! / before) * 1000) / 10 : undefined;
          return {
            key,
            label: names[i]!,
            value: counts[i]!,
            text: formatValue(COUNT_FIELD, counts[i]!, fmt) || '0',
            href: at([`${b.group}[was]=${key}`]),
            // After the last step there is nothing to miss.
            ...(i < steps.length - 1 ? { stayed: stayed(i)! } : {}),
            ...(percent === undefined
              ? {}
              : {
                  share: {
                    percent,
                    text: t('funnel.of', o.lang, {
                      share: percentText(percent, o.lang),
                      state: names[i - 1]!,
                    }),
                  },
                }),
          };
        })
      : [],
  };
}

/** Records of a scatter chart at most, as the server gives them. */
const POINTS = 1000;

/** From a round number below all values to one above them, in about four steps. */
export function axisOf(
  name: string,
  values: readonly number[],
  text: (v: number) => string,
  /** Only whole numbers: there is nothing between 1 and 2. */
  whole = false,
): Axis {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low || Math.abs(high) || 1;
  const rough = Math.max(span / 4, whole ? 1 : 0);
  const ten = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * ten).find((n) => n >= rough)!;
  const first = Math.floor(low / step);
  const last = Math.max(Math.ceil(high / step), first + 1);
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => {
    const value = Number(((first + i) * step).toPrecision(12));
    return { value, text: text(value) };
  });
  return { label: name, from: ticks[0]!.value, to: ticks.at(-1)!.value, ticks };
}

/** Two numbers of each record. */
export async function scatter(
  source: DataSource,
  model: SpecModel,
  b: ChartDef,
  o: ViewOptions,
): Promise<ChartModel> {
  const def = objectDef(model, b.object);
  const fmt = fmtOf(model, o, new Map());
  const side = (name: string) => measured(fieldOf(def, name, o.lang), fmt);
  const [x, y] = [side(b.x!), side(b.y!)];
  const all = await source.aggregate(
    b.object,
    [b.filter, `_points=${b.x!},${b.y!}`].filter(Boolean).join('&'),
  );
  const rows = all.slice(0, POINTS);
  const text = (f: Field, v: number | string) => formatValue(f, v, fmt) || '0';
  const name = (f: Field) => label(f.label, o.lang as Lang);
  const values = (i: number) => rows.map((r) => Number(r.values[i]));
  // The numbers along the sides are round ones: a field of cents would write 1,000.00.
  const round = (f: Field) => (v: number) =>
    formatValue(
      Number.isInteger(v) ? { ...f, type: f.type === 'money' ? 'money' : 'int' } : f,
      v,
      fmt,
    ) || '0';
  const note = x.note ?? y.note;
  return {
    kind: 'chart',
    ...cell(b),
    ...(note ? { note } : {}),
    label: b.label
      ? label(b.label, o.lang)
      : `${label(def.label, o.lang)} · ${name(y.field)} × ${name(x.field)}`,
    chart: 'scatter',
    groupLabel: label(def.label, o.lang),
    measureLabel: name(y.field),
    href: `/${b.object}${b.filter ? `?${b.filter}` : ''}`,
    ...(rows.length
      ? {
          scatter: {
            x: axisOf(name(x.field), values(0), round(x.field), x.field.type === 'int'),
            y: axisOf(name(y.field), values(1), round(y.field), y.field.type === 'int'),
            ...(all.length > POINTS ? { more: t('scatter.more', o.lang, { n: POINTS }) } : {}),
          },
        }
      : {}),
    points: rows.map((r) => ({
      key: r.key,
      label: r.title ?? '',
      value: Number(r.values[1]),
      text: text(y.field, r.values[1]!),
      x: { value: Number(r.values[0]), text: text(x.field, r.values[0]!) },
      href: `/${b.object}/${r.key!}`,
    })),
  };
}
