// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { formatDiagnostic, loadSpec } from './index.js';
import { optionTones, type OptionTone } from './tone.js';

const field = (...options: (string | [string, OptionTone])[]) => ({
  name: 'status',
  options: options.map((o) =>
    typeof o === 'string' ? { value: o, label: {} } : { value: o[0], label: {}, tone: o[1] },
  ),
});

describe('optionTones (D-203)', () => {
  it('reads common words, the worst one first', () => {
    expect(optionTones(field('low', 'normal', 'high', 'urgent'))).toEqual({
      low: 'neutral',
      normal: 'accent',
      high: 'warning',
      urgent: 'danger',
    });
    expect(optionTones(field('pending_approval', 'approved', 'not_approved'))).toEqual({
      pending_approval: 'warning',
      approved: 'success',
    });
  });
  it('leaves categories plain, also when one value happens to be a known word', () => {
    expect(optionTones(field('web', 'phone', 'email'))).toBeUndefined();
    expect(optionTones(field('web', 'phone', 'open'))).toBeUndefined();
  });
  it('takes the tone the option states', () => {
    expect(optionTones(field('web', ['vip', 'warning'], 'phone'))).toEqual({ vip: 'warning' });
    expect(optionTones(field(['urgent', 'neutral'], 'low'))).toEqual({
      urgent: 'neutral',
      low: 'neutral',
    });
  });
  it('gives workflow states without a known word their place in the workflow', () => {
    const wf = { field: 'status', initial: 'idea', final: ['shipped', 'rejected'] };
    expect(optionTones(field('idea', 'build', 'shipped', 'rejected'), wf)).toEqual({
      idea: 'neutral',
      build: 'accent',
      shipped: 'success',
      rejected: 'danger',
    });
  });
});

describe('icon, tone and sample keys', () => {
  const load = (task: string, theme = '') =>
    loadSpec([
      { path: 'app.yaml', text: `app: x\n${theme}` },
      { path: 'objects/task.yaml', text: `object: task\n${task}` },
    ]);
  it('keeps them in the model', () => {
    const r = load(
      'icon: ticket\nfields:\n  title: { type: text, sample: [Call Ann, Fix door] }\n  kind:\n    type: select\n    options: [web, { value: vip, tone: warning }]\n',
      'theme:\n  logo_dark: assets/dark.svg\n',
    );
    expect(r.diagnostics.filter((d) => d.file !== 'app.yaml')).toEqual([]);
    const task = r.model!.objects.find((o) => o.name === 'task')!;
    expect(task.icon).toBe('ticket');
    expect(task.fields[0]!.sample).toEqual(['Call Ann', 'Fix door']);
    expect(task.fields[1]!.options!.map((o) => o.tone)).toEqual([undefined, 'warning']);
  });
  it('names the choices when one is wrong', () => {
    const lines = (t: string) => load(t).diagnostics.map(formatDiagnostic).join('\n');
    expect(lines('icon: tiket\nfields: { title: text }\n')).toMatch(/task\.yaml:2 SD013.*ticket/s);
    expect(
      lines('fields:\n  kind: { type: select, options: [{ value: a, tone: red }] }\n'),
    ).toMatch(/task\.yaml:3 SD013 .*neutral\|accent\|success\|warning\|danger/);
  });
});
