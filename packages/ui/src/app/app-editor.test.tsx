// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import { appOps, appSettings, companyOps, roleOps } from '../model/app-editor.js';
import {
  currencyOps,
  objectFields,
  objectHead,
  objectSettingOps,
  optionOps,
  optionRows,
  withTitle,
  settingOps,
} from '../model/object-editor.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const APP = resolve(import.meta.dirname, '../../../../examples/purchasing');
const read = (f: string) => readFileSync(resolve(APP, f), 'utf8');
let model: SpecModel;
beforeAll(async () => {
  await import('./studio.js');
  model = (await loadSpecDir(APP)).model!;
});

describe('app settings model (faz-19/02)', () => {
  it('reads app.yaml and writes only what changed', () => {
    const plain = appSettings('app: x\nlabel: Shop\nroles: [a, b]\n');
    expect(plain.settings).toEqual({
      description: '',
      roles: 'a, b',
      languages: '',
      currency: '',
      currencies: '',
      rates: '',
      offline: '',
      keep_deleted: '',
      timezone: '',
      paper: '',
    });
    expect(appOps(plain, 'keep_deleted', '90')).toEqual([{ at: 'keep_deleted', set: 90 }]);
    expect(appOps(plain, 'keep_deleted', 'x')).toMatch(/whole number/);
    expect(appSettings('keep_deleted: 30\n').settings.keep_deleted).toBe('30');
    expect(appOps(plain, 'roles', 'a, b')).toEqual([]);
    expect(appOps(plain, 'roles', 'a,b c')).toEqual([{ at: 'roles', set: ['a', 'b', 'c'] }]);
    expect(appOps(plain, 'languages', 'tr, en')).toEqual([{ at: 'languages', set: ['tr', 'en'] }]);
    expect(appOps(plain, 'currency', 'eur')).toEqual([{ at: 'currency', set: 'EUR' }]);
    expect(appOps(plain, 'label', 'Dükkan', 'tr')).toEqual([
      { at: 'label', set: { en: 'Shop', tr: 'Dükkan' } },
    ]);
  });

  it('keeps offline reading short: true for a week, days otherwise', () => {
    const off = appSettings('app: x\n');
    expect(appOps(off, 'offline', '7')).toEqual([{ at: 'offline', set: true }]);
    expect(appOps(off, 'offline', '14')).toEqual([{ at: 'offline', set: { days: 14 } }]);
    expect(appOps(off, 'offline', 'a week')).toMatch(/whole number/);
    expect(appSettings('offline: true\n').settings.offline).toBe('7');
    expect(appSettings('offline: { days: 3 }\n').settings.offline).toBe('3');
    expect(appOps(appSettings('offline: true\n'), 'offline', '')).toEqual([
      { at: 'offline', remove: true },
    ]);
  });

  it('names roles, and forgets the name with the role (D-376)', () => {
    const plain = appSettings('app: x\nroles: [clerk, boss]\n', 'tr');
    expect(roleOps(plain, 'boss', 'Patron', 'tr')).toEqual([
      { at: 'role_labels.boss', set: { tr: 'Patron' } },
    ]);
    const named = appSettings(
      'app: x\nroles: [clerk, boss]\nrole_labels:\n  boss: { en: Boss, tr: Patron }\n',
      'tr',
    );
    expect(named.roles['boss']).toMatchObject({ label: 'Patron' });
    expect(roleOps(named, 'boss', 'Müdür', 'tr')).toEqual([
      { at: 'role_labels.boss.tr', set: 'Müdür' },
    ]);
    expect(appOps(named, 'roles', 'clerk')).toEqual([
      { at: 'roles', set: ['clerk'] },
      { at: 'role_labels.boss', remove: true },
    ]);
  });

  it('gives a company a name first', () => {
    const none = appSettings('app: x\n');
    expect(companyOps(none, 'address', 'Main St 1')).toMatch(/needs a name/);
    expect(companyOps(none, 'name', 'Acme')).toEqual([{ at: 'company', set: { name: 'Acme' } }]);
    const acme = appSettings('company: { name: Acme, address: Main St 1 }\n');
    expect(companyOps(acme, 'name', '')).toMatch(/needs a name/);
    expect(companyOps(acme, 'address', '')).toEqual([{ at: 'company.address', remove: true }]);
    expect(companyOps(appSettings('company: { name: Acme }\n'), 'name', '')).toEqual([
      { at: 'company', remove: true },
    ]);
  });
});

describe('plain object and option settings (faz-19/02)', () => {
  const text = `object: t
icon: ticket
search: [a, b]
fields:
  s: { type: select, options: [open, { value: done, label: Done, tone: success }] }
  n: { type: int, sample: [1, 2] }
`;
  const rows = objectFields(text).rows;

  it('edits the object head', () => {
    const head = objectHead(text);
    expect(head.settings).toMatchObject({ icon: 'ticket', search: 'a|b', comments: '' });
    expect(objectSettingOps(head, 'icon', '')).toEqual([{ at: 'icon', remove: true }]);
    expect(objectSettingOps(head, 'search', 'a')).toEqual([{ at: 'search', set: ['a'] }]);
    expect(objectSettingOps(head, 'comments', 'false')).toEqual([{ at: 'comments', set: false }]);
    expect(objectSettingOps(head, 'comments', 'true')).toEqual([]);
    expect(objectSettingOps(objectHead('comments: false\n'), 'comments', 'true')).toEqual([
      { at: 'comments', remove: true },
    ]);
  });

  it('edits the label and tone of an option', () => {
    const s = rows[0]!;
    expect(optionRows(s, 'tr')).toEqual([
      { value: 'open', label: '', labelFallback: 'open', tone: '' },
      { value: 'done', label: '', labelFallback: 'Done', tone: 'success' },
    ]);
    expect(optionOps(s, 0, { tone: 'warning' })).toEqual([
      { at: 'fields.s.options.0', set: { value: 'open', tone: 'warning' } },
    ]);
    expect(optionOps(s, 1, { label: 'Bitti' }, 'tr')).toEqual([
      {
        at: 'fields.s.options.1',
        set: { value: 'done', label: { en: 'Done', tr: 'Bitti' }, tone: 'success' },
      },
    ]);
    expect(optionOps(s, 1, { label: 'Closed' })).toEqual([
      { at: 'fields.s.options.1', set: { value: 'done', label: 'Closed', tone: 'success' } },
    ]);
    expect(optionOps(s, 1, { label: '', tone: '' })).toEqual([
      { at: 'fields.s.options.1', set: 'done' },
    ]);
    expect(optionOps(s, 1, { label: 'Done' })).toEqual([]);
  });

  it('types sample values and flags', () => {
    expect(settingOps(rows[1]!, 'sample', '3|4')).toEqual([{ at: 'fields.n.sample', set: [3, 4] }]);
    expect(settingOps(rows[1]!, 'gt', '0')).toEqual([{ at: 'fields.n.gt', set: 0 }]);
    expect(settingOps(rows[1]!, 'hidden', 'true')).toEqual([{ at: 'fields.n.hidden', set: true }]);
  });
});

describe('app settings and option colors on screen (faz-19/02)', () => {
  const files = { 'app.yaml': read('app.yaml'), 'objects/item.yaml': read('objects/item.yaml') };
  const show = (path: string) =>
    render(
      <App
        source={fakeSource({
          model,
          roles: ['buyer'],
          signedIn: true,
          studio: { ok: true, summary: 'ok', diagnostics: [] },
          studioFiles: files,
        })}
        initialPath={path}
      />,
    );
  const save = async () => {
    const button = screen.getByRole('button', { name: 'Save' });
    await waitFor(() => expect(button).toHaveProperty('disabled', false));
    await userEvent.click(button);
    await screen.findByText('Saved.');
  };

  it('saves the app settings', async () => {
    show('/studio/app/settings');
    const days = await screen.findByRole('textbox', { name: /^Readable offline/ });
    await userEvent.type(days, '14');
    await userEvent.tab();
    await save();
    expect(appSettings(files['app.yaml']).settings.offline).toBe('14');
  });

  it('gives an option a color and an object an icon', async () => {
    show('/studio/object/item');
    await userEvent.selectOptions(
      await screen.findByRole('combobox', { name: 'Menu icon' }),
      'truck',
    );
    await userEvent.click(screen.getByRole('button', { name: 'unit Settings' }));
    const table = screen.getByRole('table', { name: 'unit Options' });
    await userEvent.selectOptions(
      within(table).getByRole('combobox', { name: 'unit kg Color' }),
      'warning',
    );
    await save();
    expect(objectHead(files['objects/item.yaml']).settings.icon).toBe('truck');
    const unit = objectFields(files['objects/item.yaml']).rows.find((r) => r.name === 'unit')!;
    expect(optionRows(unit).find((o) => o.value === 'kg')!.tone).toBe('warning');
  });
});

describe('currencies in the studio (faz-23/02b)', () => {
  const app = appSettings('app: x\ncurrency: EUR\n');
  it('lists other currencies and drops the rates with the last one', () => {
    expect(appOps(app, 'currencies', 'usd, eur gbp')).toEqual([
      { at: 'currencies', set: ['USD', 'GBP'] },
    ]);
    const two = appSettings('currency: EUR\ncurrencies: [USD]\nrates: fx\n');
    expect(appOps(two, 'currencies', '')).toEqual([
      { at: 'currencies', remove: true },
      { at: 'rates', remove: true },
    ]);
  });

  it('names the fields of a record and follows their renames', () => {
    const none = objectHead('object: t\n');
    expect(currencyOps(none, 'field', 'cur')).toEqual([{ at: 'currency', set: { field: 'cur' } }]);
    const head = objectHead('object: t\ncurrency: { field: cur, date: day }\n');
    expect(currencyOps(head, 'date', '')).toEqual([{ at: 'currency.date', remove: true }]);
    expect(currencyOps(head, 'field', '')).toEqual([{ at: 'currency', remove: true }]);
    expect(withTitle(head, [{ at: 'fields.day', rename: 'on' }])).toEqual([
      { at: 'fields.day', rename: 'on' },
      { at: 'currency.date', set: 'on' },
    ]);
    expect(withTitle(head, [{ at: 'fields.cur', remove: true }])).toEqual([
      { at: 'fields.cur', remove: true },
      { at: 'currency', remove: true },
    ]);
  });
});
