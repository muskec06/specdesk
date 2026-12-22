// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatResults, runTask, type AgentAdapter } from './harness.js';
import { modelAdapter, type ModelClient } from './model.js';
import { replayAdapter } from './replay.js';
import { loadTasks, parseTask, type Task } from './task.js';

const PKG = resolve(import.meta.dirname, '..');
const opts = { repoRoot: resolve(PKG, '../..') };
const tasks = await loadTasks(resolve(PKG, 'tasks'));
const book = tasks.find((t) => t.task.task === 'first-object')!;

describe('eval harness', () => {
  it.each(tasks.map((t) => [t.task.task, t] as const))(
    'task %s passes with its replay solution',
    async (_, t) => {
      expect(t.replay, 'every task has a replay solution').toBeDefined();
      const r = await runTask(t.task, replayAdapter(t.replay!), opts);
      expect(r.checks.filter((c) => !c.passed)).toEqual([]);
      expect(r).toMatchObject({ passed: true, tokensEstimated: true });
      expect(r.tokensIn).toBeGreaterThan(500);
    },
    60_000,
  );

  it('scores roles, updates and transitions: examples/helpdesk meets its brief', async () => {
    const text = readFileSync(resolve(PKG, 'builds/helpdesk.yaml'), 'utf8');
    // The example calls the field internal_notes.
    const task = parseTask(text.replaceAll('internal_note:', 'internal_notes:'));
    const accept = task.accept.filter(
      // The data the agent inserted itself is not part of the example.
      (c) => !('data' in c && c.data.query === 'status=closed'),
    );
    const app = { ...task, start: 'examples/helpdesk', accept };
    const r = await runTask(app, replayAdapter([{ tool: 'db_apply', args: {} }]), opts);
    expect(r.checks.filter((c) => !c.passed)).toEqual([]);
    expect(r.checks.map((c) => c.check)).toContain(
      'data transition ticket to closed as agent -> error',
    );
  }, 60_000);

  it('fails when the agent does nothing, and names the failing checks', async () => {
    const r = await runTask(book.task, replayAdapter([]), opts);
    expect(r.passed).toBe(false);
    expect(r.calls).toBe(0);
    expect(r.checks.map((c) => [c.check, c.passed])).toEqual([
      ['check ok', true],
      ['db_apply ok', false],
      ['data insert book -> ok', false],
      ['data insert book -> error', false],
    ]);
    expect(r.checks[1]!.detail).toMatch(/^the run did not migrate: \d+ changes planned$/);
    expect(formatResults([r])).toMatch(
      /^FAIL first-object \[replay\] checks 1\/4 calls 0 tokens ~\d+ [\d.]+s {2}db_apply ok\n0\/1 passed$/,
    );
  }, 30_000);

  it('stops at the call limit, even if the result would pass', async () => {
    const task: Task = { ...book.task, limits: { ...book.task.limits, calls: 1 } };
    const r = await runTask(task, replayAdapter(book.replay!), opts);
    expect(r).toMatchObject({ passed: false, stopped: 'calls', calls: 1 });
  }, 30_000);

  it('reports adapter errors', async () => {
    const broken: AgentAdapter = {
      name: 'broken',
      run: () => Promise.reject(new Error('network down\nstack')),
    };
    const r = await runTask(book.task, broken, opts);
    expect(r).toMatchObject({ passed: false, stopped: 'error: network down' });
  }, 30_000);

  it('runs a model through the tool loop with its own token counts', async () => {
    const script = [...book.replay!];
    const seen: string[] = [];
    const client: ModelClient = {
      name: 'fake-model',
      async next(messages, tools) {
        expect(tools.map((t) => t.name)).toContain('scaffold');
        const last = messages[messages.length - 1]!;
        if (last.role === 'tool') seen.push(last.text.split('\n')[0]!);
        const step = script.shift();
        return {
          calls: step ? [{ id: `c${seen.length}`, name: step.tool, args: step.args }] : [],
          ...(step ? {} : { text: 'done' }),
          usage: { input: 1000, output: 50 },
        };
      },
    };
    const r = await runTask(book.task, modelAdapter(client), opts);
    expect(r).toMatchObject({
      passed: true,
      adapter: 'fake-model',
      tokensIn: 3000,
      tokensOut: 150,
      tokensEstimated: false,
      turns: 3,
      calls: 2,
    });
    expect(seen[0]).toMatch(/^wrote objects\/book.yaml/);
  }, 30_000);

  it('rejects bad task files with the file and path', () => {
    expect(() => parseTask('task: x\nbrief: b\naccept: []\n', 'x.yaml')).toThrow(
      /^x.yaml EV001 accept: /,
    );
    expect(() => parseTask('task: X Y\n', 'y.yaml')).toThrow(/^y.yaml EV001 task: /);
  });
});
