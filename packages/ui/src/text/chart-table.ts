// SPDX-License-Identifier: AGPL-3.0-or-later
/** The numbers of a chart that are not in the table of its report (D-348), for files and emails. */
import type { Lang } from '../i18n.js';
import { t } from '../i18n-more.js';
import type { ChartModel } from '../model/dashboard-models.js';

export interface ChartTable {
  columns: { label: string; type: 'text' | 'number' | 'percent' }[];
  rows: { values: (string | number | null)[]; texts: string[] }[];
}

/** Of a funnel or a scatter chart; undefined for the others: their report has the same numbers. */
export function chartTable(c: ChartModel | undefined, lang: Lang): ChartTable | undefined {
  const number = (label: string) => ({ label, type: 'number' as const });
  const first = { label: c?.groupLabel ?? '', type: 'text' as const };
  if (c?.scatter)
    return {
      columns: [first, number(c.scatter.x.label), number(c.scatter.y.label)],
      rows: c.points.map((p) => ({
        values: [p.label, p.x!.value, p.value],
        texts: [p.label, p.x!.text, p.text],
      })),
    };
  if (c?.chart !== 'funnel' || !c.points.length) return undefined;
  return {
    columns: [
      first,
      number(c.measureLabel),
      { label: t('funnel.before', lang), type: 'percent' },
      number(t('funnel.openHead', lang)),
      number(t('funnel.endedHead', lang)),
    ],
    rows: c.points.map((p) => ({
      values: [
        p.label,
        p.value,
        p.share?.percent ?? null,
        p.stayed?.open.value ?? null,
        p.stayed?.ended.value ?? null,
      ],
      texts: [
        p.label,
        p.text,
        p.share ? `${p.share.percent}%` : '',
        p.stayed?.open.text ?? '',
        p.stayed?.ended.text ?? '',
      ],
    })),
  };
}
