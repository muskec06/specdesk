// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSignalFeed, watchText } from './signals.js';
import type { LiveHandlers } from './source.js';

const value = (signal: string, key: string, v: number, age = 0) => ({
  signal,
  key,
  value: v,
  at: '2026-05-01T10:00:00.000Z',
  age,
  stale: false,
});

describe('following signals in the web app (D-322)', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('names what is watched, within what an address can hold', () => {
    expect(
      watchText([
        { signal: 'b', key: 'x,1' },
        { signal: 'a' },
        { signal: 'b', key: 'k' },
        { signal: 'a', key: 'z' },
      ]),
    ).toBe('a,b:k:x%252C1');
    const many = Array.from({ length: 201 }, (_, i) => ({ signal: 'a', key: `k${i}` }));
    expect(watchText([...many, { signal: 'b', key: 'k' }])).toBe('a,b:k');
    const long = Array.from({ length: 60 }, (_, i) => ({
      signal: 'a',
      key: `${i}`.padEnd(190, 'x'),
    }));
    expect(watchText(long)).toBe('a');
  });

  it('opens the next stream before it closes the last one', () => {
    const made: { h: LiveHandlers; watch: string | undefined; closed: boolean }[] = [];
    const feed = createSignalFeed((h, watch) => {
      const s = { h, watch, closed: false };
      made.push(s);
      return () => void (s.closed = true);
    });
    const opened: boolean[] = [];
    let told = 0;
    feed.on(() => told++);
    const end = feed.start({ change: () => undefined, open: (again) => opened.push(again) });
    made[0]!.h.open!(false);
    expect(made.map((s) => s.watch)).toEqual(['']);

    // Two parts of a screen, one stream.
    const off = feed.watch([{ signal: 'level', key: 'x' }]);
    feed.watch([{ signal: 'level', key: 'y' }]);
    vi.advanceTimersByTime(60);
    expect(made.map((s) => [s.watch, s.closed])).toEqual([
      ['', false],
      ['level:x:y', false],
    ]);
    const second = made[1]!;
    second.h.open!(false);
    expect(made[0]!.closed).toBe(true);
    // No gap: nothing to load again.
    expect(opened).toEqual([false, false]);
    second.h.signal!({ all: true, values: [value('level', 'x', 1, 500), value('level', 'y', 2)] });
    const x = feed.get('level', 'x')!;
    expect(x).toMatchObject({ value: 1, since: Date.now() - 500 });
    second.h.signal!({ values: [value('level', 'y', 3)] });
    expect(feed.get('level', 'x')).toBe(x);
    expect(feed.all('level').map((v) => v.value)).toEqual([1, 3]);
    second.h.signal!({ values: [], gone: [{ signal: 'level', key: 'y' }] });
    expect(feed.get('level', 'y')).toBeUndefined();
    expect(told).toBe(3);
    // Told in parts: before the last one, a value that is missing may still come.
    second.h.signal!({ all: true, more: true, values: [value('level', 'x', 4)] });
    expect(feed.follows('level', 'y')).toBe(false);
    second.h.signal!({ values: [value('level', 'y', 5)] });
    expect(feed.follows('level', 'y')).toBe(true);
    expect(feed.all('level').map((v) => v.value)).toEqual([4, 5]);

    // The old one breaks while the next is not there yet: something may have been missed.
    off();
    vi.advanceTimersByTime(60);
    expect(made[2]!.watch).toBe('level:y');
    made[2]!.h.down!();
    second.h.down!();
    made[2]!.h.open!(true);
    expect(opened).toEqual([false, false, true]);
    // The same again needs no new stream.
    feed.watch([{ signal: 'level', key: 'y' }]);
    vi.advanceTimersByTime(60);
    expect(made).toHaveLength(3);
    end();
    expect(made.every((s) => s.closed)).toBe(true);
    expect(feed.all('level')).toEqual([]);
  });
});
