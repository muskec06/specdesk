// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSpec, loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FieldRow, PatchOp } from '../model/object-editor.js';
import {
  firstSides,
  followRules,
  followUnique,
  renderUnique,
  uniqueOf,
  refsOf,
  renderRules,
  rightsFor,
  ruleOps,
  rulesOf,
  sidesOf,
  withLeft,
  type RuleRow,
} from '../model/check-editor.js';
import { sayIssue } from '../model/say-error.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const APP = resolve(import.meta.dirname, '../../../../examples/purchasing');
const PATH = 'objects/purchase_order.yaml';
const yaml = readFileSync(resolve(APP, PATH), 'utf8');
let model: SpecModel;

beforeAll(async () => {
  await import('./studio.js');
  model = (await loadSpecDir(APP)).model!;
});
beforeEach(() => {
  localStorage.clear();
});

const rule = (name: string, must: string, field = ''): RuleRow => ({
  name,
  must,
  field,
  message: { en: 'No' },
  problems: [],
});

describe('rules between fields as rows', () => {
  const f = (name: string, type: string, settings: Record<string, string> = {}) =>
    ({ name, type, settings }) as unknown as FieldRow;
  const fields = [
    f('title', 'text'),
    f('starts', 'date'),
    f('ends', 'datetime'),
    f('people', 'int'),
    f('places', 'decimal'),
    f('from_house', 'link', { to: 'house' }),
    f('to_house', 'link', { to: 'house' }),
    f('owner', 'link', { to: 'user' }),
    f('open', 'bool'),
  ];

  it('shows two fields as pickers and the rest as a formula', () => {
    expect(sidesOf('ends>=starts')).toEqual({ left: 'ends', op: '>=', right: 'starts' });
    expect(sidesOf('starts >= today()')).toEqual({ left: 'starts', op: '>=', right: 'today()' });
    for (const x of ['room != null', "a != 'b' or c > d", 'a + b < c', 'sum(lines.qty) > a', 'a'])
      expect(sidesOf(x)).toBeUndefined();
  });

  it('compares what can be compared', () => {
    expect(rightsFor('starts', fields)).toEqual(['ends', 'today()']);
    expect(rightsFor('ends', fields)).toEqual(['starts', 'now()']);
    expect(rightsFor('people', fields)).toEqual(['places']);
    expect(rightsFor('from_house', fields)).toEqual(['to_house']);
    expect(rightsFor('owner', fields)).toEqual([]);
    expect(firstSides(fields)).toEqual({ left: 'ends', op: '>=', right: 'starts' });
    expect(withLeft(firstSides(fields)!, 'from_house', fields)).toEqual({
      left: 'from_house',
      op: '!=',
      right: 'to_house',
    });
    expect(firstSides([f('open', 'bool')])).toBeUndefined();
  });

  it('follows a renamed field, and names the rules that go with one', () => {
    const all = [
      rule('order', 'ends >= starts', 'ends'),
      rule('text', "title != 'ends' and count(lines) > 0"),
      rule('rows', 'sum(lines.qty) <= places', 'ends'),
    ];
    expect(refsOf(all[1]!.must)).toEqual(['title', 'lines']);
    expect(followRules(all, [{ at: 'fields.ends', rename: 'until' }])).toEqual({
      ops: [
        { at: 'checks.order', set: { must: 'until >= starts', message: 'No', field: 'until' } },
        {
          at: 'checks.rows',
          set: { must: 'sum(lines.qty) <= places', message: 'No', field: 'until' },
        },
      ],
      lost: [],
    });
    expect(
      followRules(all, [{ at: 'fields.lines.fields.qty', rename: 'amount' }]).ops,
    ).toMatchObject([{ set: { must: 'sum(lines.amount) <= places' } }]);
    expect(followRules(all, [{ at: 'fields.ends', remove: true }])).toEqual({
      ops: [
        { at: 'checks.order', remove: true },
        { at: 'checks.rows', set: { must: 'sum(lines.qty) <= places', message: 'No' } },
      ],
      lost: ['order'],
    });
    const none = followRules(all, [
      { at: 'fields.ends', remove: true },
      { at: 'fields.lines', remove: true },
    ]);
    expect(none.lost).toEqual(['order', 'text', 'rows']);
    expect(none.ops.at(-1)).toEqual({ at: 'checks', remove: true });
    expect(followRules(all, [{ at: 'fields.owner', remove: true }]).ops).toEqual([]);
  });

  it('keeps a rule about other records, and it follows its fields', () => {
    const text =
      'checks:\n  free:\n    none: booking\n    where: room={room}&day={day}\n    on: [book]\n    message: { en: Taken, tr: Dolu }\n';
    const rows = rulesOf(text);
    expect(renderRules(rows, 'tr')).toBe(
      'rules:\n  free: none booking where room={room}&day={day} on book — Dolu',
    );
    const set = {
      none: 'booking',
      where: 'room={hall}&day={day}',
      on: ['book'],
      message: { en: 'Taken', tr: 'Dolu' },
    };
    expect(followRules(rows, [{ at: 'fields.room', rename: 'hall' }])).toEqual({
      ops: [{ at: 'checks.free', set }],
      lost: [],
    });
    expect(followRules(rows, [{ at: 'fields.day', remove: true }]).lost).toEqual(['free']);
    const { model: m } = loadSpec([
      { path: 'app.yaml', text: 'app: a\nlanguages: [en, tr]\nroles: [r]\n' },
      {
        path: 'objects/booking.yaml',
        text: `object: booking\nfields: { room: text, day: date }\npermissions: { r: all }\n${text.replace('    on: [book]\n', '')}`,
      },
    ]);
    const issue = { target: 'booking.room', code: 'DV029', message: 'Taken' };
    expect(sayIssue(issue, 'tr', m!.objects)).toBe('Dolu');
  });

  it('writes what the spec takes, and shows it as text', () => {
    expect(ruleOps([], 'a', rule('a', 'x < y'))).toEqual([
      { at: 'checks', set: { a: { must: 'x < y', message: 'No' } } },
    ]);
    const { diagnostics } = loadSpec([
      { path: 'app.yaml', text: 'app: a\nroles: [r]\n' },
      {
        path: 'objects/b.yaml',
        text: 'object: b\nfields: { x: int, y: int }\npermissions: { r: all }\nchecks:\n  one: { must: x < y, message: No, field: y }\n  two:\n    must: x < z\n    message: No\n',
      },
    ]);
    const rows = rulesOf(
      'checks:\n  one: { must: x < y, message: No, field: y }\n  two:\n    must: x < z\n    message: No\n',
      diagnostics.map((d) => ({ ...d, hint: '', line: d.line - 3 })),
    );
    expect(rows.map((r) => r.problems.map((p) => p.code))).toEqual([[], ['EX002']]);
    expect(renderRules(rows, 'tr')).toBe('rules:\n  one: x < y at y — No\n  two: x < z — No');
  });
});

describe('rules between fields in the studio', () => {
  const setup = (files: Record<string, string>, broken = vi.fn(() => Promise.resolve([]))) => {
    const source = fakeSource({
      model,
      roles: ['buyer'],
      signedIn: true,
      studio: { ok: true, summary: 'ok purchasing', diagnostics: [] },
      studioFiles: files,
      studioBroken: broken,
    });
    render(<App source={source} initialPath="/studio/object/purchase_order" />);
  };
  const region = () => screen.findByRole('region', { name: 'Rules between fields' });
  const save = async () => {
    const button = () =>
      within(screen.getByRole('region', { name: 'Fields' })).getByRole('button', { name: 'Save' });
    await waitFor(() => expect(button()).toHaveProperty('disabled', false));
    button().focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByText('Saved.')).toBeTruthy();
  };

  it('makes, changes and takes away a rule by keyboard', async () => {
    const files = { [PATH]: yaml };
    const broken = vi.fn((_: string, ops: PatchOp[]) =>
      Promise.resolve(
        JSON.stringify(ops).includes('delivery_date >= order_date')
          ? [{ check: 'delivery_date_order_date', count: 3, example: 'PO-2026-0007' }]
          : [],
      ),
    );
    setup(files, broken as never);
    const part = await region();
    const field = (role: string, name: string) => within(part).getByRole(role, { name });
    const free = async () => {
      // An edit is checked a moment later, and the boxes are drawn again with it.
      await new Promise((r) => setTimeout(r, 50));
      await waitFor(() =>
        expect(field('button', 'Add rule').closest('fieldset')).toHaveProperty('disabled', false),
      );
    };
    const on = async (el: HTMLElement, keys: string) => {
      el.focus();
      expect(document.activeElement).toBe(el);
      await userEvent.keyboard(keys);
      await free();
    };
    expect(within(part).getByText(/No value is checked/)).toBeTruthy();
    await on(field('button', 'Add rule'), '{Enter}');
    const name = 'delivery_date_order_date';
    await within(part).findByRole('group', { name });
    // How many records it would find is told before anything is saved.
    expect(await within(part).findByText(/3 records break this rule.*PO-2026-0007/)).toBeTruthy();
    expect(files[PATH]).toBe(yaml);
    await save();
    expect(rulesOf(files[PATH])).toMatchObject([
      {
        name,
        must: 'delivery_date >= order_date',
        message: {
          en: 'Delivery date and Order date do not fit together',
          tr: 'Teslim tarihi ile Sipariş tarihi birbirine uymuyor',
        },
        field: '',
      },
    ]);

    await userEvent.selectOptions(field('combobox', `${name} Must be`), 'after');
    await free();
    await on(
      field('textbox', `${name} Message (en)`),
      '{Control>}a{/Control}Deliver after the order day{Tab}',
    );
    // What was typed stays in its box while the edit is checked, and after it.
    expect(field('textbox', `${name} Message (en)`)).toHaveProperty(
      'value',
      'Deliver after the order day',
    );
    await userEvent.selectOptions(field('combobox', `${name} Compared with`), 'today');
    await free();
    await userEvent.selectOptions(field('combobox', `${name} Shown at`), 'Order date');
    await free();
    await on(field('textbox', `${name} Name`), '{Control>}a{/Control}Late delivery{Tab}');
    await save();
    expect(rulesOf(files[PATH])).toMatchObject([
      {
        name: 'late_delivery',
        must: 'delivery_date > today()',
        message: { en: 'Deliver after the order day' },
        field: 'order_date',
      },
    ]);

    // More than two sides: the same rule as its formula.
    await on(field('button', 'late_delivery As a formula'), '{Enter}');
    await on(
      field('textbox', 'late_delivery Must be true'),
      "{Control>}a{/Control}status != 'sent' or delivery_date != null{Tab}",
    );
    // The last words cannot be emptied, one language can.
    await on(
      field('textbox', 'late_delivery Message (tr)'),
      '{Control>}a{/Control}{Backspace}{Tab}',
    );
    await on(
      field('textbox', 'late_delivery Message (en)'),
      '{Control>}a{/Control}{Backspace}{Tab}',
    );
    expect(field('textbox', 'late_delivery Message (en)')).toHaveProperty(
      'value',
      'Deliver after the order day',
    );
    await save();
    expect(files[PATH]).toContain("status != 'sent' or delivery_date != null");
    expect(rulesOf(files[PATH])[0]!.message).toEqual({ en: 'Deliver after the order day' });
    await on(field('button', 'late_delivery Remove'), '{Enter}');
    await save();
    expect(files[PATH]).not.toContain('checks');
  }, 30_000);

  it('says which rules go with a field', async () => {
    const files = {
      [PATH]: `${yaml}\nchecks:\n  in_order: { must: delivery_date >= order_date, message: No }\n`,
    };
    setup(files);
    const part = await region();
    await within(part).findByRole('group', { name: 'in_order' });
    const fields = screen.getByRole('region', { name: 'Fields' });
    await userEvent.click(within(fields).getByRole('button', { name: 'delivery_date Remove' }));
    expect(await within(part).findByText('Goes with its field: in_order')).toBeTruthy();
    await userEvent.click(within(fields).getByRole('button', { name: 'Discard' }));
    await within(part).findByRole('group', { name: 'in_order' });
    expect(within(part).queryByText(/Goes with its field/)).toBeNull();
  });

  it('makes a group of fields unique together, and one goes with its field', async () => {
    const files = { [PATH]: yaml };
    const broken = vi.fn(() =>
      Promise.resolve([{ check: 'unique supplier, order_date', count: 2, example: 'PO-1, PO-2' }]),
    );
    setup(files, broken as never);
    const part = await screen.findByRole('region', { name: 'Unique together' });
    const click = async (name: string) => {
      const b = () => within(part).getByRole('button', { name });
      await waitFor(() => expect(b().closest('fieldset')).toHaveProperty('disabled', false));
      await userEvent.click(b());
    };
    await click('Add group');
    expect(await within(part).findByText(/2 records share these values.*PO-1, PO-2/)).toBeTruthy();
    await save();
    expect(uniqueOf(files[PATH]!)).toEqual([{ fields: ['supplier', 'order_date'], problems: [] }]);
    const fields = screen.getByRole('region', { name: 'Fields' });
    await waitFor(() =>
      expect(within(fields).getByRole('button', { name: 'supplier Remove' })).toBeTruthy(),
    );
    await userEvent.click(within(fields).getByRole('button', { name: 'supplier Remove' }));
    expect(await screen.findByText(/Goes with its field: .*supplier \+ order_date/)).toBeTruthy();
    expect(within(part).getByText('Two records may have the same values.')).toBeTruthy();
  }, 30_000);

  it('gives a text a pattern and the words for it', async () => {
    const file = 'objects/supplier.yaml';
    const files = { [file]: readFileSync(resolve(APP, file), 'utf8') };
    const source = fakeSource({
      model,
      roles: ['buyer'],
      signedIn: true,
      studio: { ok: true, summary: 'ok purchasing', diagnostics: [] },
      studioFiles: files,
    });
    render(<App source={source} initialPath="/studio/object/supplier" />);
    await userEvent.click(await screen.findByRole('button', { name: /^tax_id settings$/i }));
    await userEvent.type(
      screen.getByRole('textbox', { name: /^tax_id pattern$/i }),
      '[[A-Z]+{Tab}',
    );
    const words = await screen.findByRole('textbox', {
      name: 'tax_id What people read when it does not fit',
    });
    await waitFor(() => expect(words.closest('fieldset')?.disabled ?? false).toBe(false));
    await userEvent.type(words, 'Capital letters{Tab}');
    await save();
    expect(files[file]).toContain('pattern: "[A-Z]+"');
    expect(files[file]).toContain('pattern_message: Capital letters');
  }, 30_000);
});

describe('fields unique together as rows', () => {
  const text = 'object: x\nfields: { a: text, b: date, c: text }\nunique: [[a, b], [b, c]]\n';
  it('follow a renamed field, and go with a deleted one', () => {
    expect(followUnique(text, [{ at: 'fields.b', rename: 'day' }])).toEqual({
      ops: [
        {
          at: 'unique',
          set: [
            ['a', 'day'],
            ['day', 'c'],
          ],
        },
      ],
      lost: [],
    });
    expect(followUnique(text, [{ at: 'fields.a', remove: true }])).toEqual({
      ops: [{ at: 'unique', set: [['b', 'c']] }],
      lost: ['a + b'],
    });
    expect(followUnique(text, [{ at: 'fields.b', remove: true }]).ops).toEqual([
      { at: 'unique', remove: true },
    ]);
    expect(followUnique('object: x\n', [{ at: 'fields.b', remove: true }]).ops).toEqual([]);
    expect(renderUnique(uniqueOf(text))).toBe('unique together: a + b\nunique together: b + c');
  });
});
