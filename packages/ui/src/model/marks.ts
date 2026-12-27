// SPDX-License-Identifier: AGPL-3.0-or-later
/** What numbers mean where they stand (D-298, D-299): in rows of a report and of a list. */
import { markOf, MARK_SIGNS, type Marks, type MarkTone } from '@specdesk/spec/browser';

export interface Mark {
  tone?: MarkTone;
  /** Length of the bar, 0..1 of the largest number beside it. */
  bar?: number;
}

/** The marks of numbers that are compared with each other; undefined where one has none. */
export function marksFor(marks: Marks, values: (number | null)[]): (Mark | undefined)[] {
  const most = marks.bar ? values.reduce<number>((a, v) => Math.max(a, Math.abs(v ?? 0)), 0) : 0;
  return values.map((v) => {
    const tone = markOf(marks, v);
    if (!tone && !(most && v)) return undefined;
    return { ...(tone ? { tone } : {}), ...(most && v ? { bar: Math.abs(v) / most } : {}) };
  });
}

/** A number for a text: its sign first. */
export const signed = (text: string, mark: Mark | undefined): string =>
  mark?.tone ? `${MARK_SIGNS[mark.tone]} ${text}` : text;
