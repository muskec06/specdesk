// SPDX-License-Identifier: AGPL-3.0-or-later
/** What a live change refreshes (faz-15/04b). */
import type { LiveChange } from './source.js';

type Key = readonly unknown[];

/**
 * Query keys a change makes stale. The open form of the record is not among them: the form
 * decides itself (it may hold unsaved edits).
 */
export function liveKeys(e: LiveChange): Key[] {
  const keys: Key[] = [['activity', e.object, e.id], ['related'], ['page'], ['notifications']];
  if (e.kind === 'comment') keys.push(['comments', e.object, e.id]);
  if (e.kind === 'proposal') keys.push(['proposals'], ['work']);
  if (e.kind === 'assignment')
    keys.push(['assignments', e.object, e.id], ['list', e.object], ['work']);
  // Work on a deleted record is gone too.
  if (e.kind === 'record' && e.action === 'delete') keys.push(['work']);
  if (e.kind === 'record')
    keys.push(
      ['list', e.object],
      ['board', e.object],
      ['calendar', e.object],
      ['report', e.object],
      ['print', e.object, e.id],
      ['pick'],
      // Nobody can say which objects the function of a route reads.
      ['route'],
    );
  return keys;
}

/**
 * Average time between two batches. Where many people work every save reaches every open
 * screen: without a gap 200 people loading their lists again kept one server busy (faz-21/04c).
 */
export const LIVE_GAP = 4000;

/**
 * Collects changes for `ms` and hands over each distinct batch once (bulk writes). The first
 * after a quiet time goes at once; the next wait about `gap`, a different time on every screen
 * so that they do not all ask together.
 */
export function batcher(
  flush: (changes: LiveChange[]) => void,
  ms = 150,
  gap = 0,
): { push(e: LiveChange): void; stop(): void } {
  let pending: LiveChange[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let next = 0;
  return {
    push(e) {
      pending.push(e);
      timer ??= setTimeout(
        () => {
          timer = undefined;
          const out = pending;
          pending = [];
          next = Date.now() + gap * (0.5 + Math.random());
          flush(out);
        },
        Math.max(ms, next - Date.now()),
      );
    },
    stop() {
      if (timer) clearTimeout(timer);
      timer = undefined;
      pending = [];
    },
  };
}

/** Listeners for single changes (the open form of a record). */
export function createLiveBus() {
  const subs = new Set<(e: LiveChange) => void>();
  return {
    on(fn: (e: LiveChange) => void): () => void {
      subs.add(fn);
      return () => {
        subs.delete(fn);
      };
    },
    emit(e: LiveChange): void {
      for (const fn of subs) fn(e);
    },
  };
}
export type LiveBus = ReturnType<typeof createLiveBus>;
