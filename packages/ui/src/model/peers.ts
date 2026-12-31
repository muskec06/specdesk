// SPDX-License-Identifier: AGPL-3.0-or-later
/** What stands out from the others, in the words of every report, chart and notice (D-338, D-349). */
import {
  peerMedians,
  PEERS_LEAST,
  parseLimit,
  withinLimit,
  type Marks,
} from '@specdesk/spec/browser';
import type { Lang } from '../i18n.js';
import { t } from '../i18n-more.js';
import type { ChartModel } from './dashboard-models.js';
import { markPeers, marksFor, signed, type Mark } from './marks.js';

export const hasPeers = (marks: Marks | undefined): boolean =>
  !!(marks?.below_peers ?? marks?.above_peers);

/** "20% or more below or 50% or more above". */
const farOf = (marks: Marks, lang: Lang): string =>
  (['below_peers', 'above_peers'] as const)
    .flatMap((k) => (marks[k] ? t(`report.${k}`, lang, { by: marks[k] }) : []))
    .join(t('report.or', lang));

/** What a warning means where others are compared; `median`: undefined where they are too few. */
export function peersNote(
  marks: Marks,
  what: string,
  of: 'ofAll' | 'ofGroup' | 'ofColumn',
  median: string | undefined,
  lang: Lang,
): string {
  return median === undefined
    ? t('report.few', lang, { what, n: PEERS_LEAST })
    : t(`report.${of}`, lang, { what, far: farOf(marks, lang), median });
}

/** The limit a watched number is past: "limit <10", or how far it is from the others. */
export function limitWords(
  marks: Marks | undefined,
  tone: 'warning' | 'danger',
  value: string | number,
  lang: Lang,
): string {
  const fixed = marks?.[tone];
  const l = fixed === undefined ? undefined : parseLimit(fixed);
  if (tone === 'warning' && marks && hasPeers(marks) && !(l && withinLimit(l, Number(value))))
    return t('watch.peers', lang, { far: farOf(marks, lang) });
  return `${t('watch.limit', lang)} ${fixed ?? ''}`;
}

/**
 * Marks the bars of a chart: `values` are those of its points, null where a bar means nothing.
 * `all`: every number to compare with, where the chart shows only some; null: they are not known.
 * `own`: what the fixed limits say, where each bar has its own.
 */
export function markBars(
  c: ChartModel,
  marks: Marks,
  values: readonly (number | null)[],
  say: (x: number) => string,
  lang: Lang,
  { all, own }: { all?: readonly (number | null)[] | null; own?: (Mark | undefined)[] } = {},
): void {
  const found = own ?? marksFor(marks, [...values]);
  if (hasPeers(marks)) {
    const pool = (list: readonly (number | null)[]) => list.map((value) => ({ value, pool: '' }));
    const medians = peerMedians(pool(all ?? (all === null ? [] : values)));
    markPeers(marks, pool(values), found, say, medians);
    const median = medians.get('');
    const note =
      all === null
        ? t('report.many', lang, { what: c.measureLabel })
        : peersNote(
            marks,
            c.measureLabel,
            'ofAll',
            median === undefined ? undefined : say(median),
            lang,
          );
    c.note = [c.note, note].filter(Boolean).join(' · ');
  }
  c.points.forEach((p, i) => {
    const mark = found[i];
    if (!mark?.tone) return;
    p.mark = mark.tone;
    p.text = signed(p.text, mark);
  });
}
