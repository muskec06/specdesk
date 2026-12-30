// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { modelFor } from './field-access.js';
import { loadSpec } from './load.js';

const load = (...blocks: string[]) =>
  loadSpec([
    {
      path: 'app.yaml',
      text: `app: plant
roles: [chief, guest]
signals:
  heat: { type: decimal, of: machine, read: [chief], write: [chief] }
  queue: { type: int, read: [chief, guest], write: [chief] }
  mode: { type: select, options: [on, off], read: [chief], write: [chief] }
`,
    },
    {
      path: 'objects/machine.yaml',
      text: 'object: machine\nfields: { name: text }\npermissions: { chief: all, guest: [read] }\n',
    },
    {
      path: 'views/_app.yaml',
      text: `pages:\n  home:\n    type: dashboard\n    blocks:\n${blocks.map((b) => `      - ${b}\n`).join('')}`,
    },
  ]);
const says = (block: string) =>
  load(block).diagnostics.map((d) => `${d.code} ${d.message}${d.hint ? ` (${d.hint})` : ''}`);

describe('kpi and chart with signal (faz-33/04)', () => {
  it('are blocks of their own', () => {
    const { model, diagnostics } = load(
      "kpi: { signal: heat, filter: name=Press, marks: { danger: '>80' } }",
      'kpi: { signal: queue, key: desk, label: Desk }',
      'chart: { signal: heat, chart: hbar, limit: 5 }',
      'chart: { signal: queue, chart: line, key: desk, span: 4 }',
    );
    expect(diagnostics).toEqual([]);
    expect(model!.pages![0]!.blocks).toMatchObject([
      { kind: 'signal', show: 'number', object: 'machine', filter: 'name=Press', span: 1 },
      { show: 'number', key: 'desk', label: { en: 'Desk' }, grow: true },
      { show: 'hbar', limit: 5, span: 2 },
      { show: 'line', signal: 'queue', span: 4 },
    ]);
    // Who may not read a signal does not learn of the block.
    const mine = modelFor(model!, ['guest']).pages![0]!.blocks;
    expect(mine.map((b) => b.kind === 'signal' && b.signal)).toEqual(['queue', 'queue']);
  });

  it('take a limit from a field of the record, for those who may read it (D-344)', () => {
    const plant = (marks: string) =>
      loadSpec([
        {
          path: 'app.yaml',
          text: 'app: plant\nroles: [chief, guest]\nsignals: { heat: { type: int, of: machine, write: [chief] } }\n',
        },
        {
          path: 'objects/machine.yaml',
          text: 'object: machine\nfields: { name: text, max: { type: int, read: [chief] } }\npermissions: { chief: all, guest: [read] }\n',
        },
        {
          path: 'views/_app.yaml',
          text: `pages: { home: { type: dashboard, blocks: [{ chart: { signal: heat, chart: bar, marks: ${marks} } }] } }\n`,
        },
      ]);
    const { model, diagnostics } = plant("{ danger: '>max', warning: '>70' }");
    expect(diagnostics).toEqual([]);
    const seen = (role: string) => modelFor(model!, [role]).pages![0]!.blocks[0];
    expect(seen('chief')).toMatchObject({ marks: { danger: '>max', warning: '>70' } });
    expect(JSON.stringify(seen('guest'))).not.toContain('max');
    expect(seen('guest')).toMatchObject({ marks: { warning: '>70' } });
    const wrong = (marks: string) => plant(marks).diagnostics.map((d) => `${d.code} ${d.message}`);
    expect(wrong("{ danger: '>mix' }")).toEqual(["VW002 unknown field 'mix'"]);
    expect(wrong("{ danger: '>name' }")[0]).toMatch(/^VW003 'name' is text; a limit is a number/);
    expect(says("kpi: { signal: queue, key: a, marks: { danger: '>max' } }")[0]).toMatch(
      /^VW004 queue is of no object, so 'max' is no limit/,
    );
  });

  it('say what is wrong', () => {
    expect(says('kpi: { signal: hea, key: x }')[0]).toMatch(/^VW001 unknown signal 'hea' .*heat/);
    expect(says('kpi: { signal: heat }')).toEqual([
      'VW004 which value of heat? it has one for each machine (filter: name=<..> (the first that matches), or key: <id>)',
    ]);
    expect(says('kpi: { signal: queue }')).toEqual([
      'VW004 which value of queue? it has one for each key (key: <text>, as its source names it)',
    ]);
    const named = load(
      'kpi: { signal: queue }',
      'section: { label: More, blocks: [{ kpi: { signal: queue, key: gate } }] }',
      'chart: { signal: queue, chart: line, key: desk }',
    ).diagnostics;
    expect(named.map((d) => d.hint)).toEqual(['key: <text>; shown elsewhere: gate, desk']);
    expect(says('kpi: { signal: heat, key: Press }')[0]).toMatch(/'Press' is not the id of a mach/);
    expect(says('kpi: { signal: heat, filter: nam=x }')[0]).toMatch(/nam/);
    expect(says('kpi: { signal: queue, key: a, filter: x=1 }')[0]).toMatch(/is of no object/);
    expect(says('chart: { signal: mode, chart: bar }')[0]).toMatch(/needs numbers; mode is select/);
    expect(says("kpi: { signal: mode, key: a, marks: { danger: '>1' } }")[0]).toMatch(
      /limits of a/,
    );
    expect(says('chart: { signal: queue, chart: bar, key: a }')[0]).toMatch(/bar shows many keys/);
    expect(says('chart: { signal: queue, chart: line, key: a, limit: 3 }')[0]).toMatch(/one key/);
    expect(says('chart: { signal: queue, chart: donut }')).toHaveLength(1);
    expect(says('kpi: { signal: queue, key: a, measure: count }')).toHaveLength(1);
    expect(says('kpi: { signal: queue, key: a, span: 5 }')).toHaveLength(1);
    expect(
      says("kpi: { signal: queue, key: a, marks: { danger: '>1', warning: '>2' } }")[0],
    ).toMatch(/^VW019/);
  });
});
