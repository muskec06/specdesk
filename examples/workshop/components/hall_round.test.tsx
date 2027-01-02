// SPDX-License-Identifier: AGPL-3.0-or-later
/** A component that asks one route of the app and calls another (D-421); the test answers for them. */
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { SourceError, type DocLike } from '@specdesk/ui';
import { drawView, type Drawn, type DrawOptions } from '@specdesk/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as module from './hall_round.ts';
import view from './hall_round.tsx';

const round = { name: 'hall_round', module, view };
let model: SpecModel;
beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '..'))).model!;
});

let drawn: Drawn | undefined;
const draw = async (o: Omit<DrawOptions<module.Props>, 'model' | keyof typeof round>) =>
  (drawn = await drawView({ model, ...round, ...o }));
afterEach(() => drawn?.close());

const row = (more: Partial<module.Row>): module.Row => ({
  machine: 'm1',
  name: 'Press 1',
  open: 2,
  worst: 'stops',
  fault: 'f1',
  days: 3,
  ...more,
});
const records = (): Record<string, DocLike[]> => ({
  machine: [{ id: 'm1', record_name: 'm1', version: 1, name: 'Press 1' }],
  fault: [{ id: 'f1', record_name: 'F-1', version: 1, title: 'Oil leaks' }],
});
const say = (code: string, target: string, message: string) =>
  new SourceError(422, [{ target, code, message }]);

describe('hall_round', () => {
  it('shows what the route gives, links by their titles', async () => {
    const d = await draw({
      roles: ['fitter'],
      records: records(),
      props: { limit: 3 },
      routes: { next_repairs: () => [row({})] },
    });
    expect((await screen.findAllByRole('row')).map((r) => r.textContent)).toEqual([
      'MachineThe worstOpenDays',
      'Press 1It stands still Oil leaks23',
    ]);
    expect(d.source.calls).toContain('route next_repairs {"limit":3}');
    // Only the chief may call the other one.
    expect(screen.queryByRole('form')).toBeNull();
  });

  it('calls the route that writes, tells what came of it and asks the other again', async () => {
    let open = 0;
    const d = await draw({
      roles: ['chief'],
      records: records(),
      routes: {
        next_repairs: () => (open ? [row({ open })] : []),
        inspect_hall: () => ({ written: ++open, there: 4 }),
      },
    });
    expect(await screen.findByText('Nothing to repair.')).toBeDefined();
    const form = within(screen.getByRole('form'));
    await userEvent.selectOptions(form.getByLabelText('Hall'), 'South');
    await userEvent.type(form.getByLabelText('What to do'), 'Check the guard');
    await userEvent.click(form.getByRole('button', { name: 'Write the tasks' }));
    expect(await form.findByText('1 written, 4 had it already.')).toBeDefined();
    expect(d.source.writes).toEqual([
      'route inspect_hall {"hall":"south","title":"Check the guard"}',
    ]);
    expect(await screen.findByRole('link', { name: 'Press 1' })).toBeDefined();
  });

  it('says a refusal at its value, in words and in the language of the person', async () => {
    const refused = [
      say('DV001', 'inspect_hall.title', "'title' is required"),
      say('WS001', 'inspect_hall.due', 'O gün geçti'),
      say('PE001', 'inspect_hall', 'chief cannot call inspect_hall'),
    ];
    await draw({
      roles: ['chief'],
      lang: 'tr',
      routes: {
        next_repairs: () => [],
        inspect_hall: () => {
          throw refused.shift()!;
        },
      },
    });
    const send = await screen.findByRole('button', { name: 'İşleri yaz' });
    await userEvent.click(send);
    const title = screen.getByLabelText('Yapılacak iş');
    await waitFor(() => expect(title.getAttribute('aria-invalid')).toBe('true'));
    expect(screen.getByRole('alert').textContent).not.toMatch(/DV001|title/);
    await userEvent.click(send);
    expect((await screen.findByText('O gün geçti')).id).toBe(
      screen.getByLabelText('Son gün').getAttribute('aria-describedby'),
    );
    expect(title.getAttribute('aria-invalid')).toBeNull();
    await userEvent.click(send);
    await waitFor(() => expect(screen.getByRole('alert').textContent).not.toMatch(/geçti|PE001/));
  });

  it('shows nothing of a route to who may not call it, and says what a test left out', async () => {
    const d = await draw({ roles: ['sensor'], records: records() });
    await new Promise((done) => setTimeout(done, 50));
    expect(d.element.textContent).toBe('');
    await expect(draw({ roles: ['fitter'] })).rejects.toThrow('no answer of next_repairs');
  });
});
