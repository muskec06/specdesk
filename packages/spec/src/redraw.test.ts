// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { redrawWorkflow, workflowLine } from './redraw.js';

const order = {
  fields: {
    status: {
      type: 'select',
      options: ['draft', { value: 'sent', label: 'On its way' }, 'paid', 'lost'],
      default: 'draft',
    },
  },
  workflow: {
    field: 'status',
    final: ['paid', 'lost'],
    locked: ['paid', 'lost'],
    amend: { from: ['lost'], roles: ['boss'] },
    transitions: {
      send: { from: 'draft', to: 'sent', roles: ['clerk'], label: 'Send' },
      pay: { from: ['sent', 'draft'], to: 'paid', roles: ['boss'], not_by: ['send', 'lose'] },
      lose: { from: 'sent', to: 'lost', if: 'total > 0', notify: [] },
    },
  },
};
const LINE = 'draft > send:sent | pay:paid, sent > pay:paid | lose:lost';
const drawn = (line: string, o: unknown = order) => {
  const r = redrawWorkflow(o, line);
  if (typeof r !== 'object') throw new Error(r);
  return r;
};

describe('the line of a workflow', () => {
  it('draws what is there, and changes nothing when it comes back', () => {
    expect(workflowLine(order)).toBe(LINE);
    expect(drawn(LINE)).toEqual({ ops: [], added: [], changed: [], gone: [], goneStates: [] });
    expect(workflowLine({ fields: {} })).toBeUndefined();
    expect(redrawWorkflow({ fields: {} }, 'a > b')).toBeUndefined();
  });

  it('draws ways back, steps that stay, two to one state, and states alone', () => {
    const of = (steps: Record<string, [string | string[], string]>, options: string[]) => ({
      fields: { s: { type: 'select', options } },
      workflow: {
        field: 's',
        transitions: Object.fromEntries(
          Object.entries(steps).map(([n, [from, to]]) => [n, { from, to }]),
        ),
      },
    });
    const same = (o: ReturnType<typeof of>, line: string | undefined) => {
      expect(workflowLine(o)).toBe(line);
      if (line) expect(drawn(line, o).ops).toEqual([]);
    };
    same(of({ go: ['a', 'b'], back: ['b', 'a'] }, ['a', 'b']), 'a > go:b > back:a');
    same(
      of({ go: ['a', 'b'], rush: ['a', 'b'], nudge: ['b', 'b'] }, ['a', 'b', 'c']),
      'a > go:b > nudge:b, a > rush:b, c',
    );
    same(of({ go: ['b', 'c'] }, ['a', 'b', 'c']), 'a, b > go:c');
    same(of({ go: ['a', 'x, y'] }, ['a', 'x, y']), undefined);
  });
});

describe('a workflow drawn again', () => {
  it('adds a state, and keeps what the other steps have', () => {
    const r = drawn('draft > send:sent > pack:packed > pay:paid, sent > lose:lost');
    expect(r.ops).toEqual([
      { at: 'fields.status.options.-', set: 'packed' },
      { at: 'fields.status.options.4', move: -2 },
      { at: 'workflow.transitions.pack', set: { from: 'sent', to: 'packed' } },
      { at: 'workflow.transitions.pay.from', set: 'packed' },
    ]);
    expect(r).toMatchObject({
      added: [
        'state packed',
        'step pack: sent -> packed (no roles: for all who may change the record)',
      ],
      changed: ['step pay: packed -> paid'],
      gone: [],
    });
  });

  it('takes a state out with all that names it, and says what goes', () => {
    const r = drawn('draft > send:sent > pay:paid, draft > pay:paid');
    expect(r.ops).toEqual([
      { at: 'fields.status.options.3', remove: true },
      { at: 'workflow.transitions.lose', remove: true },
      { at: 'workflow.final', set: ['paid'] },
      { at: 'workflow.locked', set: ['paid'] },
      { at: 'workflow.amend.from', remove: true },
      { at: 'workflow.transitions.pay.not_by', set: ['send'] },
    ]);
    expect(r.gone).toEqual(['step lose (if, notify)', 'state lost']);
    expect(r.goneStates).toEqual(['lost']);
  });

  it('knows a step without a name by where it leads', () => {
    // `pay` led from both; one of its states is another step now.
    expect(drawn('draft > sent > paid | lost').ops).toEqual([
      { at: 'workflow.transitions.pay.from', set: 'sent' },
    ]);
    expect(drawn('draft > sent > paid | lost > open').added).toEqual([
      'state open',
      'step open: paid | lost -> open (no roles: for all who may change the record)',
    ]);
    // Neither paid nor lost is an end then.
    expect(drawn('draft > sent > paid | lost > open').ops).toContainEqual({
      at: 'workflow.final',
      set: ['open'],
    });
  });

  it('starts where the line starts', () => {
    const r = drawn(`idea > plan:draft, ${LINE}`);
    expect(r.ops).toContainEqual({ at: 'fields.status.default', set: 'idea' });
    expect(r.ops.slice(0, 2)).toEqual([
      { at: 'fields.status.options.-', set: 'idea' },
      { at: 'fields.status.options.4', move: -4 },
    ]);
    const own = { ...order, workflow: { ...order.workflow, initial: 'draft' } };
    expect(drawn(`idea > plan:draft, ${LINE}`, own).ops).toContainEqual({
      at: 'workflow.initial',
      set: 'idea',
    });
  });

  it.each([
    ['open > closed', /^none of these states is in the workflow; it is: draft > send/],
    ['draft', /two states/],
    ['draft > Go:sent', /'Go' is not/],
    ['draft > sent, sent > New', /'New' is not/],
    ['draft > sent > sent', /leads to itself/],
    ['draft > lose:sent, sent > lose:lost', /name 'lose' leads to two/],
  ])('refuses %s', (line, why) => {
    expect(redrawWorkflow(order, line)).toMatch(why);
  });
});
