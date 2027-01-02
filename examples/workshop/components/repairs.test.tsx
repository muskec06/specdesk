// SPDX-License-Identifier: AGPL-3.0-or-later
/** The component over sample records, without a server and without a browser. */
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { SourceError, type DocLike } from '@specdesk/ui';
import { drawView, type Drawn, type DrawOptions } from '@specdesk/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as module from './repairs.ts';
import view from './repairs.tsx';

const repairs = { name: 'repairs', module, view };
let model: SpecModel;
beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '..'))).model!;
});

let drawn: Drawn | undefined;
const draw = async (o: DrawOptions<module.Props>) => (drawn = await drawView(o));
afterEach(() => drawn?.close());

const fault = (id: string, more: object): DocLike => ({
  id,
  record_name: id,
  version: 1,
  title: id,
  machine: 'm1',
  weight: 'runs',
  status: 'reported',
  ...more,
});
const records = () => ({
  machine: [{ id: 'm1', record_name: 'm1', version: 1, name: 'Press 1' }],
  fault: [
    fault('Belt slips', {}),
    fault('Oil leaks', { weight: 'stops', status: 'repair' }),
    fault('Old one', { status: 'done' }),
  ],
});

describe('repairs', () => {
  it('reads records with the titles of their links and runs a step', async () => {
    const d = await draw({
      model,
      ...repairs,
      roles: ['fitter'],
      records: records(),
    });
    const cards = await screen.findAllByRole('listitem');
    expect(cards.map((c) => c.textContent)).toEqual([
      'Oil leaksIt stands stillPress 1 · In repairRepaired',
      'Belt slipsIt still runsPress 1 · ReportedStart the repair',
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Start the repair: Belt slips' }));
    await screen.findByRole('button', { name: 'Repaired: Belt slips' });
    expect(d.source.writes).toEqual(['transition fault Belt slips start 1']);
  });

  it('asks before a step that ends the record, in the language of the person', async () => {
    const d = await draw({
      model,
      ...repairs,
      roles: ['chief'],
      lang: 'tr',
      records: records(),
    });
    const button = await screen.findByRole('button', { name: 'Onarıldı: Oil leaks' });
    await userEvent.click(button);
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Vazgeç' }),
    );
    expect(d.source.writes).toEqual([]);
    await userEvent.click(button);
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Onarıldı' }),
    );
    await waitFor(() => expect(screen.queryByText('Oil leaks')).toBeNull());
    expect(d.source.writes).toEqual(['transition fault Oil leaks finish 1']);
  });

  it('has no button for a role without the step, and nothing for one that may not read', async () => {
    const d = await draw({
      model,
      ...repairs,
      roles: ['sensor'],
      records: records(),
    });
    // What was asked is answered, and the page is still empty.
    await new Promise((done) => setTimeout(done, 50));
    expect(d.source.calls.filter((c) => c.startsWith('fault'))).toEqual([]);
    expect(d.element.textContent).toBe('');
  });

  it('says in words what was refused, and reads the record again', async () => {
    const d = await draw({
      model,
      ...repairs,
      roles: ['fitter'],
      records: records(),
    });
    const button = await screen.findByRole('button', { name: 'Start the repair: Belt slips' });
    d.source.failures.set(
      'Belt slips',
      new SourceError(422, [
        { target: 'fault.fitter', code: 'DV001', message: "'fitter' is required" },
      ]),
    );
    const before = d.source.calls.length;
    await userEvent.click(button);
    expect((await screen.findByRole('alert')).textContent).toMatch(/Fitter/);
    expect(screen.getByRole('alert').textContent).not.toMatch(/DV001/);
    await waitFor(() => expect(d.source.calls.length).toBeGreaterThan(before));
  });
});
