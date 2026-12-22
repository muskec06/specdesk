// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { StudioPlan } from '../model/studio.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const APP = resolve(import.meta.dirname, '../../../../examples/purchasing');
let model: SpecModel;

beforeAll(async () => {
  // Its own chunk: load it here, not within a find's second.
  await import('./studio.js');
  model = (await loadSpecDir(APP)).model!;
});
beforeEach(() => {
  localStorage.clear();
});

function setup(plan: StudioPlan) {
  const source = fakeSource({
    model,
    roles: ['buyer'],
    signedIn: true,
    studio: { ok: true, summary: 'ok purchasing', diagnostics: [] },
    studioFiles: {},
    studioPlan: plan,
  });
  let specCalls = 0;
  const spec = source.spec.bind(source);
  source.spec = () => {
    specCalls += 1;
    return spec();
  };
  render(<App source={source} initialPath="/studio" />);
  return { source, specCalls: () => specCalls };
}

describe('studio migration banner', () => {
  it('shows the plan, applies it and loads the new model', async () => {
    const { specCalls } = setup({
      ok: true,
      pending: true,
      applied: false,
      lines: ['+ column item.weight numeric'],
      summary: '1 change planned',
    });
    const db = await screen.findByRole('region', { name: 'Database' });
    expect(within(db).getByText('Spec changed, database not migrated.')).toBeTruthy();
    expect(within(db).getByLabelText('Migration plan').textContent).toBe(
      '+ column item.weight numeric',
    );
    expect(specCalls()).toBe(1);
    await userEvent.click(within(db).getByRole('button', { name: 'Apply' }));
    expect((await within(db).findByRole('status')).textContent).toBe('Applied: 1 changes applied');
    expect(within(db).queryByText('Spec changed, database not migrated.')).toBeNull();
    expect(specCalls()).toBe(2);
  });

  it('asks before destructive steps', async () => {
    setup({
      ok: false,
      pending: true,
      applied: false,
      lines: ['DB001 dropping column item.image loses data'],
      summary: '0 changes planned, 1 refused',
    });
    const db = await screen.findByRole('region', { name: 'Database' });
    const apply = within(db).getByRole('button', { name: 'Apply' });
    expect(apply).toHaveProperty('disabled', true);
    await userEvent.click(
      within(db).getByRole('checkbox', { name: 'Allow destructive steps (data is lost)' }),
    );
    expect(apply).toHaveProperty('disabled', false);
    await userEvent.click(apply);
    expect(await within(db).findByRole('status')).toBeTruthy();
  });

  it('stays hidden when the database is up to date', async () => {
    setup({ ok: true, pending: false, applied: false, lines: [], summary: 'no changes' });
    expect(await screen.findByRole('region', { name: 'Check' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Database' })).toBeNull();
  });
});
