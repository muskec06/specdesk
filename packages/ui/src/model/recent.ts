// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Recently opened records (faz-16/02b): kept per user in the browser's localStorage and
 * shown first in the command palette when its box is empty.
 */
export interface RecentRecord {
  object: string;
  id: string;
  title: string;
}

export const RECENT_MAX = 8;
const key = (userId: string) => `specdesk.recent.${userId}`;

export function recentRecords(userId: string): RecentRecord[] {
  try {
    const raw: unknown = JSON.parse(globalThis.localStorage?.getItem(key(userId)) ?? '[]');
    return Array.isArray(raw)
      ? raw
          .filter(
            (r): r is RecentRecord =>
              typeof r === 'object' &&
              r !== null &&
              typeof (r as RecentRecord).object === 'string' &&
              typeof (r as RecentRecord).id === 'string' &&
              typeof (r as RecentRecord).title === 'string',
          )
          .slice(0, RECENT_MAX)
      : [];
  } catch {
    return [];
  }
}

/** Puts a record first (once) and keeps the newest RECENT_MAX. */
export function rememberRecord(userId: string, r: RecentRecord): void {
  const rest = recentRecords(userId).filter((x) => x.object !== r.object || x.id !== r.id);
  try {
    globalThis.localStorage?.setItem(
      key(userId),
      JSON.stringify([r, ...rest].slice(0, RECENT_MAX)),
    );
  } catch {
    // Storage full or off: the palette just shows no recent records.
  }
}

/** Forgets the recent records of every user of this browser. */
export function forgetRecords(): void {
  try {
    const s = globalThis.localStorage;
    for (const k of Object.keys(s)) if (k.startsWith(key(''))) s.removeItem(k);
  } catch {
    // Nothing was kept.
  }
}
