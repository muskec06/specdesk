// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from 'vitest';
import { batcher, createLiveBus, liveKeys } from './live.js';
import { liveStream } from './http-source.js';
import type { LiveChange } from './source.js';

const change = (over: Partial<LiveChange> = {}): LiveChange => ({
  object: 'purchase_order',
  id: 'po1',
  kind: 'record',
  action: 'update',
  by: 'u2',
  ...over,
});

class FakeEs {
  static made: FakeEs[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  private subs: ((m: MessageEvent<string>) => void)[] = [];
  constructor(readonly url: string) {
    FakeEs.made.push(this);
  }
  addEventListener(_: string, fn: (m: MessageEvent<string>) => void) {
    this.subs.push(fn);
  }
  send(data: string) {
    for (const fn of this.subs) fn({ data } as MessageEvent<string>);
  }
  close() {
    this.closed = true;
    this.readyState = 2;
  }
}

afterEach(() => {
  vi.useRealTimers();
  FakeEs.made = [];
});

describe('live updates in the UI (faz-15/04b)', () => {
  it('maps a change to the queries it makes stale', () => {
    const rec = liveKeys(change()).map((k) => k.join('/'));
    expect(rec).toContain('list/purchase_order');
    expect(rec).toContain('activity/purchase_order/po1');
    expect(rec.some((k) => k.startsWith('form'))).toBe(false);
    expect(rec).not.toContain('work');
    for (const c of [change({ action: 'delete' }), change({ kind: 'assignment' })])
      expect(liveKeys(c).map((k) => k.join('/'))).toContain('work');
    const com = liveKeys(change({ kind: 'comment' })).map((k) => k.join('/'));
    expect(com).toContain('comments/purchase_order/po1');
    expect(com).not.toContain('list/purchase_order');
    // Nobody knows which records a route of the app reads (D-421).
    expect(rec).toContain('route');
    expect(com).not.toContain('route');
    const asg = liveKeys(change({ kind: 'assignment' })).map((k) => k.join('/'));
    expect(asg).toEqual(
      expect.arrayContaining(['assignments/purchase_order/po1', 'list/purchase_order']),
    );
  });

  it('batches changes and stops cleanly', () => {
    vi.useFakeTimers();
    const got: number[] = [];
    const b = batcher((cs) => got.push(cs.length), 100);
    b.push(change());
    b.push(change({ id: 'po2' }));
    vi.advanceTimersByTime(100);
    b.push(change());
    b.stop();
    vi.advanceTimersByTime(200);
    expect(got).toEqual([2]);
    // Busy: the first batch at once, the next after the gap, all of it in one.
    vi.advanceTimersByTime(60_000);
    got.length = 0;
    const busy = batcher((cs) => got.push(cs.length), 100, 4000);
    for (let i = 0; i < 20; i++) {
      busy.push(change({ id: `po${i}` }));
      vi.advanceTimersByTime(100);
    }
    expect(got).toEqual([1]);
    vi.advanceTimersByTime(6000);
    expect(got).toEqual([1, 19]);
    busy.stop();
    const bus = createLiveBus();
    const seen: string[] = [];
    const off = bus.on((e) => seen.push(e.id));
    bus.emit(change());
    off();
    bus.emit(change({ id: 'po2' }));
    expect(seen).toEqual(['po1']);
  });

  it('follows the stream, reopens a closed one with backoff and reports reopening', () => {
    vi.useFakeTimers();
    const changes: string[] = [];
    const opens: boolean[] = [];
    const stop = liveStream(
      '/api/v1/_live',
      { change: (e) => changes.push(e.id), open: (again) => opens.push(again) },
      (u) => new FakeEs(u) as unknown as EventSource,
    );
    const first = FakeEs.made[0]!;
    first.onopen?.();
    first.send(JSON.stringify(change()));
    first.send('not json');
    expect(changes).toEqual(['po1']);
    first.readyState = 0; // the browser retries by itself: no new stream
    first.onerror?.();
    vi.advanceTimersByTime(5000);
    expect(FakeEs.made).toHaveLength(1);
    first.readyState = 2;
    first.onerror?.();
    vi.advanceTimersByTime(999);
    expect(FakeEs.made).toHaveLength(1);
    vi.advanceTimersByTime(1);
    const second = FakeEs.made[1]!;
    second.readyState = 2;
    second.onerror?.();
    vi.advanceTimersByTime(1999);
    expect(FakeEs.made).toHaveLength(2);
    vi.advanceTimersByTime(1);
    FakeEs.made[2]!.onopen?.();
    expect(opens).toEqual([false, true]);
    stop();
    expect(FakeEs.made[2]!.closed).toBe(true);
  });

  it('asks for a new ticket on every reconnect (faz-16/04b)', async () => {
    vi.useFakeTimers();
    let n = 0;
    const opens: boolean[] = [];
    const stop = liveStream(
      () => Promise.resolve(`/api/v1/_live?ticket=t${++n}`),
      { change: () => undefined, open: (again) => opens.push(again) },
      (u) => new FakeEs(u) as unknown as EventSource,
    );
    await vi.advanceTimersByTimeAsync(0);
    const first = FakeEs.made[0]!;
    expect(first.url).toBe('/api/v1/_live?ticket=t1');
    first.onopen?.();
    // Even while the browser would retry, the stream is closed: its ticket may be stale.
    first.readyState = 0;
    first.onerror?.();
    expect(first.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeEs.made.map((e) => e.url)).toEqual([
      '/api/v1/_live?ticket=t1',
      '/api/v1/_live?ticket=t2',
    ]);
    FakeEs.made[1]!.onopen?.();
    expect(opens).toEqual([false, true]);
    stop();
  });

  it('retries with backoff when a ticket cannot be had', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const stop = liveStream(
      () =>
        ++calls < 3 ? Promise.reject(new Error('offline')) : Promise.resolve('/live?ticket=x'),
      { change: () => undefined },
      (u) => new FakeEs(u) as unknown as EventSource,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toBe(2);
    await vi.advanceTimersByTimeAsync(1999);
    expect(FakeEs.made).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeEs.made.map((e) => e.url)).toEqual(['/live?ticket=x']);
    stop();
  });
});
