// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Reference pages of the docs site generated from the sources (D-122): spec language,
 * diagnostic codes, CLI usage, MCP tools, REST API and the hook context. They are
 * committed under docs/site; reference.test.ts fails when one is stale
 * (UPDATE_GOLDEN=1 rewrites them).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { toOpenApi } from '@specdesk/server';
import {
  loadSpecDir,
  schemaSummary,
  routesSummary,
  signalsSummary,
  viewsSummary,
  workflowSummary,
} from '@specdesk/spec';
import { ADMIN_USAGE } from './admin.js';
import { DATA_USAGE } from './data.js';
import { DB_USAGE, UPGRADE_USAGE } from './db.js';
import { I18N_USAGE } from './i18n.js';
import { USAGE, allCodes, run } from './index.js';
import { JOBS_USAGE } from './jobs.js';
import { MCP_USAGE, createMcpServer } from './mcp.js';
import { PRINT_USAGE, RENDER_USAGE } from './render.js';
import { PACKAGE_USAGE } from './package.js';
import { SCAFFOLD_USAGE } from './scaffold.js';
import { SERVE_USAGE } from './serve.js';

const ROOT = new URL('../../../', import.meta.url);
const EXAMPLE = fileURLToPath(new URL('examples/purchasing', ROOT));

const GENERATED = (source: string) =>
  `<!-- Generated from ${source} by packages/cli/src/reference.ts; do not edit. -->`;

const block = (text: string, lang = 'text') => `\`\`\`${lang}\n${text.trimEnd()}\n\`\`\``;
const cell = (s: string) => s.replace(/([|<>])/g, '\\$1').replace(/\n/g, ' ');

/** Checked by hand against the purchasing example (faz-27/03). */
const API_EXAMPLE = [
  '```sh',
  'API=http://localhost:3000/api/v1',
  'TOKEN=$(curl -s $API/_auth/login \\',
  `  --json '{"email": "ann@example.com", "password": "..."}' | jq -r .data.token)`,
  `alias api='curl -s -g -H "authorization: Bearer '$TOKEN'"'`,
  '',
  '# create, read, change (a change names the version it was made on), delete',
  `api $API/item --json '{"item_code": "BOLT-8", "item_name": "Bolt M8"}'`,
  'api $API/item/<id>',
  `api -X PATCH $API/item/<id> --json '{"version": 1, "item_name": "Bolt M8, steel"}'`,
  'api -X DELETE $API/item/<id>',
  '',
  '# filter, search, sort, page; the same as a file',
  "api $API'/purchase_order?status=approved&grand_total[gte]=1000&sort=-order_date&limit=20'",
  "api $API'/supplier?q=acme'",
  "api $API'/supplier?format=csv' > suppliers.csv",
  '```',
  '',
  'A change with an old version answers 409, without one 428; the header `If-Match: "1"` does the same ' +
    'as `version`. Filters are `field=value` or `field[op]=value` with ne, gt, gte, lt, lte, in, like, null; ' +
    '`has` for fields with several options.',
].join('\n');

/** Names of the code families, in the order of the agent guide. */
const FAMILIES: Record<string, string> = {
  SD: 'Spec',
  EX: 'Expressions',
  VW: 'Views',
  WF: 'Workflows',
  HK: 'Hooks',
  JB: 'Jobs',
  SC: 'Scaffold',
  FL: 'Files',
  SG: 'Signals',
  DV: 'Validation',
  DA: 'Data',
  IM: 'Import',
  PE: 'Permissions',
  QL: 'List queries',
  MG: 'Migrations',
  PL: 'Platform',
  AU: 'Authentication',
  AP: 'API',
  ST: 'Studio',
  UI: 'Browser',
  IN: 'Translations',
  BK: 'Backups',
  DC: 'Docs site',
  PK: 'Packages',
};

function specPage(): string {
  return [
    '# Reference: spec language',
    GENERATED('specdesk schema'),
    'The whole spec language on one page, as `specdesk schema` and `specdesk schema ' +
      'views|workflow|signals|routes` print it. See [concepts](concepts.md) for an introduction.',
    '## Objects and fields',
    block(schemaSummary()),
    '## Views',
    block(viewsSummary()),
    '## Workflows',
    block(workflowSummary()),
    '## Signals',
    block(signalsSummary()),
    '## Routes',
    block(routesSummary()),
  ].join('\n\n');
}

function codesPage(): string {
  const byFamily = new Map<string, [string, { title: string; hint: string }][]>();
  for (const [code, info] of allCodes()) {
    const f = code.slice(0, 2);
    byFamily.set(f, [...(byFamily.get(f) ?? []), [code, info]]);
  }
  const order = [...Object.keys(FAMILIES), ...[...byFamily.keys()].sort()];
  const out = [
    '# Reference: diagnostic codes',
    GENERATED('specdesk explain'),
    'Every message is `file:line CODE message` and usually a one-line hint. ' +
      '`specdesk explain <code>` prints the same text.',
  ];
  for (const f of [...new Set(order)].filter((x) => byFamily.has(x))) {
    out.push(`## ${f} — ${FAMILIES[f] ?? f}`);
    const rows = byFamily.get(f)!.map(([c, i]) => `| ${c} | ${cell(i.title)} | ${cell(i.hint)} |`);
    out.push(['| Code | Meaning | Hint |', '| --- | --- | --- |', ...rows].join('\n'));
  }
  return out.join('\n\n');
}

function cliPage(): string {
  const commands: [string, string][] = [
    ['scaffold', SCAFFOLD_USAGE],
    ['package, add', PACKAGE_USAGE],
    ['db', DB_USAGE],
    ['upgrade', UPGRADE_USAGE],
    ['admin', ADMIN_USAGE],
    ['serve', SERVE_USAGE],
    ['render', RENDER_USAGE],
    ['print', PRINT_USAGE],
    ['data', DATA_USAGE],
    ['i18n', I18N_USAGE],
    ['jobs', JOBS_USAGE],
    ['mcp', MCP_USAGE],
  ];
  return [
    '# Reference: CLI',
    GENERATED('the CLI usage texts'),
    'From source, run `pnpm specdesk <command>`; in the container,' +
      ' `node /opt/specdesk/bin/specdesk.js <command>`.',
    '## Commands',
    block(USAGE),
    ...commands.flatMap(([name, text]) => [`## ${name}`, block(text)]),
  ].join('\n\n');
}

interface ToolInfo {
  name: string;
  description?: string;
  inputSchema: {
    properties?: Record<string, { type?: string; enum?: string[] }>;
    required?: string[];
  };
}

async function mcpPage(): Promise<string> {
  const server = createMcpServer({ dir: EXAMPLE }, run, '0.0.0');
  const client = new Client({ name: 'reference', version: '0.0.0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const { tools } = (await client.listTools()) as { tools: ToolInfo[] };
  await client.close();
  const rows = tools.map((t) => {
    const props = Object.entries(t.inputSchema.properties ?? {}).map(([k, v]) => {
      const req = t.inputSchema.required?.includes(k) ? '' : '?';
      const type = v.enum ? v.enum.join('\\|') : (v.type ?? 'any');
      return `\`${k}${req}\`: ${type}`;
    });
    return `| \`${t.name}\` | ${cell(t.description ?? '')} | ${props.join(', ') || '–'} |`;
  });
  return [
    '# Reference: MCP tools',
    GENERATED('specdesk mcp (tools/list)'),
    '`specdesk mcp <app-dir> [--pglite <path> --user <email>]` serves these tools over stdio. ' +
      'Without a database, `render` and `data` use sample data. ' +
      'On a real database (`DATABASE_URL`) `data` only reads: agents change records only in ' +
      'their own PGlite database. `?` marks an optional argument.',
    ['| Tool | What it does | Arguments |', '| --- | --- | --- |', ...rows].join('\n'),
  ].join('\n\n');
}

async function apiPage(): Promise<string> {
  const { model } = await loadSpecDir(EXAMPLE);
  const doc = toOpenApi(model!) as {
    paths: Record<string, Record<string, { summary?: string }>>;
  };
  const platform: string[] = [];
  const objects: string[] = [];
  for (const [path, ops] of Object.entries(doc.paths)) {
    for (const [method, op] of Object.entries(ops)) {
      if (method === 'parameters') continue;
      const row = `| ${method.toUpperCase()} | \`/api/v1${path}\` | ${cell(op.summary ?? '')} |`;
      (path.startsWith('/_') || path === '/openapi.json' ? platform : objects).push(row);
    }
  }
  const head = ['| Method | Path | Summary |', '| --- | --- | --- |'];
  return [
    '# Reference: REST API',
    GENERATED('specdesk openapi examples/purchasing'),
    'Every app gets the same routes for each object; `specdesk openapi <app-dir>` prints the ' +
      'full OpenAPI 3.1 document with request and response schemas. Requests carry a token ' +
      '(`Authorization: Bearer <token>`) or the session cookie; those who sign in, `/api/v1/_health`, ' +
      '`/api/v1/_brand` and the [public forms](forms.md) (`/api/v1/_forms/<name>`) need neither. Errors ' +
      'are `{"errors": [{"target", "code", "message", "hint", "text"}]}`; `target` is the field or parameter, `text` says it to a person in their language (their choice, else `Accept-Language`).',
    '## In short',
    API_EXAMPLE,
    '## Platform routes',
    [...head, ...platform].join('\n'),
    '## Object routes (example: the purchasing app)',
    [...head, ...objects].join('\n'),
  ].join('\n\n');
}

/** The source text of an exported interface or type, with the doc comment right above it. */
function declaration(file: string, name: string): string {
  const text = readFileSync(new URL(file, ROOT), 'utf8');
  const m = new RegExp(`^export (interface|type) ${name}\\b`, 'm').exec(text);
  if (!m) throw new Error(`no declaration ${name} in ${file}`);
  let start = m.index;
  const before = text.slice(0, start);
  if (before.endsWith('*/\n')) start = before.lastIndexOf('/**');
  const rest = text.slice(m.index);
  const end = m[1] === 'interface' ? rest.indexOf('\n}') + 2 : rest.search(/;\n(\n|$)/) + 1;
  return text.slice(start, m.index + end).trimEnd();
}

const TYPED_HOOK = `import type { HookContext, HookDoc } from '@specdesk/core';
import type { Objects } from './_types.d.ts';

export function check_due(ctx: HookContext<Objects, 'loan'>, doc: HookDoc<Objects, 'loan'>): void {
  if (doc.due && doc.due < ctx.today) ctx.fail('due', 'XX001', 'the due date is in the past');
}`;

function hooksPage(): string {
  const types = 'packages/core/src/hooks/types.ts';
  const jobs = 'packages/core/src/jobs/runner.ts';
  const routes = 'packages/core/src/routes/run.ts';
  return [
    '# Reference: hook context',
    GENERATED(`${types}, ${jobs} and ${routes}`),
    'A hook is a function exported by `hooks/<object>.ts` and named in the spec ' +
      '(`hooks: { before_save: check_dates }` or a workflow transition `hook:`). Jobs are ' +
      'exported by `hooks/_jobs.ts` and scheduled in `app.yaml`. Time and records come from ' +
      '`ctx`, never from the machine (HK003).',
    '`specdesk types <dir>` writes `hooks/_types.d.ts` with the fields of each object. A hook that uses ' +
      'it does not compile with a field, object or option the spec does not have:',
    block(TYPED_HOOK, 'ts'),
    '`before_save` gets a `HookDoc`: a new record has no id yet, and what was not given is missing. ' +
      "The other hooks and `prev` get the record, `Objects['loan']`. `before_save` and the hook of a transition run " +
      'before the record is written: they change the fields of `doc`; `after_save` runs after it and writes the ' +
      'record with `ctx.records.update`; `ctx.records.transition` runs a step of a workflow. Decimals and money are strings, so ' +
      '`Number()` comes before a sum. A job takes `JobContext<Objects>`. Without the file, or in a hook ' +
      'for several apps, `HookContext` and `HookDoc` alone take any name.',
    '## HookFn',
    block(declaration(types, 'HookFn'), 'ts'),
    '## HookContext',
    block(declaration(types, 'HookContext'), 'ts'),
    block(declaration(types, 'DayTools'), 'ts'),
    '## HookDoc',
    block(declaration(types, 'HookDoc'), 'ts'),
    '## HookRecords',
    block(declaration(types, 'HookRecords'), 'ts'),
    '## AttachPdfOptions',
    block(declaration(types, 'AttachPdfOptions'), 'ts'),
    '## JobContext',
    block(declaration(jobs, 'JobContext'), 'ts'),
    '## RouteContext',
    'For the functions of [routes of your own](routes.md), in `hooks/_routes.ts`.',
    block(declaration(routes, 'RouteContext'), 'ts'),
    block(declaration(routes, 'RouteBase'), 'ts'),
    'For the `ask` of a route, which [asks another server](routes.md#asking-another-server):',
    block(declaration(routes, 'AskContext'), 'ts'),
  ].join('\n\n');
}

/** File name → markdown of every generated reference page. */
export async function referencePages(): Promise<Record<string, string>> {
  return {
    'reference-spec.md': specPage() + '\n',
    'reference-codes.md': codesPage() + '\n',
    'reference-cli.md': cliPage() + '\n',
    'reference-mcp.md': (await mcpPage()) + '\n',
    'reference-api.md': (await apiPage()) + '\n',
    'reference-hooks.md': hooksPage() + '\n',
  };
}
