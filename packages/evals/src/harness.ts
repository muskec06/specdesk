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
import { createPgliteDb, createPlatform } from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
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
  const as = 'as' in c && c.as ? ` as ${c.as}` : '';
  if ('data' in c) {
    const { op, object, to } = c.data;
    return `data ${op} ${object}${to ? ` to ${to}` : ''}${as} -> ${c.expect}`;
  }
  if ('render' in c) return `render ${c.render}${as}`;
  return `file ${c.file}`;
}

/** What checks share: records saved by earlier ones, and the tools as a user of one role. */
export interface CheckContext {
  saved: Map<string, string>;
  as(role: string): Promise<Call>;
}

/** Replaces `$<name>` by the id saved under that name, at any depth. */
function fillSaved(v: unknown, saved: ReadonlyMap<string, string>): unknown {
  if (typeof v === 'string') return v.replace(/\$([a-z_]+)/g, (m, n: string) => saved.get(n) ?? m);
  if (Array.isArray(v)) return v.map((x) => fillSaved(x, saved));
  if (v && typeof v === 'object')
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fillSaved(x, saved)]));
  return v;
}

async function dataCheck(
  c: Extract<Check, { data: unknown }>,
  admin: Call,
  dir: string,
  ctx: CheckContext,
): Promise<CallResult> {
  const { from, to, ...rest } = c.data;
  const args = fillSaved(rest, ctx.saved) as Record<string, unknown>;
  if (c.data.op === 'transition') {
    const def = (await loadSpecDir(dir)).model?.objects.find((o) => o.name === c.data.object);
    const t = def?.workflow?.transitions.find((x) => x.to === to && x.from.includes(from ?? ''));
    // A missing transition is a broken app, not a refused call: it fails either way.
    if (!t) return { text: `no transition ${from} -> ${to}`, error: c.expect === 'ok' };
    args['name'] = t.name;
  }
  if (c.data.op === 'update' || c.data.op === 'amend') {
    const now = await admin('data', { op: 'get', object: c.data.object, id: args['id'] });
    args['version'] = Number(/ v(\d+)/.exec(now.text)?.[1] ?? 0);
  }
  const r = await (c.as ? await ctx.as(c.as) : admin)('data', args);
  if (c.save && !r.error) ctx.saved.set(c.save, r.text.split(' ')[0]!);
  return r;
}

export async function runCheck(
  c: Check,
  call: Call,
  dir: string,
  ctx: CheckContext,
): Promise<CheckResult> {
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
    const r = await dataCheck(c, call, dir, ctx);
    const okState = c.expect === 'error' ? r.error : !r.error;
    const okMatch = c.match === undefined || new RegExp(c.match, 'm').test(r.text);
    const found = (c.absent ?? []).filter((s) => r.text.includes(s));
    return {
      check: name,
      passed: okState && okMatch && !found.length,
      detail: `${found.length ? `unexpected: ${found.join(', ')} | ` : ''}${first(r.text)}`,
    };
  }
  const text =
    'render' in c
      ? (
          await (c.as ? await ctx.as(c.as) : call)('render', {
            route: fillSaved(c.render, ctx.saved),
          })
        ).text
      : await readFile(join(dir, c.file), 'utf8').catch(() => '');
  const missing = c.contains.filter((s) => !text.includes(s));
  const found = ('render' in c ? (c.absent ?? []) : []).filter((s) => text.includes(s));
  const detail = [
    ...(missing.length ? [`missing: ${missing.join(', ')}`] : []),
    ...(found.length ? [`unexpected: ${found.join(', ')}`] : []),
  ];
  if ('render' in c && c.in_order && !missing.length) {
    const at = c.contains.map((s) => text.indexOf(s));
    if (at.some((x, i) => i > 0 && x <= at[i - 1]!))
      detail.push(`not in order: ${c.contains.join(', ')}`);
  }
  return {
    check: name,
    passed: detail.length === 0,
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
    for (const p of ['app.yaml', 'objects', 'views', 'hooks', 'components', 'packages', 'sheets'])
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

/** Scores an app: all checks in order, on the database the agent left. */
export async function runChecks(
  checks: readonly Check[],
  raw: Call,
  dir: string,
  pglite: string,
): Promise<CheckResult[]> {
  const users = new Map<string, Awaited<ReturnType<typeof connectTools>>>();
  const ctx: CheckContext = {
    saved: new Map(),
    async as(role) {
      let u = users.get(role);
      if (!u) {
        u = await connectTools(dir, pglite, false, await roleUser(pglite, role));
        users.set(role, u);
      }
      return u.raw;
    },
  };
  const out: CheckResult[] = [];
  try {
    for (const c of checks)
      out.push(
        // An app without a database has no users to act as: that check fails, the next one runs.
        await runCheck(c, raw, dir, ctx).catch((e: unknown) => ({
          check: JSON.stringify(c).slice(0, 80),
          passed: false,
          detail: problemLine(e instanceof Error ? e.message : String(e)),
        })),
      );
  } finally {
    for (const u of users.values()) await u.close();
  }
  return out;
}

/** A user with one role in the tenant the agent worked in; returns the email. */
async function roleUser(pglite: string, role: string): Promise<string> {
  const email = `${role}@accept.example`;
  const db = await createPgliteDb(pglite);
  try {
    const pf = createPlatform(db);
    if (await pf.findUserByEmail(email)) return email;
    const agent = await pf.findUserByEmail('agent@example.com');
    const tenant = agent && (await pf.tenantsOf(agent.id))[0];
    if (!tenant) throw new Error('no agent user: db_apply never ran');
    const user = await pf.createUser({ email });
    await pf.addMember(tenant.id, user.id, [role]);
    return email;
  } finally {
    await db.close();
  }
}

/** The specdesk MCP tools on an app dir and PGlite path, through an in-process client. */
export async function connectTools(dir: string, pglite: string, agent = false, user?: string) {
  const server = createMcpServer(
    { dir, pglite, ...(agent ? { agent } : {}), ...(user ? { user } : {}) },
    run,
    '0.0.0',
  );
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

    const checks = await runChecks(task.accept, raw, dir, join(tmp, 'db'));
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
