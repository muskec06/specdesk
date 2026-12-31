// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec } from '@specdesk/spec';
import { describe, expect, it } from 'vitest';
import { historyCheckView, historyNotice } from '../model/history-check.js';
import type { HistoryCheckState } from '../model/source-people.js';

const model = loadSpec([
  { path: 'app.yaml', text: 'app: x\ntimezone: Europe/Istanbul\n' },
  {
    path: 'objects/note.yaml',
    text: 'object: note\nlabel: { en: Note, tr: Not }\nfields: { title: text }\n',
  },
]).model!;
const source = {
  lookup: async (_o: string, ids: string[]) =>
    ids.includes('a1') ? [{ id: 'a1', record_name: 'N-7', version: 1 }] : [],
} as unknown as Parameters<typeof historyCheckView>[0];
const state = (over: Partial<HistoryCheckState> = {}): HistoryCheckState => ({
  checked_at: '2027-03-02T00:41:00.000Z',
  records: 1240,
  misfits: 0,
  found: [],
  ...over,
});

describe('what the nightly look at the history found', () => {
  it('says when it was looked at, and that all fits', async () => {
    expect((await historyCheckView(source, model, null, 'en')).text).toMatch(/^Not checked yet/);
    const vm = await historyCheckView(source, model, state(), 'en');
    expect(vm).toEqual({
      title: 'History of the records',
      text: 'Checked on 2027-03-02 03:41: nobody changed the history in the database. 1,240 records.',
      bad: false,
      rows: [],
    });
  });

  it('names the records and leads to those that the reader may open', async () => {
    const found: HistoryCheckState['found'] = [
      { object: 'note', record_id: 'a1', fault: 'changed', at: '2027-03-01T09:00:00.000Z' },
      { object: 'note', record_id: 'gone-12345678', fault: 'end', at: null },
      { object: '_person', record_id: 'p-87654321', fault: 'gone', at: null },
    ];
    const vm = await historyCheckView(source, model, state({ misfits: 5, found }), 'en');
    expect(vm.bad).toBe(true);
    expect(vm.text).toContain('the history of 5 records was changed');
    expect(vm.rows.map((r) => [r.name, r.href])).toEqual([
      ['Note N-7', '/note/a1'],
      ['Note 12345678', undefined],
      ['Person 87654321', undefined],
    ]);
    expect(vm.rows[1]!.what).toBe('the newest entries were removed');
    expect(vm.more).toBe('and 2 more');
    expect(historyNotice(model, found, 5, 'tr')).toBe(
      '5 kaydın geçmişi uygulamanın dışından, veritabanında değiştirilmiş: Not',
    );
  });
});
