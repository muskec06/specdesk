// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ComponentContext, ComponentData, DocLike } from '@specdesk/ui';

/** Page block: the open faults, the worst first, each with its next step. */
export const props = { limit: 'number?' } as const;
export const writes = ['fault'] as const;

export interface Props {
  limit?: number;
}

export const query = (p: Props) => `status[ne]=done&sort=created_at&limit=${p.limit ?? 12}`;

export function data(p: Props) {
  return { object: 'fault', query: query(p) };
}

const WORST = ['stops', 'slow', 'runs'];

export const worstFirst = (rows: readonly DocLike[]): DocLike[] =>
  [...rows].sort((a, b) => WORST.indexOf(String(a['weight'])) - WORST.indexOf(String(b['weight'])));

export const NONE = { en: 'Nothing to repair.', tr: 'Onarılacak bir şey yok.' };

export function text(_p: Props, d: ComponentData, ctx: ComponentContext): string {
  const lines = worstFirst(d.rows).map(
    (r) =>
      `${String(r['title'])}: ${ctx.format('weight', r['weight'])}, ${ctx.format('status', r['status'])}`,
  );
  return lines.join('\n') || NONE[ctx.lang];
}
