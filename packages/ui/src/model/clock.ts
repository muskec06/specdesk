// SPDX-License-Identifier: AGPL-3.0-or-later
/** Times as people type them, on the app's clock (faz-22/01b). */
import { fromWallClock, wallClock } from '@specdesk/spec/browser';

/** A stored time as the text of a `datetime-local` input; '' when it is none. */
export function clockText(v: string, zone: string | undefined): string {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : wallClock(d, zone).toISOString().slice(0, 16);
}

/** What a `datetime-local` input holds as a stored time; other text stays as it is. */
export function clockValue(v: string, zone: string | undefined): string {
  const d = new Date(`${v}Z`);
  return !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(v) || Number.isNaN(d.getTime())
    ? v
    : fromWallClock(d, zone).toISOString();
}

/** What stands beside an input: `Istanbul`, or `UTC`. */
export const zoneCity = (zone: string | undefined): string =>
  zone ? zone.split('/').pop()!.replace(/_/g, ' ') : 'UTC';
