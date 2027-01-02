// SPDX-License-Identifier: AGPL-3.0-or-later
import { checkHookNames } from './hook-names.js';
import { PACKAGE_USAGE, addCommand, packageCommand } from './package.js';
import { JOBS_USAGE, jobsCommand } from './jobs.js';
import { MCP_USAGE, mcpCommand } from './mcp.js';
import { readFileSync } from 'node:fs';
import {
  CODES,
  didYouMean,
  formatDiagnostic,
  loadSpecDir,
  hooksSummary,
  schemaSummary,
  routesSummary,
  signalsSummary,
  viewsSummary,
  workflowSummary,
  type Diagnostic,
} from '@specdesk/spec';
import { ADMIN_USAGE, adminCommand } from './admin.js';
import { DB_USAGE, UPGRADE_USAGE, dbCommand, upgradeCommand } from './db.js';
import { i18nCommand } from './i18n.js';
import { RENDER_USAGE, PRINT_USAGE, printCommand, renderCommand } from './render.js';
import { SCAFFOLD_USAGE, scaffoldCommand } from './scaffold.js';
import { typesCommand } from './types.js';
import { DATA_USAGE, dataCommand } from './data.js';
import { ROUTE_USAGE, routeCommand } from './route.js';
import { SERVE_USAGE, serveCommand } from './serve.js';
import { cliVersion } from './version.js';
import { DOCS_CODES } from '@specdesk/docs';
import { API_CODES, toOpenApi } from '@specdesk/server';
import {
  BACKUP_CODES,
  DATA_CODES,
  MIGRATION_CODES,
  PLATFORM_CODES,
  QUERY_CODES,
  VALIDATION_CODES,
  FolderInUse,
  NewerDatabaseError,
  ValidationError,
  faultOf,
  missingInDatabase,
} from '@specdesk/core';

export { createMcpServer, type McpOptions } from './mcp.js';

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Diagnostics printed before the output is cut short (use --all for every one). */
export const DEFAULT_LIMIT = 20;

export const USAGE = [
  'usage: specdesk <command>',
  '  check <dir> [--json] [--all]   validate the app spec in <dir>',
  '  explain [<code>]               explain a diagnostic code (no code: list all)',
  '  guide                          the agent guide (llms.txt): layout, loop, tools, codes',
  '  schema [views|workflow|hooks|signals|routes]',
  '                                 print the spec language, or one part of it, in short',
  '  scaffold app <dir> | object <dir> <name> --fields "code:text!,qty:decimal"',
  '                                 start an app or an object (run for the field syntax)',
  '  package new|check <dir>        start or check a package (objects, views, hooks to reuse)',
  '  add <app> <package>[@<range>]  use a package in an app (app.yaml use), then check',
  '  db plan|apply <dir> [--pglite <path>] [--allow-destructive] [--sql]',
  '  db move <dir> <object>.<field> <old>=<new> [...] --user <email>   (records with an option that goes)',
  '  db number <dir> <object> [--pglite <path>]   (numbers for records from before naming)',
  '  db names <dir> [--give <old>=<object>]   (what stands under names nobody has)',
  '  db verify [--pglite <path>]   (was the history changed in the database itself?)',
  '                                 migrate a database to the spec (or DATABASE_URL)',
  '  upgrade <dir> --check [--pglite <path>]',
  '                                 what upgrading the database would change; changes nothing',
  '  admin <command>                tenants, users, members, API keys (run for usage)',
  '  render --text <dir> [<route>] [--as <role>] [--lang tr]',
  '                                 print a screen as text (sample data unless --pglite --user); a report with --pdf <file>',
  '  print <dir> <object> <id|@n> --out <file> [--view <name>] [--format zpl [--dpi 300]] [--lang tr] [--paper Letter]',
  "                                 a record's print format as PDF, or ZPL for a label printer (sample data unless --pglite --user)",
  '  jobs list|run <dir> [<name>]   scheduled jobs: next runs, or run one now',
  '  data export|import <dir> <object> [<file.csv>] --user <email>',
  '                                 rows to CSV/JSON, or CSV into the app (run for options)',
  '  data insert|update|copy|transition|attach <dir> <object> ...   one record, also at a server',
  '  route <dir> [<name>] [--values <json>]   ask or try a route of hooks/_routes.ts (sample data unless --user or --server)',
  '  i18n export|import <dir> --lang <l>',
  '                                 texts as CSV for translators, or the CSV back into the spec',
  '  openapi <dir>                  print the OpenAPI 3.1 document of the REST API',
  '  types <dir>                    hooks/_types.d.ts: the fields of each object, for typed hooks',
  '  mcp <dir> [--pglite <path> --user <email>]',
  '                                 serve the app as MCP tools over stdio (for agents)',
  '  serve <dir> [--pglite <path>] [--port <n>] [--host <addr>] [--migrate]',
  '                                 serve the REST API at /api/v1 (or DATABASE_URL)',
  '  --version',
].join('\n');

const COMMANDS = [
  'check',
  'explain',
  'guide',
  'schema',
  'scaffold',
  'package',
  'add',
  'db',
  'upgrade',
  'admin',
  'openapi',
  'types',
  'print',
  'i18n',
  'jobs',
  'data',
  'route',
  'mcp',
  'serve',
  '--version',
  '--help',
];

/** What `specdesk <command> --help` says; the others are in the list of all commands. */
const HELP: Record<string, string | undefined> = {
  admin: ADMIN_USAGE,
  data: DATA_USAGE,
  route: ROUTE_USAGE,
  db: DB_USAGE,
  jobs: JOBS_USAGE,
  mcp: MCP_USAGE,
  package: PACKAGE_USAGE,
  print: PRINT_USAGE,
  render: RENDER_USAGE,
  scaffold: SCAFFOLD_USAGE,
  serve: SERVE_USAGE,
  upgrade: UPGRADE_USAGE,
};

const ok = (stdout: string): CliResult => ({ code: 0, stdout, stderr: '' });
const usageError = (message: string, hint = "run 'specdesk --help'"): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `cli ${message}\n  hint: ${hint}`,
});

/** The agent guide shipped with the CLI (packages/cli/llms.txt, copied to docs/llms.txt). */
export function guide(): string {
  return readFileSync(new URL('../llms.txt', import.meta.url), 'utf8').trimEnd();
}

/** Reads the CLI version from this package's package.json. */
export const version = cliVersion;

/** Runs the CLI with the given arguments (without node and script path). */
export async function run(argv: readonly string[]): Promise<CliResult> {
  try {
    return await dispatch(argv);
  } catch (e) {
    // Any command may meet a database of a newer release: a message, not a stack.
    if (e instanceof NewerDatabaseError || e instanceof FolderInUse)
      return { code: 1, stdout: '', stderr: e.message };
    // Nor for what the machines do: a database that is not there, a full disk.
    const fault = faultOf(e);
    if (fault === 'connection' || fault === 'time')
      return { code: 1, stdout: '', stderr: (e as Error).message };
    // A rule of the app refused a record the command made itself: the samples of a screen.
    if (e instanceof ValidationError)
      return {
        code: 1,
        stdout: '',
        stderr: `${e.message}\n  hint: no sample record meets this; show your own with --pglite <path> --user <email>`,
      };
    const missing = missingInDatabase(e);
    if (missing !== undefined)
      return {
        code: 1,
        stdout: '',
        stderr: `the database is behind the spec: ${missing.slice(0, 200)}\n  hint: specdesk db apply <dir>`,
      };
    if (fault === 'room')
      return {
        code: 1,
        stdout: '',
        stderr: `no room left on the disk: ${(e as Error).message}\n  hint: make room and run it again; nothing half done was kept`,
      };
    throw e;
  }
}

async function dispatch(argv: readonly string[]): Promise<CliResult> {
  const [cmd, ...rest] = argv;
  if (cmd && rest.some((a) => a === '--help' || a === '-h')) return ok(HELP[cmd] ?? USAGE);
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
    case 'guide':
      return rest.length ? usageError("'guide' takes no arguments") : ok(guide());
    case 'package':
      return packageCommand(rest);
    case 'add':
      return addCommand(rest);
    case 'db':
      return dbCommand(rest);
    case 'upgrade':
      return upgradeCommand(rest);
    case 'scaffold':
      // One word asks how that is written: `scaffold object`.
      return rest.length > 1 ? scaffoldCommand(rest) : ok(SCAFFOLD_USAGE);
    case 'openapi':
      return openapi(rest);
    case 'types':
      return typesCommand(rest);
    case 'jobs':
      return jobsCommand(rest);
    case 'route':
      return routeCommand(rest);
    case 'data':
      return dataCommand(rest);
    case 'admin':
      return adminCommand(rest);
    case 'render':
      return renderCommand(rest);
    case 'print':
      return printCommand(rest);
    case 'i18n':
      return i18nCommand(rest);
    case 'mcp':
      return mcpCommand(rest, run, version());
    case 'serve': {
      const s = await serveCommand(rest, process.env, { version: version() });
      if (s.close) {
        // Graceful shutdown (D-119); a second signal stops at once.
        const stop = (signal: string): void => {
          process.stderr.write(`${signal}: finishing running requests, then stopping\n`);
          process.once(signal, () => process.exit(1));
          void s.close!().then(() => process.exit(0));
        };
        process.once('SIGINT', stop);
        process.once('SIGTERM', stop);
      }
      return s.result;
    }
    case 'schema':
      if (rest.length === 1 && rest[0] === 'views') return ok(viewsSummary());
      if (rest.length === 1 && rest[0] === 'workflow') return ok(workflowSummary());
      if (rest.length === 1 && rest[0] === 'hooks') return ok(hooksSummary());
      if (rest.length === 1 && rest[0] === 'signals') return ok(signalsSummary());
      if (rest.length === 1 && rest[0] === 'routes') return ok(routesSummary());
      return rest.length
        ? usageError(
            `'schema' takes no arguments, 'views', 'workflow', 'hooks', 'signals' or 'routes'`,
          )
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
  return checkDir(dirs[0]!, {
    json: flags.has('--json'),
    all: flags.has('--all'),
    hooks: true,
  });
}

/** How many errors of other files a write names. */
const OTHERS = 3;

/** `check` output for an app dir; `overrides` checks proposed file texts (see loadSpecDir). */
export async function checkDir(
  dir: string,
  opts: {
    json?: boolean;
    all?: boolean;
    overrides?: Record<string, string>;
    /** The file just written: errors in the others take one line. */
    file?: string;
    /** Compiles the hooks too, about a second at first (HK005). */
    hooks?: boolean;
  } = {},
): Promise<CliResult> {
  const loaded = await loadSpecDir(dir, opts.overrides);
  const { model, diagnostics, allowed } = loaded;
  // A proposed change brings the types along when it is written.
  const warnings = [
    ...(loaded.warnings ?? []).filter((w) => !opts.overrides || w.code !== 'HK004'),
    ...(opts.hooks && model ? checkHookNames(dir, model, opts.overrides) : []),
  ];
  const files = new Set(diagnostics.map((d) => d.file)).size;
  const summary = model
    ? `ok ${model.app.name}: ${model.objects.length} objects, ${countFields(model.objects)} fields${model.views?.length ? `, ${model.views.length} views` : ''}${model.pages?.length ? `, ${model.pages.length} page${model.pages.length === 1 ? '' : 's'}` : ''}`
    : `${diagnostics.length} error${diagnostics.length === 1 ? '' : 's'} in ${files} file${files === 1 ? '' : 's'}`;
  const code = model ? 0 : 1;
  const warned = warnings.length
    ? `${summary}; ${warnings.length} warning${warnings.length === 1 ? '' : 's'}`
    : summary;

  if (opts.json) {
    const out = {
      ok: code === 0,
      summary: warned,
      diagnostics: diagnostics.map(jsonDiagnostic),
      ...(warnings.length ? { warnings: warnings.map(jsonDiagnostic) } : {}),
      ...(allowed ? { allowed } : {}),
    };
    return { code, stdout: JSON.stringify(out), stderr: '' };
  }
  const limit = opts.all ? Infinity : DEFAULT_LIMIT;
  const others = opts.file === undefined ? [] : diagnostics.filter((d) => d.file !== opts.file);
  const all = [...diagnostics.filter((d) => !others.includes(d)), ...warnings];
  const lines = all.slice(0, limit).map(formatDiagnostic);
  if (all.length > limit) {
    lines.push(`... ${all.length - limit} more (use --all)`);
  }
  if (others.length) {
    const named = others.slice(0, OTHERS).map((d) => `${d.file}:${d.line} ${d.code} ${d.message}`);
    const more = others.length - named.length;
    lines.push(`in other files: ${named.join('; ')}${more ? `; ${more} more (check)` : ''}`);
  }
  lines.push(warned);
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

interface CodeInfo {
  title: string;
  hint: string;
  explain?: string;
}

/** Codes the web UI reports itself (not from the server). */
const UI_CODES = {
  UI001: {
    title: 'unexpected error in the browser',
    hint: 'reload the page; if it happens again, report the message',
  },
};

/** Every code the platform reports: spec check codes and runtime codes (D-087). */
export function allCodes(): Map<string, CodeInfo> {
  const tables: Record<string, CodeInfo>[] = [
    CODES,
    VALIDATION_CODES,
    DATA_CODES,
    QUERY_CODES,
    MIGRATION_CODES,
    PLATFORM_CODES,
    BACKUP_CODES,
    DOCS_CODES,
    API_CODES,
    UI_CODES,
  ];
  return new Map(tables.flatMap((t) => Object.entries(t)).sort(([a], [b]) => a.localeCompare(b)));
}

function explain(args: readonly string[]): CliResult {
  const codes = allCodes();
  if (args.length === 0) return ok([...codes].map(([code, c]) => `${code} ${c.title}`).join('\n'));
  if (args.length > 1) return usageError('explain takes one code');
  const code = args[0]!.toUpperCase();
  const c = codes.get(code);
  if (!c) {
    return usageError(
      `unknown code '${args[0]!}'`,
      didYouMean(code, [...codes.keys()]) ?? "run 'specdesk explain' to list codes",
    );
  }
  return ok([`${code} ${c.title}`, ...(c.explain ? [c.explain] : []), `fix: ${c.hint}`].join('\n'));
}
