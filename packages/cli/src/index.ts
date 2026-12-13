// SPDX-License-Identifier: AGPL-3.0-or-later
import { jobsCommand } from './jobs.js';
import { mcpCommand } from './mcp.js';
import { readFileSync } from 'node:fs';
import {
  CODES,
  didYouMean,
  formatDiagnostic,
  loadSpecDir,
  schemaSummary,
  viewsSummary,
  workflowSummary,
  type Code,
  type Diagnostic,
} from '@specdesk/spec';
import { adminCommand } from './admin.js';
import { dbCommand } from './db.js';
import { renderCommand } from './render.js';
import { SCAFFOLD_USAGE, scaffoldCommand } from './scaffold.js';
import { serveCommand } from './serve.js';
import { toOpenApi } from '@specdesk/server';

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Diagnostics printed before the output is cut short (use --all for every one). */
export const DEFAULT_LIMIT = 20;

const USAGE = [
  'usage: specdesk <command>',
  '  check <dir> [--json] [--all]   validate the app spec in <dir>',
  '  explain [<code>]               explain a diagnostic code (no code: list all)',
  '  schema [views|workflow]        print the spec (views, workflow) language summary',
  '  scaffold app <dir> | object <dir> <name> --fields "code:text!,qty:decimal"',
  '                                 start an app or an object (run for the field syntax)',
  '  db plan|apply <dir> [--pglite <path>] [--allow-destructive] [--sql]',
  '                                 migrate a database to the spec (or DATABASE_URL)',
  '  admin <command>                tenants, users, members, API keys (run for usage)',
  '  render --text <dir> [<route>] [--as <role>] [--lang tr]',
  '                                 print a screen as text (sample data unless --pglite --user)',
  '  jobs list|run <dir> [<name>]   scheduled jobs: next runs, or run one now',
  '  openapi <dir>                  print the OpenAPI 3.1 document of the REST API',
  '  mcp <dir> [--pglite <path> --user <email>]',
  '                                 serve the app as MCP tools over stdio (for agents)',
  '  serve <dir> [--pglite <path>] [--port <n>] [--host <addr>] [--migrate]',
  '                                 serve the REST API at /api/v1 (or DATABASE_URL)',
  '  --version',
].join('\n');

const COMMANDS = [
  'check',
  'explain',
  'schema',
  'scaffold',
  'db',
  'admin',
  'openapi',
  'jobs',
  'mcp',
  'serve',
  '--version',
  '--help',
];

const ok = (stdout: string): CliResult => ({ code: 0, stdout, stderr: '' });
const usageError = (message: string, hint = "run 'specdesk --help'"): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `cli ${message}\n  hint: ${hint}`,
});

/** Reads the CLI version from this package's package.json. */
export function version(): string {
  const pkgUrl = new URL('../package.json', import.meta.url);
  const pkg = JSON.parse(readFileSync(pkgUrl, 'utf8')) as { version: string };
  return pkg.version;
}

/** Runs the CLI with the given arguments (without node and script path). */
export async function run(argv: readonly string[]): Promise<CliResult> {
  const [cmd, ...rest] = argv;
  switch (cmd) {
    case '--version':
    case '-v':
      return ok(version());
    case undefined:
    case '--help':
    case '-h':
      return ok(USAGE);
    case 'check':
      return check(rest);
    case 'explain':
      return explain(rest);
    case 'db':
      return dbCommand(rest);
    case 'scaffold':
      return rest.length ? scaffoldCommand(rest) : ok(SCAFFOLD_USAGE);
    case 'openapi':
      return openapi(rest);
    case 'jobs':
      return jobsCommand(rest);
    case 'admin':
      return adminCommand(rest);
    case 'render':
      return renderCommand(rest);
    case 'mcp':
      return mcpCommand(rest, run, version());
    case 'serve': {
      const s = await serveCommand(rest);
      if (s.close) {
        const stop = (): void => void s.close!();
        process.once('SIGINT', stop);
        process.once('SIGTERM', stop);
      }
      return s.result;
    }
    case 'schema':
      if (rest.length === 1 && rest[0] === 'views') return ok(viewsSummary());
      if (rest.length === 1 && rest[0] === 'workflow') return ok(workflowSummary());
      return rest.length
        ? usageError(`'schema' takes no arguments, 'views' or 'workflow'`)
        : ok(schemaSummary());
    default:
      return usageError(`unknown command '${cmd}'`, didYouMean(cmd, COMMANDS) ?? USAGE);
  }
}

async function openapi(args: readonly string[]): Promise<CliResult> {
  if (args.length !== 1 || args[0]!.startsWith('-')) {
    return usageError('openapi needs one app directory', 'specdesk openapi <dir>');
  }
  const { model, diagnostics } = await loadSpecDir(args[0]!);
  if (!model) {
    const lines = diagnostics.map(formatDiagnostic);
    lines.push(`spec has ${diagnostics.length} error(s); run specdesk check`);
    return { code: 1, stdout: lines.join('\n'), stderr: '' };
  }
  return ok(JSON.stringify(toOpenApi(model), null, 2));
}

async function check(args: readonly string[]): Promise<CliResult> {
  const flags = new Set(args.filter((a) => a.startsWith('-')));
  const dirs = args.filter((a) => !a.startsWith('-'));
  for (const f of flags) {
    if (f !== '--json' && f !== '--all') {
      return usageError(`unknown option '${f}' for check`, 'options: --json, --all');
    }
  }
  if (dirs.length !== 1) return usageError('check needs exactly one app directory');
  return checkDir(dirs[0]!, { json: flags.has('--json'), all: flags.has('--all') });
}

/** `check` output for an app dir; `overrides` checks proposed file texts (see loadSpecDir). */
export async function checkDir(
  dir: string,
  opts: { json?: boolean; all?: boolean; overrides?: Record<string, string> } = {},
): Promise<CliResult> {
  const { model, diagnostics } = await loadSpecDir(dir, opts.overrides);
  const files = new Set(diagnostics.map((d) => d.file)).size;
  const summary = model
    ? `ok ${model.app.name}: ${model.objects.length} objects, ${countFields(model.objects)} fields${model.views?.length ? `, ${model.views.length} views` : ''}${model.pages?.length ? `, ${model.pages.length} page${model.pages.length === 1 ? '' : 's'}` : ''}`
    : `${diagnostics.length} error${diagnostics.length === 1 ? '' : 's'} in ${files} file${files === 1 ? '' : 's'}`;
  const code = model ? 0 : 1;

  if (opts.json) {
    const out = { ok: code === 0, summary, diagnostics: diagnostics.map(jsonDiagnostic) };
    return { code, stdout: JSON.stringify(out), stderr: '' };
  }
  const limit = opts.all ? Infinity : DEFAULT_LIMIT;
  const lines = diagnostics.slice(0, limit).map(formatDiagnostic);
  if (diagnostics.length > limit) {
    lines.push(`... ${diagnostics.length - limit} more (use --all)`);
  }
  lines.push(summary);
  return { code, stdout: lines.join('\n'), stderr: '' };
}

function countFields(
  objects: readonly { fields: readonly { fields?: readonly unknown[] }[] }[],
): number {
  let n = 0;
  for (const o of objects) for (const f of o.fields) n += 1 + (f.fields?.length ?? 0);
  return n;
}

function jsonDiagnostic(d: Diagnostic): Diagnostic & { hint: string } {
  return { ...d, hint: d.hint ?? CODES[d.code].hint };
}

function explain(args: readonly string[]): CliResult {
  if (args.length === 0) {
    return ok(
      Object.entries(CODES)
        .map(([code, c]) => `${code} ${c.title}`)
        .join('\n'),
    );
  }
  if (args.length > 1) return usageError('explain takes one code');
  const code = args[0]!.toUpperCase();
  if (!(code in CODES)) {
    return usageError(
      `unknown code '${args[0]!}'`,
      didYouMean(code, Object.keys(CODES)) ?? "run 'specdesk explain' to list codes",
    );
  }
  const c = CODES[code as Code];
  return ok(`${code} ${c.title}\n${c.explain}\nfix: ${c.hint}`);
}
