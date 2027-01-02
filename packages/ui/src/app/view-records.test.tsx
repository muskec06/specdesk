// SPDX-License-Identifier: AGPL-3.0-or-later
/** Views that read and change records (D-417), drawn by what apps get for their own tests. */
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { clearComponents, registerComponent } from '../model/components.js';
import { SourceError } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { drawView, type Drawn, type DrawOptions } from '../testing/draw-view.js';
import {
  clearComponentViews,
  registerComponentView,
  type ComponentViewProps,
} from './component-view.js';
import { App } from './app.js';
import { Problems, Steps, useActions, useRecord, useRecords } from './view-records.js';

const at = (name: string) => resolve(import.meta.dirname, '../../../../examples', name);
let workshop: SpecModel;
let purchasing: SpecModel;

beforeAll(async () => {
  workshop = (await loadSpecDir(at('workshop'))).model!;
  purchasing = (await loadSpecDir(at('purchasing'))).model!;
});

let drawn: Drawn | undefined;
const draw = async (o: DrawOptions<Record<string, unknown>>) => (drawn = await drawView(o));
afterEach(() => {
  drawn?.close();
  clearComponents();
  clearComponentViews();
});

const records = () => ({
  machine: [{ id: 'm1', record_name: 'm1', version: 1, name: 'Press 1' }],
});

describe('steps that need others', () => {
  const Desk = ({ props }: ComponentViewProps) => {
    const { record, title, steps, approvals } = useRecord('purchase_order', String(props['id']));
    return record ? (
      <div>
        <h3>{title}</h3>
        <p data-testid="steps">
          {steps.map((s) => `${s.name}:${s.allowed ? 'yes' : 'no'}`).join()}
        </p>
        <p data-testid="agreed">{approvals.map((a) => `${a.have}/${a.need}`).join()}</p>
        <Steps object="purchase_order" record={record} />
      </div>
    ) : null;
  };
  const desk = {
    name: 'desk',
    module: {
      props: { id: 'string', what: 'object' },
      writes: ['what'],
      text: () => 'the desk',
    },
    view: Desk,
    props: { id: 'p1', what: 'purchase_order' },
  };
  const order = { id: 'p1', record_name: 'PO-1', version: 3 };

  it('approve, or say for whom it waits', async () => {
    const wf = purchasing.objects.find((o) => o.name === 'purchase_order')!.workflow!;
    const step = wf.transitions.find((x) => x.name === 'approve')!;
    const model = structuredClone(purchasing);
    model.objects
      .find((o) => o.name === 'purchase_order')!
      .workflow!.transitions.find((x) => x.name === 'approve')!.approvals = { need: 2 };
    const d = await draw({
      ...desk,
      model,
      roles: step.roles,
      records: { purchase_order: [{ ...order, [wf.field]: step.from[0], grand_total: '10.00' }] },
    });
    d.source.transitions = () =>
      Promise.resolve([
        {
          name: 'approve',
          to: step.to,
          blockers: [{ code: 'DV027', message: 'you approved it' }],
          approvals: { have: 1, need: 2, mine: true, missing: [], given: [] },
        } as never,
      ]);
    await screen.findByTestId('steps');
    await waitFor(() => expect(screen.getByTestId('agreed').textContent).toBe('1/2'));
    expect(screen.getByTestId('steps').textContent).toContain('approve:no');
    expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
    expect(screen.getByText(/^Approve: /)).toBeTruthy();
  });
});

describe('actions', () => {
  const View = () => {
    const { rows } = useRecords('machine', 'sort=name');
    const a = useActions('machine');
    return (
      <div>
        {rows.map((r) => (
          <p key={r.id}>
            <span>{String(r['name'])}</span>
            <button onClick={() => void a.change(r, { name: 'Press 9' })}>rename</button>
            <button onClick={() => void a.remove(r)}>remove</button>
          </p>
        ))}
        {a.mayCreate ? <button onClick={() => void a.create({ name: 'Saw' })}>add</button> : null}
        <Problems of={a.problems} />
        <output>{a.problems.map((p) => p.field).join()}</output>
      </div>
    );
  };
  const wall = (writes?: string[]) => ({
    model: workshop,
    name: 'wall',
    module: { props: {}, text: () => 'text form', ...(writes ? { writes } : {}) },
    view: View,
    records: records(),
  });

  it('create, change and remove, and the rows follow', async () => {
    const d = await draw({ ...wall(['machine']), roles: ['chief'] });
    await userEvent.click(await screen.findByText('rename'));
    await screen.findByText('Press 9');
    await userEvent.click(screen.getByText('add'));
    await screen.findByText('Saw');
    await userEvent.click(screen.getAllByText('remove')[0]!);
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }),
    );
    await waitFor(() => expect(screen.queryByText('Press 9')).toBeNull());
    expect(d.source.writes.map((w) => w.split(' ')[0])).toEqual(['update', 'insert', 'remove']);
  });

  it('name the field of a refusal', async () => {
    const d = await draw({ ...wall(['machine']), roles: ['chief'] });
    d.source.failures.set(
      'm1',
      new SourceError(422, [
        { target: 'machine.name', code: 'DV001', message: "'name' is required" },
      ]),
    );
    await userEvent.click(await screen.findByText('rename'));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('name'));
  });

  it('offer nothing to make to who may not', async () => {
    await draw({ ...wall(['machine']), roles: ['fitter'] });
    await screen.findByText('Press 1');
    expect(screen.queryByText('add')).toBeNull();
  });

  it('are refused to a component that does not say what it writes', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await draw({ ...wall(), roles: ['chief'] });
    expect(await screen.findByText('text form')).toBeTruthy();
    expect(JSON.stringify(quiet.mock.calls.map((c) => String(c[0]) + String(c[1])))).toMatch(
      /writes = \['machine'\]/,
    );
    quiet.mockRestore();
  });
});

it('a list of a view follows the filters of its page', async () => {
  registerComponent('repairs', { props: {}, text: () => '' });
  registerComponentView('repairs', () => {
    const { rows } = useRecords('fault', 'status[ne]=done');
    return <p data-testid="rows">{rows.map((r) => r.id).join()}</p>;
  });
  const fault = (id: string, hall: string) => ({
    ...{ id, record_name: id, version: 1, title: id, status: 'reported' },
    hall,
  });
  window.history.replaceState(null, '', '/p/home?hall=south');
  const source = fakeSource({
    model: workshop,
    roles: ['chief'],
    signedIn: true,
    records: { machine: [], fault: [fault('a', 'north'), fault('b', 'south')] },
  });
  render(<App source={source} />);
  await waitFor(() => expect(screen.getByTestId('rows').textContent).toBe('b'));
  expect(source.calls).toContain('fault?status[ne]=done&hall=south');
});
