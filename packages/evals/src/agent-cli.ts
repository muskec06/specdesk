// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Command-line bridge to the eval tools (D-090), for agents that can run shell commands but
 * cannot attach an MCP server (e.g. a Claude Code subagent). State lives in a work dir:
 *   prepare <task|file.yaml> <wd>   copy or scaffold the task's app into <wd>/app
 *   brief <wd>                 the task brief, its call limit and the guide (the agent's prompt)
 *   tools <wd>                 list the MCP tools with their arguments
 *   call <wd> <tool> '<json>'  call one tool (logged to <wd>/calls.jsonl)
 *   score <wd> [--adapter n] [--tokens n] [--round n] [--out file]   acceptance checks -> result
 */
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import {
  connectTools,
  formatResults,
  prepareApp,
  problemLine,
  runChecks,
  type TaskResult,
} from './harness.js';
import { guide } from '@specdesk/cli';
import { loadTasks, parseTask, type Task } from './task.js';

const PKG = resolve(import.meta.dirname, '..');
const REPO = resolve(PKG, '../..');

interface Logged {
  name: string;
  argChars: number;
  bytes: number;
  error: boolean;
  first: string;
  /** The arguments, to see what a run wasted calls on (not part of the results). */
  args: string;
}

async function findTask(name: string): Promise<Task> {
  // A path to a task file outside the eval set (one-off builds such as faz-9/08b).
  if (name.endsWith('.yaml') && existsSync(name))
    return parseTask(readFileSync(name, 'utf8'), name);
  const t = (await loadTasks(join(PKG, 'tasks'))).find((x) => x.task.task === name);
  if (!t) throw new Error(`no task '${name}'`);
  return t.task;
}

const stateOf = (wd: string) =>
  JSON.parse(readFileSync(join(wd, 'task.json'), 'utf8')) as { task: string; started: number };
const logOf = (wd: string): Logged[] =>
  existsSync(join(wd, 'calls.jsonl'))
    ? readFileSync(join(wd, 'calls.jsonl'), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l) as Logged)
    : [];

/** Property list of a JSON schema as `name: type` (enums as a|b), `?` for optional. */
function argsOf(schema: unknown): string {
  const s = schema as {
    properties?: Record<string, { type?: string; enum?: string[] }>;
    required?: string[];
  };
  return Object.entries(s.properties ?? {})
    .map(
      ([k, v]) =>
        `${k}${s.required?.includes(k) ? '' : '?'}: ${v.enum ? v.enum.join('|') : (v.type ?? 'any')}`,
    )
    .join(', ');
}

async function main(argv: string[]): Promise<number> {
  const [cmd, a1, a2, a3] = argv;
  if (cmd === 'prepare' && a1 && a2) {
    const task = await findTask(a1);
    const wd = resolve(a2);
    mkdirSync(wd, { recursive: true });
    await prepareApp(task, join(wd, 'app'), REPO, join(wd, 'db'));
    const ref = a1.endsWith('.yaml') ? resolve(a1) : task.task;
    writeFileSync(join(wd, 'task.json'), JSON.stringify({ task: ref, started: Date.now() }));
    console.log(`prepared ${task.task} in ${wd}`);
    return 0;
  }
  if (cmd === 'brief' && a1) {
    const task = await findTask(stateOf(resolve(a1)).task);
    console.log(`Task: ${task.brief.trim()}\nCall limit: ${task.limits.calls}\n\n${guide()}`);
    return 0;
  }
  if ((cmd === 'tools' || cmd === 'call') && a1) {
    const wd = resolve(a1);
    const task = await findTask(stateOf(wd).task);
    const { raw, tools, close } = await connectTools(join(wd, 'app'), join(wd, 'db'), task.agent);
    try {
      if (cmd === 'tools') {
        for (const t of tools)
          console.log(`${t.name}(${argsOf(t.inputSchema)}): ${t.description ?? ''}`);
        return 0;
      }
      if (logOf(wd).length >= task.limits.calls) {
        console.log(`limit reached: ${task.limits.calls} calls`);
        return 2;
      }
      const args = a3 ? (JSON.parse(a3) as Record<string, unknown>) : {};
      const r = await raw(a2!, args);
      const entry: Logged = {
        name: a2!,
        argChars: (a3 ?? '').length + a2!.length,
        bytes: Buffer.byteLength(r.text),
        error: r.error,
        first: problemLine(r.text),
        args: a3 ?? '',
      };
      appendFileSync(join(wd, 'calls.jsonl'), `${JSON.stringify(entry)}\n`);
      console.log(r.text);
      return r.error ? 1 : 0;
    } finally {
      await close();
    }
  }
  if (cmd === 'score' && a1) {
    const wd = resolve(a1);
    const flag = (n: string) => {
      const i = argv.indexOf(n);
      return i > 0 ? argv[i + 1] : undefined;
    };
    const state = stateOf(wd);
    const task = await findTask(state.task);
    const log = logOf(wd);
    // On a copy: checks insert records, and a second score must not meet those of the first.
    const copy = join(wd, 'score');
    rmSync(copy, { recursive: true, force: true });
    for (const d of ['app', 'db'])
      if (existsSync(join(wd, d))) cpSync(join(wd, d), join(copy, d), { recursive: true });
    const { raw, close } = await connectTools(join(copy, 'app'), join(copy, 'db'), task.agent);
    const checks = await runChecks(task.accept, raw, join(copy, 'app'), join(copy, 'db'));
    await close();
    rmSync(copy, { recursive: true, force: true });
    const byTool: TaskResult['byTool'] = {};
    for (const l of log) {
      const t = (byTool[l.name] ??= { calls: 0, bytes: 0 });
      t.calls++;
      t.bytes += l.bytes;
    }
    const tokens = flag('--tokens');
    const round = flag('--round');
    const result: TaskResult & { round?: number } = {
      ...(round ? { round: Number(round) } : {}),
      task: task.task,
      adapter: flag('--adapter') ?? 'cli',
      passed: log.length <= task.limits.calls && checks.every((c) => c.passed),
      checks,
      calls: log.length,
      toolErrors: log.filter((l) => l.error).length,
      errors: log.filter((l) => l.error).map((l) => `${l.name}: ${l.first}`),
      outputBytes: log.reduce((n, l) => n + l.bytes, 0),
      byTool,
      tokensIn: tokens ? Number(tokens) : 0,
      tokensOut: 0,
      tokensEstimated: tokens === undefined,
      turns: log.length,
      seconds: Math.round((Date.now() - state.started) / 100) / 10,
    };
    const out = flag('--out');
    if (out) appendFileSync(out, `${JSON.stringify(result)}\n`);
    console.log(formatResults([result]));
    for (const c of checks.filter((x) => !x.passed)) console.log(`  ${c.check}: ${c.detail}`);
    return result.passed ? 0 : 1;
  }
  console.error(
    'usage: agent-cli prepare <task> <wd> | brief <wd> | tools <wd> | call <wd> <tool> [json] | score <wd>',
  );
  return 2;
}

process.exitCode = await main(process.argv.slice(2));
