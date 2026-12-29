// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ComponentContext, ComponentData, SignalNow } from '@specdesk/ui';

/** Page block: every machine with its speed and temperature as they are now. */
export const props = { limit: 'number?' } as const;

export interface Props {
  limit?: number;
}

export function data(p: Props) {
  return { object: 'machine', query: `sort=name&limit=${p.limit ?? 50}` };
}

/** The values that text() gets, and the view until newer ones come. */
export function signals() {
  return [{ signal: 'temperature' }, { signal: 'speed' }];
}

const WORDS = {
  en: { hot: 'Too hot', fast: 'Too fast', runs: 'Runs', still: 'Stands still', silent: 'No news' },
  tr: {
    hot: 'Çok sıcak',
    fast: 'Çok hızlı',
    runs: 'Çalışıyor',
    still: 'Duruyor',
    silent: 'Haber yok',
  },
};
export type State = keyof (typeof WORDS)['en'];

export interface Gauge {
  text: string;
  /** Of the highest allowed, 0 to 1. */
  part: number;
  old: boolean;
}
export interface Machine {
  id: string;
  /** None for a reader who may not open machines. */
  href: string | undefined;
  name: string;
  hall: string;
  state: State;
  says: string;
  faults: number;
  speed: Gauge;
  temperature: Gauge;
}

const gauge = (v: SignalNow | undefined, max: number): Gauge => ({
  text: v?.text ?? '—',
  part: typeof v?.value === 'number' && max > 0 ? Math.min(1, Math.max(0, v.value / max)) : 0,
  old: v?.stale ?? true,
});

/** What the wall says of `now`: the view and the text form both show this. */
export function machines(
  d: ComponentData,
  now: readonly SignalNow[],
  ctx: ComponentContext,
): Machine[] {
  const of = (signal: string, key: string) => now.find((v) => v.signal === signal && v.key === key);
  return d.rows.map((r) => {
    const [heat, speed] = [of('temperature', r.id), of('speed', r.id)];
    const [maxHeat, maxSpeed] = [Number(r['max_temperature']), Number(r['max_speed'])];
    const state: State =
      !heat || heat.stale || !speed || speed.stale
        ? 'silent'
        : Number(heat.value) > maxHeat
          ? 'hot'
          : Number(speed.value) > maxSpeed
            ? 'fast'
            : Number(speed.value) > 0
              ? 'runs'
              : 'still';
    return {
      id: r.id,
      href: ctx.href('machine', r.id),
      name: String(r['name']),
      hall: ctx.format('hall', r['hall']),
      state,
      says: WORDS[ctx.lang][state],
      faults: Number(r['open_faults'] ?? 0),
      speed: gauge(speed, maxSpeed),
      temperature: gauge(heat, maxHeat),
    };
  });
}

export function text(_p: Props, d: ComponentData, ctx: ComponentContext): string {
  const lines = machines(d, d.signals, ctx).map(
    (m) => `${m.name} (${m.hall}): ${m.says}, ${m.speed.text}, ${m.temperature.text}`,
  );
  const all = ctx.href('machine');
  return [...lines, ...(all ? [`${ctx.label(ctx.object?.label)} -> ${all}`] : [])].join('\n');
}
