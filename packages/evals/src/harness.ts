// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Eval harness (D-080): gives an agent adapter the specdesk MCP tools on a fresh copy of the
 * task's app, enforces limits, then scores the result with the task's acceptance checks.
 * A run passes only through the agent's own tool calls: the harness never fixes anything.
 */
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer, guide, run } from '@specdesk/cli';
import type { Check, Task } from './task.js';

export interface ToolInfo {
  name: string;
  description?: string | undefined;
  inputSchema: unknown;
}
export interface CallResult {
  text: string;
  error: boolean;
}

/** What an agent sees: its instructions, the tools and a way to call them. */
export interface Session {
  guide: string;
  brief: string;
  tools: ToolInfo[];
  call(name: string, args: Record<string, unknown>): Promise<CallResult>;
}

/** Usage an adapter reports; missing token counts are estimated from text (chars / 4). */
export interface AgentUsage {
  tokensIn?: number;
  tokensOut?: number;
  turns?: number;
  /** Price of the run in USD (model adapters that know it). */
  costUsd?: number;
}

export interface AgentAdapter {
  name: string;
  run(session: Session, task: Task): Promise<AgentUsage>;
}

export class LimitReached extends Error {
  constructor(readonly limit: 'calls' | 'seconds' | 'tokens') {
    super(`limit reached: ${limit}`);
  }
}

export interface CheckResult {
  check: string;
  passed: boolean;
  detail: string;
}

export interface TaskResult {
  task: string;
  adapter: string;
  passed: boolean;
  checks: CheckResult[];
  calls: number;
  toolErrors: number;
  /** First line of each failed tool call: `tool: text`. */
  errors: string[];
  /** Bytes of tool output the agent read, in all and per tool. */
  outputBytes: number;
  byTool: Record<string, { calls: number; bytes: number }>;
  tokensIn: number;
  tokensOut: number;
  tokensEstimated: boolean;
  turns: number;
  seconds: number;
  /** Price of the run in USD, when the adapter reports it. */
  costUsd?: number;
  /** Why the run stopped early (a limit or an adapter error). */
  stopped?: string;
}

const estimate = (chars: number) => Math.ceil(chars / 4);

/** The first line with an error code (writes start with `wrote ...`), else the first line. */
export const problemLine = (text: string): string => {
  const lines = text.split('\n');
  return lines.find((l) => /\b[A-Z]{2,3}\d{3}\b/.test(l)) ?? lines[0] ?? '';
};

export type Call = (name: string, args: Record<string, unknown>) => Promise<CallResult>;

function checkName(c: Check): string {
  if ('check' in c) return 'check ok';
  if ('db_apply' in c) return 'db_apply ok';
  if ('data' in c) return `data ${c.data.op} ${c.data.object} -> ${c.expect}`;
  if ('render' in c) return `render ${c.render}`;
  return `file ${c.file}`;
}

export async function runCheck(c: Check, call: Call, dir: string): Promise<CheckResult> {
  const name = checkName(c);
  const first = (t: string) => t.split('\n').slice(0, 3).join(' | ');
  if ('check' in c) {
    const r = await call('check', {});
    return { check: name, passed: !r.error, detail: first(r.text) };
  }
  if ('db_apply' in c) {
    // Strict (faz-11/04): the run must have migrated on its own. The scorer still applies
    // pending changes so the data checks after it can run, but the check fails.
    const plan = await call('db_plan', {});
    const pending = !plan.error && !/^no changes$/m.test(plan.text);
    const r = await call('db_apply', {});
    if (pending)
      return {
        check: name,
        passed: false,
        detail: `the run did not migrate: ${plan.text.split('\n').pop() ?? ''}`,
      };
    return { check: name, passed: !r.error, detail: first(r.text) };
  }
  if ('data' in c) {
    const r = await call('data', { ...c.data });
    const okState = c.expect === 'error' ? r.error : !r.error;
    const okMatch = c.match === undefined || new RegExp(c.match, 'm').test(r.text);
    return { check: name, passed: okState && okMatch, detail: first(r.text) };
  }
  const text =
    'render' in c
      ? (await call('render', { route: c.render })).text
      : await readFile(join(dir, c.file), 'utf8').catch(() => '');
  const missing = c.contains.filter((s) => !text.includes(s));
  const found = ('render' in c ? (c.absent ?? []) : []).filter((s) => text.includes(s));
  const detail = [
    ...(missing.length ? [`missing: ${missing.join(', ')}`] : []),
    ...(found.length ? [`unexpected: ${found.join(', ')}`] : []),
  ];
  return {
    check: name,
    passed: missing.length === 0 && found.length === 0,
    detail: detail.length ? detail.join('; ') : 'all found',
  };
}

/**
 * Fills `dir` with the task's starting app (scaffolded or copied from the repo), then runs
 * the task's setup calls on the PGlite database `pglite`.
 */
export async function prepareApp(
  task: Task,
  dir: string,
  repoRoot: string,
  pglite?: string,
): Promise<void> {
  if (task.start === 'empty') {
    const r = await run(['scaffold', 'app', dir]);
    if (r.code) throw new Error(`scaffold failed: ${r.stderr}`);
  } else
    for (const p of ['app.yaml', 'objects', 'views', 'hooks', 'components', 'packages'])
      if (existsSync(join(repoRoot, task.start, p)))
        cpSync(join(repoRoot, task.start, p), join(dir, p), {
          recursive: true,
          filter: (f) => !f.endsWith('tsconfig.json'),
        });
  if (!task.setup.length) return;
  if (!pglite) throw new Error(`${task.task}: setup needs a database`);
  const { raw, close } = await connectTools(dir, pglite);
  try {
    for (const s of task.setup) {
      const r = await raw(s.tool, s.args);
      if (r.error) throw new Error(`${task.task} setup ${s.tool}: ${problemLine(r.text)}`);
    }
  } finally {
    await close();
  }
}

/** The specdesk MCP tools on an app dir and PGlite path, through an in-process client. */
export async function connectTools(dir: string, pglite: string, agent = false) {
  const server = createMcpServer({ dir, pglite, ...(agent ? { agent } : {}) }, run, '0.0.0');
  const client = new Client({ name: 'specdesk-evals', version: '0.0.0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const raw: Call = async (name, args) => {
    const r = (await client.callTool({ name, arguments: args })) as {
      content: { text?: string }[];
      isError?: boolean;
    };
    return { text: r.content.map((x) => x.text ?? '').join('\n'), error: r.isError === true };
  };
  const tools: ToolInfo[] = (await client.listTools()).tools.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: t.inputSchema,
  }));
  return { raw, tools, close: () => client.close() };
}

/** Runs one task with one adapter in a temp dir and scores it. */
export async function runTask(
  task: Task,
  adapter: AgentAdapter,
  opts: { repoRoot: string },
): Promise<TaskResult> {
  const tmp = mkdtempSync(join(tmpdir(), `specdesk-eval-${task.task}-`));
  const dir = join(tmp, 'app');
  const started = Date.now();
  try {
    await prepareApp(task, dir, opts.repoRoot, join(tmp, 'db'));
    const { raw, tools, close } = await connectTools(dir, join(tmp, 'db'), task.agent);

    let calls = 0;
    let toolErrors = 0;
    const errors: string[] = [];
    const byTool: TaskResult['byTool'] = {};
    let outputBytes = 0;
    let argChars = 0;
    const session: Session = {
      guide: guide(),
      brief: task.brief,
      tools,
      async call(name, args) {
        if (calls >= task.limits.calls) throw new LimitReached('calls');
        if ((Date.now() - started) / 1000 > task.limits.seconds) throw new LimitReached('seconds');
        calls++;
        argChars += JSON.stringify(args).length + name.length;
        const r = await raw(name, args);
        if (r.error) {
          toolErrors++;
          errors.push(`${name}: ${problemLine(r.text)}`);
        }
        const bytes = Buffer.byteLength(r.text);
        outputBytes += bytes;
        const t = (byTool[name] ??= { calls: 0, bytes: 0 });
        t.calls++;
        t.bytes += bytes;
        return r;
      },
    };

    let usage: AgentUsage = {};
    let stopped: string | undefined;
    try {
      usage = await adapter.run(session, task);
    } catch (e) {
      usage = (e as { usage?: AgentUsage }).usage ?? {};
      stopped =
        e instanceof LimitReached ? e.limit : `error: ${(e as Error).message.split('\n')[0]}`;
    }
    const estimated = usage.tokensIn === undefined || usage.tokensOut === undefined;
    const context = guide().length + task.brief.length + JSON.stringify(tools).length;
    const tokensIn = usage.tokensIn ?? estimate(context + outputBytes);
    const tokensOut = usage.tokensOut ?? estimate(argChars);
    if (!stopped && tokensIn + tokensOut > task.limits.tokens) stopped = 'tokens';

    const checks: CheckResult[] = [];
    for (const c of task.accept) checks.push(await runCheck(c, raw, dir));
    await close();
    return {
      task: task.task,
      adapter: adapter.name,
      passed: !stopped && checks.every((c) => c.passed),
      checks,
      calls,
      toolErrors,
      errors,
      outputBytes,
      byTool,
      tokensIn,
      tokensOut,
      tokensEstimated: estimated,
      turns: usage.turns ?? calls,
      seconds: Math.round((Date.now() - started) / 100) / 10,
      ...(usage.costUsd === undefined ? {} : { costUsd: Math.round(usage.costUsd * 1e5) / 1e5 }),
      ...(stopped ? { stopped } : {}),
    };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** One line per result plus a total: what a person or an agent reads after a run. */
export function formatResults(results: readonly TaskResult[]): string {
  const lines = results.map((r) => {
    const ok = r.checks.filter((c) => c.passed).length;
    const tokens = `${r.tokensEstimated ? '~' : ''}${r.tokensIn + r.tokensOut}`;
    const why = r.passed
      ? ''
      : `  ${r.stopped ? `stopped: ${r.stopped}` : (r.checks.find((c) => !c.passed)?.check ?? '')}`;
    return `${r.passed ? 'PASS' : 'FAIL'} ${r.task} [${r.adapter}] checks ${ok}/${r.checks.length} calls ${r.calls} tokens ${tokens} ${r.seconds}s${why}`;
  });
  const passed = results.filter((r) => r.passed).length;
  lines.push(`${passed}/${results.length} passed`);
  return lines.join('\n');
}
