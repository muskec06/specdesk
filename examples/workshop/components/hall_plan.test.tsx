// SPDX-License-Identifier: AGPL-3.0-or-later
/** The plan over sample records: a machine opens its work, and a new fault is counted at once. */
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { drawView, type Drawn } from '@specdesk/ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as module from './hall_plan.ts';
import view from './hall_plan.tsx';

let model: SpecModel;
beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '..'))).model!;
});
let drawn: Drawn | undefined;
afterEach(() => drawn?.close());

const machine = (id: string, name: string, more: object) => ({
  id,
  record_name: name,
  version: 1,
  name,
  hall: 'north',
  max_temperature: '75.0',
  max_speed: 2500,
  open_faults: 0,
  ...more,
});
const draw = async (role: string) =>
  (drawn = await drawView({
    model,
    name: 'hall_plan',
    module,
    view,
    roles: [role],
    signals: {
      temperature: { m1: 61.5, m2: 80 },
      speed: { m1: 1200, m2: 900 },
    },
    records: {
      machine: [
        machine('m1', 'Press 1', { place_x: '3.2', place_y: '2.5', open_faults: 1 }),
        machine('m2', 'Saw 1', { hall: 'south', place_x: null, place_y: null }),
      ],
      fault: [
        {
          id: 'f1',
          record_name: 'F-1',
          version: 1,
          title: 'Belt slips',
          machine: 'm1',
          weight: 'runs',
          status: 'reported',
        },
      ],
    },
  }));

describe('hall_plan', () => {
  it('stands machines at their place and keeps one without a place apart', async () => {
    await draw('chief');
    const press = await screen.findByRole('button', { name: /^Press 1 ?Runs ?61.5 °C/ });
    expect(press.style.left).not.toBe('');
    const saw = screen.getByRole('button', { name: /^Saw 1 ?Too hot ?80.0 °C/ });
    expect(saw.style.left).toBe('');
    expect(screen.getByText('Without a place')).toBeTruthy();
  });

  it('runs the next step and counts a new fault, by keyboard alone', async () => {
    const d = await draw('fitter');
    const user = userEvent.setup();
    const press = await screen.findByRole('button', { name: /^Press 1.*open faults: ?1$/ });
    press.focus();
    await user.keyboard('{Enter}');
    const panel = await screen.findByRole('region', { name: 'Press 1' });
    await user.click(
      await within(panel).findByRole('button', { name: 'Start the repair: Belt slips' }),
    );
    await within(panel).findByRole('button', { name: 'Repaired: Belt slips' });
    await user.type(within(panel).getByLabelText('What is wrong'), 'Oil leaks{Enter}');
    await screen.findByRole('button', { name: /^Press 1.*open faults: ?2$/ });
    expect(d.source.writes).toHaveLength(2);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Press 1' })).toBeNull());
    expect(document.activeElement).toBe(press);
  });
});

describe('fit', () => {
  const size = { width: 24, depth: 15 };
  it('turns the halls where that makes them larger, and never below what can be read', () => {
    expect(module.fit({ width: 1920, height: 900 }, 2, size)).toMatchObject({
      across: 2,
      turned: false,
    });
    expect(module.fit({ width: 1000, height: 640 }, 2, size)).toMatchObject({
      across: 2,
      turned: true,
    });
    expect(module.fit({ width: 380, height: 500 }, 2, size)).toEqual({
      across: 1,
      turned: true,
      scale: 23,
    });
  });
});
