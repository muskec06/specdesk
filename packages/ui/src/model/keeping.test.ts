// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { can, loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSource } from '../testing/fake-source.js';
import { memoryKeepStore, surplus } from './keep-store.js';
import { CHECK, SLOW, keepingSource, readOnlyModel } from './keeping.js';
import { NOT_KEPT, SourceError, type AppSource, type Me } from './source.js';

let base: SpecModel;
beforeAll(async () => {
  base = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});

const DAY = 86_400_000;
const refuse = (status: number) => new SourceError(status, []);

/** A keeping source over a fake server that can go away, refuse, or serve someone else. */
function setup(days: number | undefined = 7) {
  const model = (): SpecModel =>
    server.days === undefined
      ? base
      : { ...base, app: { ...base.app, offline: { days: server.days } } };
  const server = {
    status: 200,
    days: days as number | undefined,
    user: 'u1',
    roles: ['buyer'],
    now: 1_000 * DAY,
  };
  const inner = fakeSource({
    model: base,
    roles: ['buyer'],
    signedIn: true,
    records: {
      supplier: [
        { id: 's1', record_name: 'SUP-1', version: 1, supplier_name: 'Acme' },
        { id: 's2', record_name: 'SUP-2', version: 1, supplier_name: 'Bolt' },
      ],
    },
  });
  const real = { me: inner.me.bind(inner) };
  const answers: Partial<AppSource> = {
    me: async (): Promise<Me> => {
      const me = await real.me();
      return { ...me, user: { ...me.user, id: server.user }, roles: server.roles };
    },
    spec: () => Promise.resolve(model()),
  };
  const guarded = Object.fromEntries(
    Object.entries({ ...inner, ...answers }).map(([k, f]) => [
      k,
      typeof f === 'function' && k !== 'offline'
        ? (...a: unknown[]) =>
            server.status === 200
              ? (f as (...x: unknown[]) => unknown).apply(inner, a)
              : Promise.reject(refuse(server.status))
        : f,
    ]),
  ) as unknown as AppSource;
  const store = memoryKeepStore();
  const saved = new Map<string, string>();
  const onClear = vi.fn();
  const tab = () =>
    keepingSource(guarded, {
      store,
      now: () => server.now,
      storage: {
        getItem: (k) => saved.get(k) ?? null,
        setItem: (k, v) => void saved.set(k, v),
        removeItem: (k) => void saved.delete(k),
      },
      onClear,
    });
  const start = async (s: AppSource) => Promise.all([s.me(), s.spec()]);
  return { server, store, saved, onClear, tab, start };
}

describe('reading offline (faz-18/05)', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
  });

  it('gives back what was opened, with its age, also after a restart', async () => {
    const s = t.tab();
    await t.start(s);
    await s.list('supplier', 'limit=50');
    t.server.now += 1000;
    await s.get('supplier', 's1');
    t.server.status = 0;

    const later = t.tab();
    expect((await t.start(later))[0].user.id).toBe('u1');
    expect((await later.list('supplier', 'limit=50')).rows).toHaveLength(2);
    expect((await later.get('supplier', 's1'))?.['supplier_name']).toBe('Acme');
    expect(later.offline.get()).toEqual({ off: true, asOf: 1_000 * DAY });
    await expect(later.get('supplier', 's2')).rejects.toThrow('not kept on this device');
    expect(later.offline.get().missed).toBe(true);
    later.offline.screen();
    expect(later.offline.get()).toEqual({ off: true });

    expect(await later.offline.probe()).toBe(false);
    t.server.status = 200;
    expect(await later.offline.probe()).toBe(true);
    await t.start(later);
    expect(later.offline.get()).toEqual({ off: false });
  });

  it('keeps nothing unless the app allows it, and forgets when it stops to', async () => {
    const no = setup(undefined);
    no.server.days = undefined;
    const s = no.tab();
    await no.start(s);
    await s.get('supplier', 's1');
    expect(no.store.size).toBe(0);
    no.server.status = 0;
    await expect(s.get('supplier', 's1')).rejects.toMatchObject({ status: 0 });
    expect(s.offline.get().off).toBe(false);

    const a = t.tab();
    await t.start(a);
    await a.get('supplier', 's1');
    expect(t.store.size).toBeGreaterThan(0);
    t.server.days = undefined;
    await t.start(t.tab());
    expect(t.store.size).toBe(0);
    expect(await t.store.owner()).toBeUndefined();
  });

  it('leaves nothing after a sign-out, in any tab and with requests under way', async () => {
    const s = t.tab();
    const other = t.tab();
    await t.start(s);
    await t.start(other);
    await other.get('supplier', 's1');
    const late = s.get('supplier', 's2');
    await s.logout();
    await late;
    expect(t.onClear).toHaveBeenCalled();
    expect(t.store.size).toBe(0);
    // The other tab does not know yet: its answers are not kept.
    t.server.status = 200;
    await other.members();
    expect(t.store.size).toBe(0);
    t.server.status = 0;
    await expect(t.tab().me()).rejects.toMatchObject({ status: 0 });
  });

  it('tells the server of an offline sign-out before anything else', async () => {
    const s = t.tab();
    await t.start(s);
    t.server.status = 0;
    await s.logout();
    expect(t.store.size).toBe(0);
    await expect(t.tab().me()).rejects.toMatchObject({ status: 0 });
    t.server.status = 200;
    // The session cookie was still there; without the late sign-out this would sign in again.
    await expect(t.tab().me()).rejects.toMatchObject({ status: 401 });
    expect(t.saved.size).toBe(0);
  });

  it('clears for another user, other roles and an ended session', async () => {
    const change = async (how: () => void) => {
      t = setup();
      const s = t.tab();
      await t.start(s);
      await s.get('supplier', 's1');
      how();
      const next = t.tab();
      await t.start(next).catch(() => undefined);
      t.server.status = 0;
      await expect(next.get('supplier', 's1')).rejects.toMatchObject({ status: 0 });
      // The first tab still knows the old user: it gets nothing of the new one either.
      await expect(s.get('supplier', 's1')).rejects.toMatchObject({ status: 0 });
    };
    await change(() => (t.server.user = 'u2'));
    await change(() => (t.server.roles = ['requester']));
    await change(() => (t.server.status = 401));
  });

  it('shows nothing of the last user to the next one who loses the network at the start', async () => {
    const s = t.tab();
    await t.start(s);
    await s.get('supplier', 's1');
    t.server.user = 'u2';
    const next = t.tab();
    await next.me();
    t.server.status = 0;
    await next.spec().catch(() => undefined);
    await expect(next.get('supplier', 's1')).rejects.toMatchObject({ status: 0 });
    expect(t.onClear).toHaveBeenCalled();
  });

  it('drops what is refused, gone or too old', async () => {
    const s = t.tab();
    await t.start(s);
    await s.get('supplier', 's1');
    await s.list('supplier', '');
    t.server.status = 403;
    await expect(s.get('supplier', 's1')).rejects.toMatchObject({ status: 403 });
    t.server.status = 0;
    await expect(s.get('supplier', 's1')).rejects.toThrow('not kept');
    await expect(s.list('supplier', '')).rejects.toThrow('not kept');

    t.server.status = 200;
    await s.get('supplier', 's2');
    t.server.status = 0;
    t.server.now += 7 * DAY;
    expect(await s.get('supplier', 's2')).toBeTruthy();
    t.server.now += 1;
    await expect(s.get('supplier', 's2')).rejects.toThrow('not kept');
    await expect(t.tab().me()).rejects.toMatchObject({ status: 0 });
  });

  it('keeps a record as the user saved it, and not a deleted one', async () => {
    const s = t.tab();
    await t.start(s);
    await s.get('supplier', 's1');
    await s.get('supplier', 's2');
    await s.update('supplier', 's1', { version: 1, supplier_name: 'Acme Two' });
    await s.remove('supplier', 's2');
    t.server.status = 0;
    expect((await s.get('supplier', 's1'))?.['supplier_name']).toBe('Acme Two');
    await expect(s.get('supplier', 's2')).rejects.toThrow('not kept');
  });

  it('works without a store, and with one that fails', async () => {
    const plain = fakeSource({ model: base, roles: ['buyer'], signedIn: true, records: {} });
    const none = keepingSource(plain, {});
    await Promise.all([none.me(), none.spec()]);
    expect(await none.list('supplier')).toMatchObject({ total: 0 });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const broken = () => Promise.reject(new Error('quota'));
    const store = Object.fromEntries(
      ['owner', 'reset', 'get', 'put', 'remove', 'prune'].map((k) => [k, broken]),
    ) as unknown as ReturnType<typeof memoryKeepStore>;
    const bad = keepingSource(plain, { store });
    await Promise.all([bad.me(), bad.spec()]);
    expect(await bad.list('supplier')).toMatchObject({ total: 0 });
    vi.restoreAllMocks();
  });
});

describe('a weak network (faz-19/01)', () => {
  /** A source whose answers can be held back, by method. */
  const weak = async () => {
    vi.useFakeTimers();
    const inner = fakeSource({
      model: { ...base, app: { ...base.app, offline: { days: 7 } } },
      roles: ['buyer'],
      signedIn: true,
      records: {
        supplier: [{ id: 's1', record_name: 'SUP-1', version: 1, supplier_name: 'Acme' }],
      },
    });
    const held = new Set<string>();
    const waiting: (() => void)[] = [];
    const slow = Object.fromEntries(
      Object.entries(inner).map(([k, f]) => [
        k,
        ['list', 'get', 'me', 'spec'].includes(k)
          ? async (...a: unknown[]) => {
              if (held.has(k)) await new Promise<void>((go) => waiting.push(go));
              return (f as (...x: unknown[]) => unknown).apply(inner, a);
            }
          : f,
      ]),
    ) as unknown as AppSource;
    const dropReads = vi.fn();
    const store = memoryKeepStore();
    const tab = () => keepingSource({ ...slow, dropReads }, { store });
    const s = tab();
    await Promise.all([s.me(), s.spec()]);
    await s.list('supplier', '');
    return { s, tab, held, dropReads, release: () => waiting.splice(0).forEach((go) => go()) };
  };
  afterEach(() => void vi.useRealTimers());

  it('shows the kept answer when neither the read nor the server answers in time', async () => {
    const { s, held, release, dropReads } = await weak();
    for (const k of ['list', 'get', 'me']) held.add(k);
    const list = s.list('supplier', '');
    await vi.advanceTimersByTimeAsync(SLOW + CHECK - 1);
    expect(s.offline.get().off).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await list).toMatchObject({ total: 1 });
    expect(s.offline.get()).toMatchObject({ off: true });
    // The next ones do not wait as long, also those without a copy.
    const other = s.get('supplier', 's1').catch((e: SourceError) => e.lines());
    await vi.advanceTimersByTimeAsync(1000);
    expect(await other).toEqual([NOT_KEPT]);
    // Slow is not back; the hanging reads are given up.
    const probe = s.offline.probe();
    await vi.advanceTimersByTimeAsync(SLOW);
    expect(await probe).toBe(false);
    expect(dropReads).toHaveBeenCalledOnce();
    held.clear();
    release();
    expect(await s.offline.probe()).toBe(true);
  });

  it('waits for a slow answer of a server that is there, and for one without a copy', async () => {
    const { s, held, release } = await weak();
    held.add('list');
    const list = s.list('supplier', '');
    await vi.advanceTimersByTimeAsync(SLOW * 5);
    expect(s.offline.get().off).toBe(false);
    release();
    expect(await list).toMatchObject({ total: 1 });
    held.add('get').add('me');
    const record = s.get('supplier', 's1');
    await vi.advanceTimersByTimeAsync(SLOW * 5);
    expect(s.offline.get().off).toBe(false);
    release();
    expect(await record).toMatchObject({ id: 's1' });
  });

  it('starts from the copy when the server does not answer', async () => {
    const { tab, held } = await weak();
    for (const k of ['me', 'spec', 'list']) held.add(k);
    const again = tab();
    const start = Promise.all([again.me(), again.spec()]);
    await vi.advanceTimersByTimeAsync(SLOW + CHECK);
    expect((await start)[1].app.name).toBe(base.app.name);
    expect(again.offline.get().off).toBe(true);
  });
});

describe('limits and rights offline', () => {
  it('deletes the oldest beyond the count, the size and the age', () => {
    const info = [1, 2, 3, 4].map((n) => ({ key: `k${n}`, at: n, size: 10 }));
    expect(surplus(info, { since: 0, answers: 3, chars: 1000 })).toEqual(['k1']);
    expect(surplus(info, { since: 0, answers: 9, chars: 20 })).toEqual(['k2', 'k1']);
    expect(surplus(info, { since: 4, answers: 9, chars: 1000 })).toEqual(['k3', 'k2', 'k1']);
  });

  it('leaves only reading in the model', () => {
    const m = readOnlyModel(base);
    const order = m.objects.find((o) => o.name === 'purchase_order')!;
    expect(can(order, ['buyer'], 'read')).toBe(true);
    for (const op of ['create', 'update', 'delete'] as const)
      expect(can(order, ['buyer'], op)).toBe(false);
    expect(order.workflow!.transitions.every((x) => x.roles.length === 0)).toBe(true);
    expect(
      can(
        base.objects.find((o) => o.name === 'purchase_order')!,
        ['buyer'],
        'update',
      ),
    ).toBe(true);
  });
});
