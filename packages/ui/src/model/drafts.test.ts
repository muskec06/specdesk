// SPDX-License-Identifier: AGPL-3.0-or-later
import { beforeEach, describe, expect, it } from 'vitest';
import { createDrafts, memoryDraftStore, newKey, type DraftStore, type Drafts } from './drafts.js';
import { SourceError, type DocLike, type Me } from './source.js';

const person = (id: string): Me => ({
  user: { id, email: `${id}@x.test`, full_name: null },
  tenant_id: 't1',
  roles: ['buyer'],
});
const lost = new SourceError(0, []);
const refusal = new SourceError(422, [{ target: 'item.code', code: 'DV006', message: 'taken' }]);

let store: DraftStore;
let drafts: Drafts;
let calls: string[];
let made: Map<string, DocLike>;
/** What the next calls fail with; `after`: the record is made, but its answer is lost. */
let fails: { e: SourceError; after?: boolean }[];

beforeEach(async () => {
  store = memoryDraftStore();
  calls = [];
  made = new Map();
  fails = [];
  let clock = 0;
  drafts = createDrafts(
    store,
    {
      insert(object, input, key) {
        calls.push(`insert ${String(input['code'])}`);
        const f = fails.shift();
        if (f && !f.after) return Promise.reject(f.e);
        const old = made.get(key!);
        const doc = old ?? { ...input, id: key!, record_name: key!, version: 1 };
        made.set(key!, doc);
        return f ? Promise.reject(f.e) : Promise.resolve(doc);
      },
      update(object, id, patch) {
        calls.push(`update ${String(patch['code'])}`);
        const doc = { ...made.get(id)!, ...patch, version: patch.version + 1 };
        made.set(id, doc);
        return Promise.resolve(doc);
      },
    },
    () => ++clock,
  );
  await drafts.open(person('ann'));
});

const write = (code: string, id = newKey()) =>
  drafts
    .save({ id, object: 'item', title: code, values: { code }, titles: [], input: { code } })
    .then(() => id);
const codes = () => [...made.values()].map((d) => d['code']);

describe('drafts (faz-24/04)', () => {
  it('makes keys the server accepts, in the order of time', () => {
    const [a, b] = [newKey(1_000), newKey(2_000)];
    for (const k of [a, b])
      expect(k).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a < b).toBe(true);
  });

  it('sends all in order; what no answer came for stays, and is made once', async () => {
    await write('A');
    await write('B');
    fails = [{ e: lost, after: true }];
    expect(await drafts.sendAll()).toBe(0);
    expect(calls).toEqual(['insert A']);
    expect(drafts.get().map((d) => d.title)).toEqual(['A', 'B']);
    expect(await drafts.sendAll()).toBe(2);
    expect(codes()).toEqual(['A', 'B']);
    expect(drafts.get()).toEqual([]);
  });

  it('brings a record up to what was written after a lost answer', async () => {
    const id = await write('A');
    fails = [{ e: lost, after: true }];
    await drafts.sendAll();
    await write('A2', id);
    await drafts.sendAll();
    expect(codes()).toEqual(['A2']);
  });

  it('keeps a refused one with its message, and goes on with the others', async () => {
    const id = await write('A');
    await write('B');
    fails = [{ e: refusal }];
    expect(await drafts.sendAll()).toBe(1);
    expect(drafts.get()).toMatchObject([{ id, issues: refusal.issues }]);
    // Not again by itself; once put right it goes.
    calls = [];
    await drafts.sendAll();
    expect(calls).toEqual([]);
    await write('C', id);
    expect(await drafts.sendAll()).toBe(1);
    expect(codes()).toEqual(['B', 'C']);
  });

  it('waits when the session ended or the server is in trouble', async () => {
    await write('A');
    for (const status of [401, 429, 503]) {
      fails = [{ e: new SourceError(status, [{ target: 'x', code: 'X', message: 'x' }]) }];
      expect(await drafts.sendAll()).toBe(0);
      expect(drafts.get()[0]!.issues).toBeUndefined();
    }
    expect(await drafts.sendAll()).toBe(1);
  });

  it('does not send the one that is open, nor twice at a time', async () => {
    const id = await write('A');
    const release = drafts.hold(id);
    expect(await drafts.sendAll()).toBe(0);
    release();
    await Promise.all([drafts.sendAll(), drafts.sendAll()]);
    expect(calls).toEqual(['insert A']);
  });

  it('shows, sends and clears only those of the person signed in', async () => {
    await write('A');
    await drafts.open(person('ben'));
    expect(drafts.get()).toEqual([]);
    expect(await drafts.sendAll()).toBe(0);
    await write('B');
    await drafts.clear();
    await drafts.open(person('ann'));
    expect(drafts.get().map((d) => d.title)).toEqual(['A']);
    await drafts.drop(drafts.get()[0]!.id);
    expect(await store.all()).toEqual([]);
  });
});

it('a row taken away after a try without an answer is taken away on the server too (faz-47/02b)', async () => {
  const sent: unknown[] = [];
  const store = memoryDraftStore();
  const tried = createDrafts(store, {
    insert: (_, input) => {
      sent.push(input['_parts']);
      return sent.length === 1
        ? Promise.reject(lost)
        : Promise.resolve({ id: 'k1', record_name: 'k1', version: 1 });
    },
    update: (_, id, patch) => {
      sent.push(patch['_parts']);
      return Promise.resolve({ id, record_name: id, version: 2 });
    },
  });
  await tried.open(person('ann'));
  const keep = (rows: object[]) =>
    tried.save({
      id: 'k1',
      object: 'job',
      values: {},
      titles: [],
      input: { name: 'A', ...(rows.length ? { _parts: { line: rows } } : {}) },
    });
  await keep([
    { id: 'a', text: 'one' },
    { id: 'b', text: 'two' },
  ]);
  await tried.send('k1').catch(() => undefined);
  await keep([{ id: 'b', text: 'two' }]);
  await keep([]);
  await tried.send('k1');
  const gone = (id: string) => ({ id, _delete: true });
  expect(sent.at(-1)).toEqual({ line: [gone('b'), gone('a')] });
});
