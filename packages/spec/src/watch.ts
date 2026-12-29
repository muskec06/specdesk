// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A notice when a number passes its limit (D-310): what one look at a value changes. Pure; the
 * job keeps the state between two looks.
 */
import { parseLimit, unlikePeers, withinLimit, type Marks } from './marks.js';

/** What opens a notice; the worse one last. */
export const WATCH_TONES = ['warning', 'danger'] as const;
export type WatchTone = (typeof WATCH_TONES)[number];

export interface Watch {
  /** Roles that are told. */
  to: string[];
  /** Minutes it has to last first. */
  for?: number;
  /** How far back on the good side a number has to be before it is over. */
  back?: number;
}

export const WATCH_FOR = /^([1-9]\d{0,2})(m|h|d)$/;
/** `30m`, `2h` or `3d` in minutes. */
export function watchMinutes(text: string): number | undefined {
  const m = WATCH_FOR.exec(text);
  return m ? Number(m[1]) * { m: 1, h: 60, d: 1440 }[m[2] as 'm' | 'h' | 'd'] : undefined;
}

export interface WatchState {
  /** Since when it is a warning or worse, and since when it is a danger. */
  since: Partial<Record<WatchTone, Date>>;
  /** What people were told; undefined: nothing yet. */
  open?: WatchTone;
}

export interface WatchStep {
  /** undefined: all is well, nothing to keep. */
  state?: WatchState;
  /** People have to be told of this now. */
  tell?: WatchTone;
}

const rank = (t: WatchTone | undefined) => (t ? WATCH_TONES.indexOf(t) + 1 : 0);

/** What a number means now; what is open holds until the number is `back` past its limit. */
function toneOf(
  marks: Marks,
  value: number | null,
  open: WatchTone | undefined,
  back: number,
  median: number | undefined,
): WatchTone | undefined {
  if (value === null) return undefined;
  /** It stands out from its peers, or would if it were that much farther from their median. */
  const unlike = (more: number) =>
    median !== undefined &&
    (unlikePeers({ below_peers: marks.below_peers ?? '' }, value - more, median) ??
      unlikePeers({ above_peers: marks.above_peers ?? '' }, value + more, median)) !== undefined;
  return WATCH_TONES.findLast((tone) => {
    if (tone === 'warning' && (unlike(0) || (open && unlike(back)))) return true;
    const l = parseLimit(marks[tone] ?? '');
    if (!l) return false;
    return (
      withinLimit(l, value) ||
      (rank(open) >= rank(tone) && withinLimit(l, l.above ? value + back : value - back))
    );
  });
}

/** The worst limit a number is past now, whatever was told of it. */
export const pastLimit = (
  marks: Marks,
  value: number | null,
  median?: number,
): WatchTone | undefined => toneOf(marks, value, undefined, 0, median);

export function watchStep(
  marks: Marks,
  watch: Pick<Watch, 'for' | 'back'>,
  before: WatchState | undefined,
  value: number | null,
  now: Date,
  /** Of its peers, where `marks` compare with them and they are enough (D-349). */
  median?: number,
): WatchStep {
  const open = before?.open;
  const tone = toneOf(marks, value, open, watch.back ?? 0, median);
  if (!tone) return {};
  const since: WatchState['since'] = {};
  for (const t of WATCH_TONES) if (rank(t) <= rank(tone)) since[t] = before?.since[t] ?? now;
  const long = WATCH_TONES.findLast(
    (t) => since[t] && now.getTime() - since[t].getTime() >= (watch.for ?? 0) * 60_000,
  );
  if (rank(long) > rank(open)) return { state: { since, open: long! }, tell: long! };
  // It got better, but not well: the next step down is told again only after this.
  const kept = open && (rank(tone) < rank(open) ? tone : open);
  return { state: { since, ...(kept ? { open: kept } : {}) } };
}
