// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ComponentContext, ComponentData, DocLike, SignalNow } from '@specdesk/ui';
import { machines, type Machine } from './machine_wall.js';

/** Page: the plan of each hall with its machines where they stand, and the work that waits at them. */
export const props = { width: 'number?', depth: 'number?' } as const;
export const writes = ['fault'] as const;

export interface Props {
  /** Of a hall, in metres. */
  width?: number;
  depth?: number;
}

export const sizeOf = (p: Props) => ({ width: p.width ?? 24, depth: p.depth ?? 15 });

/** The floor one machine takes with room around it, in metres. */
export const TILE = { width: 4.2, depth: 3.1 };

export function data() {
  return { object: 'machine', query: 'sort=name&limit=100' };
}

/** The values that text() gets, and the view until newer ones come. */
export function signals() {
  return [{ signal: 'temperature' }, { signal: 'speed' }];
}

export const OPEN = 'status[ne]=done&sort=created_at&limit=200';

export const WORDS = {
  en: {
    runs: 'run',
    faults: 'open faults',
    noFault: 'No open fault.',
    report: 'Report a fault',
    what: 'What is wrong',
    bad: 'How bad',
    send: 'Report',
    close: 'Close',
    apart: 'Without a place',
    none: 'No machines here.',
    most: 'at most',
    plan: 'Plan',
  },
  tr: {
    runs: 'çalışıyor',
    faults: 'açık arıza',
    noFault: 'Açık arıza yok.',
    report: 'Arıza bildir',
    what: 'Sorun',
    bad: 'Önem',
    send: 'Bildir',
    close: 'Kapat',
    apart: 'Yeri belli değil',
    none: 'Burada makine yok.',
    most: 'en çok',
    plan: 'Plan',
  },
};

export interface Placed extends Machine {
  /** The middle of the machine, in metres from the corner; none while nobody wrote it down. */
  at: { x: number; y: number } | undefined;
  most: { temperature: number; speed: number };
}
export interface Hall {
  key: string;
  name: string;
  machines: Placed[];
}

const metres = (r: DocLike, field: string): number | undefined =>
  r[field] === null || r[field] === undefined ? undefined : Number(r[field]);

/** The halls in the order of the field's options, each with its machines as they are now. */
export function halls(d: ComponentData, now: readonly SignalNow[], ctx: ComponentContext): Hall[] {
  const all = machines(d, now, ctx).map((m, i) => {
    const r = d.rows[i]!;
    const [x, y] = [metres(r, 'place_x'), metres(r, 'place_y')];
    return {
      hall: String(r['hall']),
      machine: {
        ...m,
        at: x === undefined || y === undefined ? undefined : { x, y },
        most: { temperature: Number(r['max_temperature']), speed: Number(r['max_speed']) },
      },
    };
  });
  const order = ctx.object?.fields.find((f) => f.name === 'hall')?.options ?? [];
  return order
    .map((o) => ({
      key: o.value,
      name: ctx.format('hall', o.value),
      machines: all.filter((m) => m.hall === o.value).map((m) => m.machine),
    }))
    .filter((h) => h.machines.length);
}

/** `3/4 run, open faults: 2`, under the name of a hall. */
export function summary(h: Hall, ctx: ComponentContext): string {
  const w = WORDS[ctx.lang];
  const run = h.machines.filter((m) => m.state !== 'still' && m.state !== 'silent').length;
  const faults = h.machines.reduce((n, m) => n + m.faults, 0);
  return `${run}/${h.machines.length} ${w.runs}, ${w.faults}: ${faults}`;
}

export interface Fit {
  /** Plans side by side. */
  across: number;
  /** A tall screen has the long side of a hall from top to bottom. */
  turned: boolean;
  /** Pixels for a metre. */
  scale: number;
}
/** Around and between the plans, and the line above each, in pixels. */
export const ROOM = { gap: 16, head: 40 };
/** Smaller than this a name cannot be read: the page scrolls then. */
const LEAST = 23;

/** The way `count` plans fill a box best. */
export function fit(
  box: { width: number; height: number },
  count: number,
  size: { width: number; depth: number },
): Fit {
  let best: Fit = { across: 1, turned: false, scale: 0 };
  for (const turned of [false, true])
    for (let across = 1; across <= count; across++) {
      const [w, h] = turned ? [size.depth, size.width] : [size.width, size.depth];
      const down = Math.ceil(count / across);
      const scale = Math.min(
        (box.width - ROOM.gap * (across + 1)) / (across * w),
        (box.height - ROOM.gap - down * (ROOM.head + ROOM.gap)) / (down * h),
      );
      if (scale > best.scale) best = { across, turned, scale };
      // What may scroll goes by its width alone.
      const wide = (box.width - ROOM.gap * (across + 1)) / (across * w);
      if (best.scale < LEAST && wide >= LEAST) best = { across, turned, scale: LEAST };
    }
  return { ...best, scale: Math.max(best.scale, LEAST) };
}

export function text(_p: Props, d: ComponentData, ctx: ComponentContext): string {
  const w = WORDS[ctx.lang];
  return (
    halls(d, d.signals, ctx)
      .map((h) =>
        [
          `${h.name}: ${summary(h, ctx)}`,
          ...h.machines.map(
            (m) =>
              `  ${m.name} (${m.at ? `${m.at.x}, ${m.at.y} m` : w.apart}): ${m.says}, ${m.speed.text}, ${m.temperature.text}${m.faults ? `, ${w.faults}: ${m.faults}` : ''}`,
          ),
        ].join('\n'),
      )
      .join('\n') || w.none
  );
}
