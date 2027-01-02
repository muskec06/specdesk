// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `specdesk mcp <dir>`: the app as MCP tools over stdio (D-081). Tools return the same short
 * text as the CLI, so agents and people read one format; errors are tool results, not traces.
 */
import { guardText, rollupText } from '@specdesk/spec';
import { objectHint } from './object-hint.js';
import { sheetIn } from './scaffold-sheet.js';
import { parseArgs } from 'node:util';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  HOOK_EVENTS,
  formatDiagnostic,
  loadSpecDir,
  type Field,
  type ObjectDef,
  type SpecModel,
  type Transition,
} from '@specdesk/spec';
import { z } from 'zod';
import { guide, type CliResult } from './index.js';
import { DEV_USER, pendingNote, registerDataTools } from './mcp-data.js';
import { registerWriteTools, toolText } from './mcp-write.js';

export const MCP_USAGE =
  'usage: specdesk mcp <dir> [--pglite <path>] [--user <email>] [--allow-apply] [--agent]';

export interface McpOptions {
  dir: string;
  /** Database for render and data (else sample data); PostgreSQL via DATABASE_URL. */
  pglite?: string;
  /** The user render and data act as (default with --pglite: agent@example.com). */
  user?: string;
  /** Allow db_apply on PostgreSQL. */
  allowApply?: boolean;
  /** Treat the --pglite database as real data: changes become proposals (faz-15/05b). */
  agent?: boolean;
}

type Run = (argv: readonly string[]) => Promise<CliResult>;

/** One field as `name type[>to][*]`; `*` = required, `=` computed, `<-` fetched, `<=` followed. */
function fieldText(f: Field): string {
  let s = `${f.name} ${f.type}`;
  if (f.to) s += `>${f.to}`;
  if (f.options) s += `(${f.options.map((o) => o.value).join('|')})`;
  if (f.required) s += '*';
  if (f.computed) s += ` = ${f.computed}`;
  if (f.worked) s += ` default = ${f.worked}`;
  if (f.rollup) s += ` = ${rollupText(f.rollup)}`;
  if (f.read) s += ` read:${f.read.join(',')}`;
  if (f.write) s += ` write:${f.write.join(',')}`;
  if (f.fetch) s += ` ${f.live ? '<=' : '<-'} ${f.fetch}`;
  if (f.fields) s += ` [${f.fields.map(fieldText).join(', ')}]`;
  return s;
}

function objectLine(model: SpecModel, o: ObjectDef): string {
  const views = (model.views ?? []).filter((v) => v.object === o.name).map((v) => v.name);
  const parts = [`${o.name}: ${o.fields.length} fields`];
  if (views.length) parts.push(`views ${views.join(', ')}`);
  if (o.workflow) parts.push(`workflow on ${o.workflow.field}`);
  return parts.join('; ');
}

/** One step with all it asks and does, so that a change of it leaves the rest as it is. */
function transitionText(t: Transition): string {
  let s = `transition ${t.name}: ${t.from.join('|')} -> ${t.to} (${t.roles.join(', ')})`;
  if (t.if !== undefined) s += ` if ${t.if}`;
  if (t.approvals)
    s += ` approvals ${t.approvals.need}${t.approvals.if === undefined ? '' : ` if ${t.approvals.if}`}`;
  if (t.notBy) s += ` not_by ${t.notBy.join(', ')}`;
  if (t.require) s += ` require ${t.require.join(', ')}`;
  if (t.set) s += ` set ${Object.keys(t.set).join(', ')}`;
  if (t.notify) s += ` notify ${t.notify.map((n) => n.to).join(', ')}`;
  if (t.send) s += ` send ${t.send}`;
  if (t.hook) s += ` hook ${t.hook}`;
  return s;
}

function objectDetail(model: SpecModel, o: ObjectDef): string {
  const lines = [`object ${o.name} (${o.label.en ?? o.name})`];
  for (const f of o.fields) lines.push(`  ${fieldText(f)}`);
  const perms = Object.entries(o.permissions).map(
    ([role, p]) =>
      `${role} ${p.ops.join(',')}${p.only ? ` (${p.only})` : ''}${p.where === undefined ? '' : ` where ${p.where}`}`,
  );
  lines.push(`permissions: ${perms.join('; ')}`);
  for (const [event, names] of Object.entries(o.hooks ?? {}))
    lines.push(`hook ${event}: ${names.join(', ')}`);
  for (const t of o.workflow?.transitions ?? []) lines.push(transitionText(t));
  if (o.workflow?.final.length) lines.push(`final ${o.workflow.final.join('|')}`);
  for (const c of o.checks ?? []) lines.push(`check ${c.name}: ${c.must} at ${c.field}`);
  for (const g of o.guards ?? []) lines.push(`check ${g.name}: ${guardText(g)} at ${g.field}`);
  for (const r of o.reminders ?? [])
    lines.push(
      `reminder ${r.name}: ${r.before ?? r.after} day${(r.before ?? r.after) === 1 ? '' : 's'} ${r.after === undefined ? 'before' : 'after'} ${r.date}${r.where ? ` where ${r.where}` : ''} -> ${r.notify.map((n) => n.to).join(', ')}`,
    );
  for (const e of o.emails ?? [])
    lines.push(
      `email ${e.name}: ${e.on ? `on ${e.on}` : `${e.before ?? e.after} day${(e.before ?? e.after) === 1 ? '' : 's'} ${e.after === undefined ? 'before' : 'after'} ${e.date}`}${e.where ? ` where ${e.where}` : ''} -> ${e.to.join(', ')}${e.print ? ` with ${e.print}` : ''}`,
    );
  if (o.keep)
    lines.push(
      `keep ${o.keep.for} after ${o.keep.after}${o.keep.where ? ` where ${o.keep.where}` : ''}, then ${o.keep.then}`,
    );
  if (o.workflow?.locked) lines.push(`locked in ${o.workflow.locked.join('|')}`);
  const amend = o.workflow?.amend;
  if (amend) lines.push(`amend from ${amend.from.join('|')} (${amend.roles.join(', ')})`);
  for (const v of (model.views ?? []).filter((x) => x.object === o.name))
    lines.push(`view ${v.name}: ${v.type}`);
  return lines.join('\n');
}

/** Errors of a spec that `objects` names; the first ones often make the others. */
const ERRORS_NAMED = 5;

/** `objects` tool text: one line per object, or the detail of one. */
export function objectsText(model: SpecModel, name?: string): CliResult {
  if (!name)
    return {
      code: 0,
      stdout: model.objects.map((o) => objectLine(model, o)).join('\n'),
      stderr: '',
    };
  const o = model.objects.find((x) => x.name === name);
  if (o) return { code: 0, stdout: objectDetail(model, o), stderr: '' };
  return {
    code: 1,
    stdout: '',
    stderr: `mcp unknown object '${name}'\n  hint: ${objectHint(model, name)}`,
  };
}

/**
 * Refuses arguments a tool does not know. The SDK drops them in silence, so an agent that sent
 * a misspelled `dry_run` wrote for real (faz-20/06). The tool list stays as short as before.
 */
function strictArguments(server: McpServer): McpServer {
  const register = server.registerTool.bind(server) as (...a: unknown[]) => unknown;
  const strict = (name: string, config: { inputSchema?: z.ZodRawShape }, cb: unknown) => {
    const shape = config.inputSchema ?? {};
    const known = Object.keys(shape).join(', ') || 'none';
    const inputSchema = z
      .strictObject(shape, {
        error: (i) =>
          i.code === 'unrecognized_keys'
            ? `unknown argument ${i.keys.map((k) => `'${k}'`).join(', ')} (arguments: ${known}); nothing done`
            : undefined,
      })
      .meta({ additionalProperties: undefined });
    return register(name, { ...config, inputSchema }, cb);
  };
  server.registerTool = strict as unknown as McpServer['registerTool'];
  return server;
}

/** Builds the MCP server; `run` is the CLI entry (passed in to avoid an import cycle). */
export function createMcpServer(opts: McpOptions, run: Run, version: string): McpServer {
  const server = strictArguments(
    new McpServer({ name: 'specdesk', version }, { instructions: guide() }),
  );
  const { dir } = opts;
  const text = (r: CliResult) => toolText(r, dir);
  const pending = pendingNote(opts, run);

  server.registerTool(
    'schema',
    {
      description: 'Spec language.',
      inputSchema: {
        topic: z.enum(['views', 'workflow', 'hooks', 'signals', 'routes']).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ topic }) => text(await run(['schema', ...(topic ? [topic] : [])])),
  );
  server.registerTool(
    'check',
    {
      description: 'Check the spec: `file:line code message` lines.',
      inputSchema: { all: z.boolean().optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ all }) => text(await pending(await run(['check', dir, ...(all ? ['--all'] : [])]))),
  );
  server.registerTool(
    'objects',
    {
      description: 'Objects; with `object`: fields, permissions, hooks, transitions.',
      inputSchema: { object: z.string().optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ object }) => {
      const { model, diagnostics } = await loadSpecDir(dir);
      if (!model)
        return text({
          code: 1,
          stdout: '',
          stderr: [
            `mcp spec has ${diagnostics.length} error(s)`,
            ...diagnostics.slice(0, ERRORS_NAMED).map(formatDiagnostic),
            ...(diagnostics.length > ERRORS_NAMED ? ['  hint: check names them all'] : []),
          ].join('\n'),
        });
      return text(objectsText(model, object));
    },
  );
  server.registerTool(
    'render',
    {
      description: 'A screen as text: /order/@1, /order/new.',
      inputSchema: {
        route: z.string(),
        as: z.string().optional(),
        lang: z.enum(['en', 'tr']).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ route, as, lang }) => {
      const args = [
        'render',
        '--text',
        dir,
        route,
        ...(as ? ['--as', as] : []),
        ...(lang ? ['--lang', lang] : []),
      ];
      if (!opts.pglite) return text(await run(args));
      const live = await run([...args, '--pglite', opts.pglite, '--user', opts.user ?? DEV_USER]);
      // Before the first db_apply there is no dev user yet: show sample data instead.
      if (opts.user || !live.stderr.includes(`no user '${DEV_USER}'`)) return text(live);
      const sample = await run(args);
      return text({
        ...sample,
        stdout: `(sample data: call db_apply to see your records)\n${sample.stdout}`,
      });
    },
  );
  server.registerTool(
    'explain',
    {
      description: 'Explain a code.',
      inputSchema: { code: z.string().optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ code }) => text(await run(['explain', ...(code ? [code] : [])])),
  );
  server.registerTool(
    'scaffold',
    {
      description:
        'Add an object (fields "a:text!,b:link>x,c:select=p|q", or from=file.csv), hook, workflow.',
      inputSchema: {
        kind: z.enum(['object', 'hook', 'workflow']),
        object: z.string(),
        fields: z.string().optional(),
        from: z.string().optional(),
        event: z.enum(HOOK_EVENTS).optional(),
        name: z.string().optional(),
        states: z.string().optional(),
      },
    },
    async ({ kind, object, fields, from, event, name, states }) => {
      const sheet = from === undefined ? undefined : sheetIn(dir, from);
      if (typeof sheet === 'object') return text(sheet);
      return text(
        await run(
          kind === 'object'
            ? sheet !== undefined
              ? ['scaffold', 'object', dir, object, '--from', sheet]
              : ['scaffold', 'object', dir, object, '--fields', fields ?? '']
            : kind === 'hook'
              ? ['scaffold', 'hook', dir, object, event ?? '', name ?? '']
              : ['scaffold', 'workflow', dir, object, '--states', states ?? ''],
        ),
      );
    },
  );
  server.registerTool(
    'add_package',
    {
      description: 'Use a package (name[@range] or ./path).',
      inputSchema: { package: z.string() },
    },
    async ({ package: pkg }) => text(await run(['add', dir, pkg])),
  );
  server.registerPrompt('guide', { description: 'How to build an app with specdesk.' }, () => ({
    messages: [{ role: 'user', content: { type: 'text', text: guide() } }],
  }));
  registerWriteTools(server, dir, pending);
  registerDataTools(server, opts, run);
  return server;
}

/** Parses `mcp` arguments; returns options or a usage error. */
export function parseMcpArgs(args: readonly string[]): McpOptions | CliResult {
  const bad = (message: string): CliResult => ({
    code: 2,
    stdout: '',
    stderr: `cli ${message}\n  hint: ${MCP_USAGE.replace('usage: ', '')}`,
  });
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        pglite: { type: 'string' },
        user: { type: 'string' },
        'allow-apply': { type: 'boolean' },
        agent: { type: 'boolean' },
      },
    });
  } catch (e) {
    return bad((e as Error).message.split('\n')[0]!);
  }
  const { positionals, values } = parsed;
  if (positionals.length !== 1) return bad('mcp needs one app directory');
  return {
    dir: positionals[0]!,
    ...(values.pglite ? { pglite: values.pglite } : {}),
    ...(values.user ? { user: values.user } : {}),
    ...(values['allow-apply'] ? { allowApply: true } : {}),
    ...(values.agent ? { agent: true } : {}),
  };
}

/** Serves MCP on stdin/stdout until the client closes the stream. */
export async function mcpCommand(
  args: readonly string[],
  run: Run,
  version: string,
): Promise<CliResult> {
  const opts = parseMcpArgs(args);
  if ('code' in opts) return opts;
  const server = createMcpServer(opts, run, version);
  await server.connect(new StdioServerTransport());
  return { code: 0, stdout: '', stderr: '' };
}
