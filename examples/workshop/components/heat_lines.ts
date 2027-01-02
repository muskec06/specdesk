// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ComponentContext, ComponentData, DocLike, SignalNow } from '@specdesk/ui';

/** Page for a screen on the wall: the temperature of every machine as a line that grows. */
export const props = { minutes: 'number?' } as const;

export interface Props {
  /** How much of the past a line keeps. */
  minutes?: number;
}

export function data() {
  return { object: 'machine', query: 'sort=name&limit=24' };
}

/** The values that text() gets, and the view until newer ones come. */
export function signals() {
  return [{ signal: 'temperature' }];
}

export const WORDS = {
  en: {
    hot: 'Too hot',
    fine: 'Fine',
    silent: 'No news',
    none: 'No machines.',
    most: 'at most',
    line: 'Temperature since this page was opened',
  },
  tr: {
    hot: 'Çok sıcak',
    fine: 'Normal',
    silent: 'Haber yok',
    none: 'Makine yok.',
    most: 'en çok',
    line: 'Bu sayfa açıldığından beri sıcaklık',
  },
};

export interface Line {
  id: string;
  name: string;
  hall: string;
  href: string | undefined;
  /** The value now; none while nothing is heard. */
  value: number | undefined;
  text: string;
  most: number;
  state: 'hot' | 'fine' | 'silent';
}

const line = (r: DocLike, v: SignalNow | undefined, ctx: ComponentContext): Line => {
  const most = Number(r['max_temperature']);
  const value = v && !v.stale && v.value !== null ? Number(v.value) : undefined;
  return {
    id: r.id,
    name: String(r['name']),
    hall: ctx.format('hall', r['hall']),
    href: ctx.href('machine', r.id),
    value,
    text: v?.text ?? '—',
    most,
    state: value === undefined ? 'silent' : value > most ? 'hot' : 'fine',
  };
};

/** What the page says of `now`: the view and the text form both show this. */
export const lines = (d: ComponentData, now: readonly SignalNow[], ctx: ComponentContext): Line[] =>
  d.rows.map((r) =>
    line(
      r,
      now.find((v) => v.key === r.id),
      ctx,
    ),
  );

export function text(_p: Props, d: ComponentData, ctx: ComponentContext): string {
  const w = WORDS[ctx.lang];
  return (
    lines(d, d.signals, ctx)
      .map((l) => `${l.name} (${l.hall}): ${l.text}, ${w[l.state]}, ${w.most} ${l.most} °C`)
      .join('\n') || w.none
  );
}
