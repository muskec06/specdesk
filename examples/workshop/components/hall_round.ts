// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ComponentContext, ComponentData } from '@specdesk/ui';
import type { Routes } from '../hooks/_types.d.ts';

/** Page block: what to repair first, and one task for every machine of a hall (D-421). */
export const props = { limit: 'number?' } as const;
/** Routes of app.yaml; their functions are in hooks/_routes.ts. */
export const calls = ['next_repairs', 'inspect_hall'] as const;

export interface Props {
  limit?: number;
}
export type Row = Routes['next_repairs']['gives'][number];

/** The filter `hall` of the page has the name of a value of the route, so it need not be sent. */
export const first = (p: Props): Routes['next_repairs']['sends'] => ({ limit: p.limit ?? 5 });

export const asks = (p: Props) => ({ next_repairs: first(p) });

const WORDS = {
  en: {
    none: 'Nothing to repair.',
    machine: 'Machine',
    worst: 'The worst',
    open: 'Open',
    days: 'Days',
    task: 'One task for every machine of a hall',
    choose: 'Choose…',
    title: 'What to do',
    due: 'Until',
    write: 'Write the tasks',
    done: (n: number, there: number) => `${n} written, ${there} had it already.`,
  },
  tr: {
    none: 'Onarılacak bir şey yok.',
    machine: 'Makine',
    worst: 'En ağırı',
    open: 'Açık',
    days: 'Gün',
    task: 'Bir salonun her makinesi için tek iş',
    choose: 'Seçin…',
    title: 'Yapılacak iş',
    due: 'Son gün',
    write: 'İşleri yaz',
    done: (n: number, there: number) => `${n} yazıldı, ${there} makinede zaten vardı.`,
  },
};
export const words = (ctx: ComponentContext) => WORDS[ctx.lang];

export function text(_p: Props, d: ComponentData, ctx: ComponentContext): string {
  const rows = (d.answers['next_repairs'] ?? []) as Row[];
  const w = words(ctx);
  return (
    rows
      .map(
        (r) =>
          `${r.name}: ${ctx.of('fault').format('weight', r.worst)}, ${w.open} ${r.open}, ${w.days} ${r.days}`,
      )
      .join('\n') || w.none
  );
}
