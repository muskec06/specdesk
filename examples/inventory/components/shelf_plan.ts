// SPDX-License-Identifier: AGPL-3.0-or-later
import type { WidgetProps } from '@specdesk/ui';

/** A place such as B3 on the plan of the shelves: racks A to D, places 1 to 6. */
export const props = { value: 'string?' } as const;
export const edits = ['text'] as const;

export type Props = WidgetProps & { value: string | null };

export const RACKS = ['A', 'B', 'C', 'D'] as const;
export const PLACES = [1, 2, 3, 4, 5, 6] as const;

/** The place a key leads to from `from`; undefined for a key that leads nowhere. */
export function next(from: string, key: string): string | undefined {
  const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[key];
  if (!step) return undefined;
  const rack = RACKS[RACKS.findIndex((r) => r === from[0]) + step[0]!];
  const place = PLACES[Number(from.slice(1)) - 1 + step[1]!];
  return rack && place ? `${rack}${place}` : from;
}

export function text(p: Props): string {
  return p.value ?? '';
}
