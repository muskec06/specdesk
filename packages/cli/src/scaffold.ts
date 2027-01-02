// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `specdesk scaffold app|object` (faz-6/03a, D-085): minimal, valid starting files. Labels are
 * left out (they default from names) so generated files stay short for agents.
 */
import { keepLines } from './yaml-style.js';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  FIELD_TYPES,
  HOOK_EVENTS,
  HOOK_TYPES,
  loadSpecDir,
  parseFlow,
  redrawWorkflow,
  workflowLine,
  RESERVED_FIELD_NAMES,
  type ObjectDef,
  type SignalDef,
} from '@specdesk/spec';
import { isMap, isScalar, isSeq, parseDocument, YAMLSeq, type Document } from 'yaml';
import { patchYaml } from './mcp-write.js';
import type { CliResult } from './index.js';
import { checkWritten, writeTypes } from './types.js';
import { readSheets, scaffoldSheets } from './scaffold-sheet.js';
import { scaffoldTables, sourceTables, type FromDb } from './scaffold-db.js';

export const SCAFFOLD_USAGE = [
  'usage: specdesk scaffold app <dir> [--roles a,b] [--from <sheet.xlsx|.csv> ...]',
  '       specdesk scaffold object <dir> <name> --fields "<f>,<f>,..."',
  '  field: name:type  then  >target (link)  =a|b|c (select)  ! (required)',
  '  e.g. "code:text!,qty:decimal,supplier:link>supplier!,status:select=draft|done"',
  '       specdesk scaffold object <dir> [<name>] --from <sheet.xlsx|.csv> ... [--dry-run]',
  '  --from: fields, options and links are proposed from the columns, one object per sheet',
  '       specdesk scaffold app|object <dir> --from-db <postgresql://...|VARIABLE>',
  '                [--schema public] [--tables a,b] [--dry-run]',
  '  --from-db: one object per table of a PostgreSQL database, which is only read',
  '       specdesk scaffold hook <dir> <object> <event> <name>',
  '       specdesk scaffold workflow <dir> <object> --states "a > b | c" [--field status]',
  '  one that is there: without --states its line; a changed line keeps the roles of steps that stay',
  '  or as one draws it: --states "draft > send:sent > accept:accepted | decline:declined, declined > again:draft"',
  '       specdesk scaffold component <dir> <name> [--page | --widget | --edits | --signal <signal>]',
].join('\n');

const NAME = /^[a-z][a-z0-9_]{0,62}$/;
const COMPACT_TYPES = FIELD_TYPES.filter((t) => t !== 'table');

const usage = (message: string): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `cli ${message}\n  hint: run 'specdesk scaffold' for the syntax`,
});

export interface CompactField {
  name: string;
  type: string;
  required: boolean;
  to?: string;
  options?: string[];
}

/** Parses the compact field list; returns fields or `--fields:<n> SC001 ...` lines. */
export function parseFields(spec: string): CompactField[] | string[] {
  const out: CompactField[] = [];
  const errors: string[] = [];
  spec
    .split(',')
    .map((s) => s.trim())
    .forEach((item, i) => {
      const bad = (msg: string, hint: string) =>
        errors.push(`--fields:${i + 1} SC001 ${msg} in '${item}'\n  hint: ${hint}`);
      // `book>book!` and `book:link!>book` can only mean one thing (faz-17/05).
      const plain = item
        .replace(/^(\w+)>/, '$1:link>')
        .replace(/^(\w+:[a-z]+)!([>=][^!]+)$/, '$1$2!');
      const m = /^([^:]+):([a-z]+)(?:>([^!=]+)|=([^!]+))?(!)?$/.exec(plain);
      if (!m) return bad('not name:type', 'write name:type, e.g. qty:decimal or code:text!');
      const [, name, type, to, opts, req] = m as unknown as [
        string,
        string,
        string,
        string?,
        string?,
        string?,
      ];
      if (!NAME.test(name))
        return bad(`bad name '${name}'`, 'lower_snake_case, starting with a letter');
      if ((RESERVED_FIELD_NAMES as readonly string[]).includes(name))
        return bad(`'${name}' is a platform field`, 'pick another name');
      if (!(COMPACT_TYPES as readonly string[]).includes(type))
        return bad(
          `unknown type '${type}'`,
          `types: ${COMPACT_TYPES.join(', ')} (tables: edit the YAML)`,
        );
      if (type === 'link' && !to) return bad('link needs a target', `write ${name}:link>object`);
      if (type !== 'link' && to) return bad(`'>' is only for links`, `write ${name}:link>${to}`);
      const choice = type === 'select' || type === 'multiselect';
      if (choice && !opts) return bad('select needs options', `write ${name}:select=a|b`);
      if (!choice && opts) return bad(`'=' is only for selects`, `write ${name}:select=${opts}`);
      if (out.some((f) => f.name === name)) return bad(`'${name}' twice`, 'one entry per field');
      out.push({
        name,
        type,
        required: req === '!',
        ...(to ? { to: to.trim() } : {}),
        ...(opts ? { options: opts.split('|').map((o) => o.trim()) } : {}),
      });
    });
  return errors.length ? errors : out;
}

/** objects/<name>.yaml text. */
/** Roles that may change records (every right) and those that only read them. */
export interface ObjectAccess {
  change: readonly string[];
  read: readonly string[];
}

/** The lines below `permissions:`; without `access` every role gets every right. */
export function permissionLines(roles: readonly string[], access?: ObjectAccess): string[] {
  const may = (r: string) =>
    !access || access.change.includes(r) ? 'all' : access.read.includes(r) ? '[read]' : undefined;
  return roles.flatMap((r) => (may(r) ? [`  ${r}: ${may(r)}`] : []));
}

/** What is wrong with `access` for an app with these roles. */
export function accessProblem(roles: readonly string[], access: ObjectAccess): string | undefined {
  const unknown = [...access.change, ...access.read].find((r) => !roles.includes(r));
  if (unknown !== undefined) return `no role '${unknown}'; roles: ${roles.join(', ')}`;
  return access.change.length ? undefined : 'name a role that may change the records';
}

export function objectYaml(
  name: string,
  fields: readonly CompactField[],
  roles: readonly string[],
  /** Without it every role gets every right. */
  access?: ObjectAccess,
) {
  // Without a title field links and record pages show the record id (faz-19/04).
  const title = fields.find((f) => f.type === 'text')?.name;
  const lines = [`object: ${name}`, ...(title ? [`title_field: ${title}`] : []), 'fields:'];
  for (const f of fields) {
    const keys = [`type: ${f.type}`];
    if (f.to) keys.push(`to: ${f.to}`);
    if (f.options) keys.push(`options: [${f.options.join(', ')}]`);
    if (f.options && f.type === 'select') keys.push(`default: ${f.options[0]}`);
    if (f.required) keys.push('required: true');
    lines.push(`  ${f.name}: { ${keys.join(', ')} }`);
  }
  lines.push('permissions:', ...permissionLines(roles, access));
  return `${lines.join('\n')}\n`;
}

/** views/<name>.yaml text: a list with the first columns. */
export function viewsYaml(name: string, fields: readonly CompactField[]) {
  const cols = fields
    .filter((f) => f.type !== 'longtext' && f.type !== 'attachment')
    .slice(0, 5)
    .map((f) => f.name);
  return `object: ${name}\nviews:\n  list:\n    type: list\n    columns: [${cols.join(', ')}]\n`;
}

/** Adds `name` to the last menu group of views/_app.yaml (comments kept); false if none. */
export function addToMenu(text: string, name: string): string | undefined {
  const doc = parseDocument(text);
  const menu = doc.get('menu', true);
  if (!isSeq(menu) || menu.items.length === 0) return undefined;
  const last = menu.items[menu.items.length - 1];
  if (!isMap(last)) return undefined;
  const items = last.get('items', true);
  if (isSeq(items)) items.add(name);
  else last.set('items', Object.assign(new YAMLSeq(), { items: [name], flow: true }));
  return keepLines(text, doc.toString({ lineWidth: 0 }));
}

/**
 * Removes `name` from every menu group and from `hidden` of views/_app.yaml (comments kept),
 * dropping groups left empty. Returns the new text, '' when nothing is left in the file, or
 * undefined when unchanged.
 */
export function removeFromMenu(text: string, name: string): string | undefined {
  const doc = parseDocument(text);
  const menu = doc.get('menu', true);
  let changed = false;
  const hidden = doc.get('hidden', true);
  if (isSeq(hidden)) {
    const kept = hidden.items.filter((i) => String(isScalar(i) ? i.value : i) !== name);
    changed = kept.length < hidden.items.length;
    hidden.items = kept;
    if (!kept.length) doc.delete('hidden');
  }
  for (const group of isSeq(menu) ? [...menu.items] : []) {
    const items = isMap(group) ? group.get('items', true) : undefined;
    if (!isSeq(items)) continue;
    const kept = items.items.filter((i) => String(isScalar(i) ? i.value : i) !== name);
    if (kept.length === items.items.length) continue;
    changed = true;
    items.items = kept;
    if (kept.length === 0 && isSeq(menu)) menu.items.splice(menu.items.indexOf(group), 1);
  }
  if (!changed) return undefined;
  if (isSeq(menu) && !menu.items.length) doc.delete('menu');
  return isMap(doc.contents) && doc.contents.items.length
    ? keepLines(text, doc.toString({ lineWidth: 0 }))
    : '';
}

/** objects/note.yaml of a new app: every role has full access. */
export function sampleNote(roles: readonly string[]): string {
  const fields: CompactField[] = [
    { name: 'title', type: 'text', required: true },
    { name: 'body', type: 'longtext', required: false },
  ];
  return objectYaml('note', fields, roles);
}

export async function appRoles(dir: string): Promise<string[] | undefined> {
  const file = join(dir, 'app.yaml');
  return existsSync(file) ? rolesIn(await readFile(file, 'utf8')) : undefined;
}

/** The roles an app.yaml text lists. */
export function rolesIn(text: string): string[] | undefined {
  const roles = (parseDocument(text).toJS() as { roles?: unknown } | null)?.roles;
  return Array.isArray(roles) ? roles.map(String) : undefined;
}

async function scaffoldApp(
  dir: string,
  roles: string[],
  from: readonly string[] = [],
  fromDb?: FromDb,
): Promise<CliResult> {
  if (existsSync(dir) && readdirSync(dir).length) return usage(`'${dir}' is not empty`);
  if (from.length) {
    // A wrong file leaves no half an app.
    const read = readSheets(from);
    if (typeof read === 'string') return { code: 1, stdout: '', stderr: read };
  }
  const tables = fromDb && (await sourceTables(fromDb));
  if (tables && 'code' in tables) return tables;
  const name =
    basename(resolve(dir))
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .replace(/^[^a-z]+/, '') || 'app';
  await mkdir(join(dir, 'objects'), { recursive: true });
  await mkdir(join(dir, 'views'), { recursive: true });
  await mkdir(join(dir, 'hooks'), { recursive: true });
  await writeFile(
    join(dir, 'app.yaml'),
    `app: ${name}\nroles: [${roles.join(', ')}]\ncurrency: EUR\n`,
  );
  await writeFile(
    join(dir, 'package.json'),
    `${JSON.stringify({ name, private: true, type: 'module' }, null, 2)}\n`,
  );
  if (from.length) {
    await writeFile(join(dir, 'views', '_app.yaml'), 'menu:\n  - items: []\n');
    const r = await scaffoldSheets(dir, from, {});
    return { ...r, stdout: `created ${dir}\n${r.stdout}` };
  }
  if (tables) {
    await writeFile(join(dir, 'views', '_app.yaml'), 'menu:\n  - items: []\n');
    const r = await scaffoldTables(dir, tables, { fresh: true });
    return { ...r, stdout: `created ${dir}\n${r.stdout}` };
  }
  await writeFile(join(dir, 'views', '_app.yaml'), 'menu:\n  - items: [note]\n');
  await writeFile(join(dir, 'objects', 'note.yaml'), sampleNote(roles));
  const r = await checkWritten(dir);
  return {
    ...r,
    stdout: `created ${dir}: app.yaml, views/_app.yaml, objects/note.yaml, package.json\n${r.stdout}`,
  };
}

export async function scaffoldObject(
  dir: string,
  name: string,
  fieldSpec: string,
  /** The studio leaves the views file out: a list of the first columns breaks as fields change. */
  opts: { views: boolean; access?: ObjectAccess } = { views: true },
): Promise<CliResult> {
  if (!NAME.test(name)) return usage(`bad object name '${name}' (lower_snake_case)`);
  const roles = await appRoles(dir);
  if (!roles) return usage(`no app.yaml with roles in '${dir}'`);
  const fields = parseFields(fieldSpec);
  if (typeof fields[0] === 'string')
    return { code: 1, stdout: (fields as string[]).join('\n'), stderr: '' };
  const objFile = join(dir, 'objects', `${name}.yaml`);
  const viewFile = join(dir, 'views', `${name}.yaml`);
  if (existsSync(objFile) || existsSync(viewFile))
    return usage(`object '${name}' already exists; edit objects/${name}.yaml`);
  const { access } = opts;
  if (access) {
    const wrong = accessProblem(roles, access);
    if (wrong) return usage(wrong);
  }
  await mkdir(join(dir, 'objects'), { recursive: true });
  await writeFile(objFile, objectYaml(name, fields as CompactField[], roles, access));
  const wrote = [`objects/${name}.yaml`];
  if (opts.views) {
    await mkdir(join(dir, 'views'), { recursive: true });
    await writeFile(viewFile, viewsYaml(name, fields as CompactField[]));
    wrote.push(`views/${name}.yaml`);
  }
  const appViews = join(dir, 'views', '_app.yaml');
  if (existsSync(appViews)) {
    const next = addToMenu(await readFile(appViews, 'utf8'), name);
    if (next !== undefined) {
      await writeFile(appViews, next);
      wrote.push(`views/_app.yaml (menu: + ${name})`);
    }
  }
  const r = await checkWritten(dir);
  return { ...r, stdout: `wrote ${wrote.join(', ')}\n${r.stdout}` };
}

/** The object spec file and its parsed document, or a usage error. */
async function objectDoc(dir: string, object: string) {
  const file = join(dir, 'objects', `${object}.yaml`);
  if (!NAME.test(object) || !existsSync(file))
    return usage(`no object '${object}' (objects/${object}.yaml)`);
  return { file, doc: parseDocument(await readFile(file, 'utf8')) };
}

const HOOK_HEADER = "import type { HookContext, HookDoc } from '@specdesk/core';\n";
const TYPED = "import type { Objects } from './_types.d.ts';\n";

/** A stub for one hook event (D-086); with the fields of `object` in a file that has the types. */
export function hookStub(event: string, name: string, object?: string): string {
  const body = event.startsWith('before')
    ? "  // ctx.fail('field', 'XX001', 'message') stops the write with a field error\n"
    : '  // ctx.records reads and writes other records in the same transaction\n';
  const sync = event.startsWith('before') ? 'void' : 'Promise<void>';
  const of = object === undefined ? '' : `<Objects, '${object}'>`;
  const doc = of && event !== 'before_save' ? `Objects['${object}']` : `HookDoc${of}`;
  const kw = event.startsWith('before') ? 'function' : 'async function';
  return `\n/** ${event}: describe what it does. */\nexport ${kw} ${name}(ctx: HookContext${of}, doc: ${doc}): ${sync} {\n${body}}\n`;
}

/** Whether a hook file imports what a typed stub names. */
const needs = (text: string, event: string) =>
  /\{[^}]*\bObjects\b[^}]*\} from '\.\/_types/.test(text) &&
  (event !== 'before_save' || /\bHookDoc\b/.test(text));

async function scaffoldHook(dir: string, object: string, event: string, name: string) {
  if (!(HOOK_EVENTS as readonly string[]).includes(event))
    return usage(`unknown event '${event}'; events: ${HOOK_EVENTS.join(', ')}`);
  if (!/^[a-z_][a-z0-9_]*$/i.test(name)) return usage(`bad hook name '${name}'`);
  const o = await objectDoc(dir, object);
  if ('code' in o) return o;
  const hookFile = join(dir, 'hooks', `${object}.ts`);
  // The first hook of an app brings the types; one that has hooks without them stays as it is.
  const { model } = existsSync(join(dir, 'hooks')) ? {} : await loadSpecDir(dir);
  if (model) await writeTypes(dir, model);
  const types = existsSync(join(dir, HOOK_TYPES));
  // A hook that starts a file for another event than before_save has no use for HookDoc.
  const header = !types
    ? HOOK_HEADER
    : (event === 'before_save' ? HOOK_HEADER : HOOK_HEADER.replace(', HookDoc', '')) + TYPED;
  const old = existsSync(hookFile) ? await readFile(hookFile, 'utf8') : header;
  const exported = new RegExp(`^export\\s+(async\\s+)?function\\s+${name}\\b`, 'm').test(old);
  const cur: unknown = o.doc.getIn(['hooks', event]);
  const names =
    cur === undefined
      ? []
      : Array.isArray(cur)
        ? cur
        : isSeq(cur)
          ? (cur.toJSON() as unknown[])
          : [cur];
  // Only what is missing: a hook named first and scaffolded later ran twice (faz-17/04c1).
  const named = names.map(String).includes(name);
  if (named && exported) return usage(`${object} already has the ${event} hook '${name}'`);
  if (!o.doc.has('hooks')) o.doc.set('hooks', o.doc.createNode({}));
  const value = names.length ? o.doc.createNode([...names.map(String), name]) : name;
  if (typeof value !== 'string') value.flow = true;
  const wrote: string[] = [];
  if (!named) {
    o.doc.setIn(['hooks', event], value);
    await writeFile(o.file, o.doc.toString({ lineWidth: 120 }));
    wrote.push(`objects/${object}.yaml (hooks.${event})`);
  }
  if (!exported) {
    await mkdir(join(dir, 'hooks'), { recursive: true });
    await writeFile(hookFile, old + hookStub(event, name, needs(old, event) ? object : undefined));
    wrote.push(`hooks/${object}.ts`, ...(model ? [HOOK_TYPES] : []));
  }
  const r = await checkWritten(dir);
  return {
    ...r,
    stdout: `wrote ${wrote.join(', ')}\n${r.stdout}`,
  };
}

/** The workflow that is there drawn again (faz-37/05): what stays keeps its roles and the rest. */
async function redraw(
  o: { file: string; doc: Document },
  dir: string,
  object: string,
  line: string | undefined,
  field: string | undefined,
): Promise<CliResult> {
  const spec: unknown = o.doc.toJS();
  const there = o.doc.getIn(['workflow', 'field']);
  if (field !== undefined && field !== there)
    return usage(`the workflow of ${object} is on '${String(there)}', not '${field}'`);
  if (!line) {
    const now = workflowLine(spec);
    return now === undefined
      ? usage(`no line draws the workflow of ${object}; edit objects/${object}.yaml`)
      : { code: 0, stdout: `${object}: ${now}`, stderr: '' };
  }
  const r = redrawWorkflow(spec, line);
  if (r === undefined) return usage(`${object} has no whole workflow; edit objects/${object}.yaml`);
  if (typeof r === 'string') return usage(`--states: ${r}`);
  if (r.ops.length) {
    const next = patchYaml(await readFile(o.file, 'utf8'), r.ops);
    if (typeof next !== 'string') return next;
    await writeFile(o.file, next);
  }
  const said = (word: string, list: string[]) =>
    list.length ? [`${word}: ${list.join('; ')}`] : [];
  const checked = await checkWritten(dir);
  return {
    ...checked,
    stdout: [
      r.ops.length
        ? `wrote objects/${object}.yaml (workflow on ${String(there)})`
        : `objects/${object}.yaml has this workflow already`,
      ...said('added', r.added),
      ...said('changed', r.changed),
      ...said('gone', r.gone),
      ...(r.goneStates.length ? ['db plan refuses while records are in a state that goes'] : []),
      checked.stdout,
    ].join('\n'),
  };
}

async function scaffoldWorkflow(
  dir: string,
  object: string,
  line: string | undefined,
  given: string | undefined,
) {
  const o = await objectDoc(dir, object);
  if ('code' in o) return o;
  if (o.doc.has('workflow')) return redraw(o, dir, object, line, given);
  if (!line) return usage('workflow needs --states a,b,c');
  const field = given ?? 'status';
  const flow = parseFlow(line);
  if (typeof flow === 'string') return usage(`--states: ${flow}`);
  const { states } = flow;
  // A state without a name for its step gives its own.
  const steps = flow.steps.map((x) => ({ ...x, name: x.name ?? x.to }));
  const wrong = steps.find((x) => !NAME.test(x.name))?.name;
  const twice = steps.find((x, i) => steps.findIndex((y) => y.name === x.name) < i)?.name;
  if (
    states.length < 2 ||
    !states.every((x) => NAME.test(x)) ||
    new Set(states).size < states.length
  )
    return usage('--states needs two or more different lower_snake_case states');
  if (wrong) return usage(`--states: '${wrong}' is not a lower_snake_case name`);
  if (twice) return usage(`--states: two transitions are called '${twice}'; name them: name:state`);
  if (!NAME.test(field)) return usage(`bad field name '${field}'`);
  const f: unknown = o.doc.getIn(['fields', field]);
  if (f === undefined) {
    const node = o.doc.createNode({
      type: 'select',
      options: states,
      default: states[0],
      readonly: true,
    });
    node.flow = true;
    o.doc.setIn(['fields', field], node);
  } else {
    const def = (isMap(f) ? f.toJSON() : f) as Record<string, unknown>;
    const opts = Array.isArray(def['options'])
      ? def['options'].map((x) =>
          typeof x === 'object' && x ? String((x as { value: unknown }).value) : String(x),
        )
      : [];
    if (def['type'] !== 'select' || states.some((x) => !opts.includes(x)))
      return usage(`'${field}' must be a select with options ${states.join(', ')}`);
    o.doc.setIn(['fields', field, 'readonly'], true);
  }
  const transitions = Object.fromEntries(
    steps.map((x) => [x.name, { from: x.from.length > 1 ? x.from : x.from[0]!, to: x.to }]),
  );
  const { final } = flow;
  const wf = o.doc.createNode({ field, ...(final.length ? { final } : {}), transitions });
  for (const t of Object.keys(transitions)) {
    const n = wf.getIn(['transitions', t], true) as { flow?: boolean };
    n.flow = true;
  }
  if (final.length) (wf.get('final', true) as { flow?: boolean }).flow = true;
  o.doc.set('workflow', wf);
  await writeFile(o.file, o.doc.toString({ lineWidth: 120 }));
  const r = await checkWritten(dir);
  const unnamed = flow.steps.filter((x) => x.name === undefined).map((x) => x.to);
  const notes = [
    ...(flow.chain && states.length > 2
      ? [`a chain: ${states.join(' > ')}; branches: --states "a > b | c, b > d"`]
      : []),
    ...(unnamed.length
      ? [`named after their state: ${unnamed.join(', ')}; better what one does: send:sent`]
      : []),
  ];
  return {
    ...r,
    stdout: [`wrote objects/${object}.yaml (workflow on ${field})`, ...notes, r.stdout].join('\n'),
  };
}

/** components/<name>.ts: props and the text form (faz-12/04c). */
export function componentModuleStub(name: string, widget: boolean, edits = false): string {
  const [props, iface, body] = widget
    ? [
        "{ value: 'string?' }",
        edits ? '' : '  value?: string;\n  field: string;\n  record: Record<string, unknown>;',
        "  return p.value ?? '';",
      ]
    : ["{ title: 'string' }", '  title: string;', '  return p.title;'];
  return [
    `import type { ComponentContext${edits ? ', WidgetProps' : ''} } from '@specdesk/ui';`,
    '',
    widget
      ? `/** Field widget ${name}: ${edits ? 'shows and edits' : 'shows'} one value (use it with widget: ${name} on a field). */`
      : `/** Page block ${name}: props come from the block, optional data() reads records. */`,
    `export const props = ${props} as const;`,
    '',
    ...(edits
      ? [
          '/** The field types it edits on forms; elsewhere it shows the value. */',
          "export const edits = ['text'] as const;",
          '',
          'export type Props = WidgetProps & { value: string | null };',
        ]
      : [`export interface Props {\n${iface}\n}`]),
    '',
    '/** The text form: what render --text, tests and agents read. */',
    'export function text(p: Props, _data: unknown, _ctx: ComponentContext): string {',
    body,
    '}',
    '',
  ].join('\n');
}

const viewName = (name: string) =>
  name.replace(/(^|_)([a-z0-9])/g, (_m, _s: string, c: string) => c.toUpperCase());

/** components/<name>.tsx: the React view; it reuses the module's logic. */
export function componentViewStub(name: string, widget: boolean, edits = false): string {
  const tag = widget ? 'span' : 'p';
  const cls = widget ? 'font-medium' : 'text-lg font-semibold';
  return [
    "import type { ComponentViewProps } from '@specdesk/ui';",
    `import { text, type Props } from './${name}.js';`,
    '',
    `export default function ${viewName(name)}({ props, data, ctx }: ComponentViewProps<Props>) {`,
    ...(edits
      ? [
          '  // Lists, and people who may not change the field.',
          '  if (props.readonly) return <span>{text(props, data, ctx)}</span>;',
          '  return (',
          '    <input',
          '      id={props.id}',
          '      aria-required={props.required}',
          '      aria-invalid={props.error ? true : undefined}',
          '      aria-describedby={props.describedBy}',
          '      className="h-9 w-full rounded-sd-sm border border-border bg-surface px-2 touch:min-h-11"',
          "      value={props.value ?? ''}",
          '      onChange={(e) => props.onChange?.(e.target.value)}',
          '    />',
          '  );',
          '}',
          '',
        ]
      : [`  return <${tag} className="${cls}">{text(props, data, ctx)}</${tag}>;`, '}', '']),
  ].join('\n');
}

/** components/<name>.ts of a block that shows a signal, with the names of its records (D-332). */
function signalModuleStub(name: string, signal: SignalDef, of: ObjectDef | undefined): string {
  return [
    "import type { ComponentContext, ComponentData, SignalNow } from '@specdesk/ui';",
    '',
    `/** Page block ${name}: what ${signal.name} says now${of ? ` of each ${of.name}` : ''}. */`,
    "export const props = { limit: 'number?' } as const;",
    '',
    'export interface Props {',
    '  limit?: number;',
    '}',
    '',
    ...(of
      ? [
          '/** The records it names; the user must be allowed to read them. */',
          'export function data(p: Props) {',
          `  return { object: '${of.name}', query: \`sort=${of.title_field ?? 'record_name'}&limit=\${p.limit ?? 50}\` };`,
          '}',
          '',
        ]
      : []),
    '/** The values that text() gets, and the view until newer ones come. */',
    'export function signals() {',
    `  return [{ signal: '${signal.name}' }];`,
    '}',
    '',
    '/** What it says of `now`: the view and the text form both show this. */',
    `export function lines(${of ? 'd: ComponentData' : 'p: Props'}, now: readonly SignalNow[]${of ? ', ctx: ComponentContext' : ''}) {`,
    ...(of
      ? [
          '  return d.rows.map((r) => {',
          '    const v = now.find((x) => x.key === r.id);',
          `    const name = String(r['${of.title_field ?? 'record_name'}'] ?? r.record_name);`,
          `    const href = ctx.href('${of.name}', r.id);`,
          "    return { key: r.id, name, href, value: v?.text ?? '—', old: v?.stale ?? true };",
          '  });',
        ]
      : [
          '  return now',
          '    .slice(0, p.limit ?? 50)',
          '    .map((v) => ({ key: v.key, name: v.key, value: v.text, old: v.stale }));',
        ]),
    '}',
    '',
    '/** The text form: what render --text, tests and agents read. */',
    `export function text(${of ? '_p' : 'p'}: Props, d: ComponentData, ${of ? 'ctx' : '_ctx'}: ComponentContext): string {`,
    `  return lines(${of ? 'd, d.signals, ctx' : 'p, d.signals'})`,
    "    .map((l) => `${l.name}: ${l.value}${l.old ? ' (old)' : ''}`)",
    "    .join('\\n');",
    '}',
    '',
  ].join('\n');
}

/** components/<name>.tsx beside it: `useSignal` gives the values as they change. */
function signalViewStub(name: string, signal: SignalDef, of: ObjectDef | undefined): string {
  return [
    `import { ${of ? 'Link, ' : ''}useSignal, type ComponentViewProps } from '@specdesk/ui';`,
    `import { lines, type Props } from './${name}.js';`,
    '',
    `export default function ${viewName(name)}({ ${of ? 'data, ctx' : 'props'} }: ComponentViewProps<Props>) {`,
    `  const now = useSignal('${signal.name}');`,
    '  return (',
    '    <ul className="flex flex-col gap-1">',
    `      {lines(${of ? 'data, now, ctx' : 'props, now'}).map((l) => (`,
    '        <li key={l.key} className="flex justify-between gap-3">',
    of
      ? '          <Link to={l.href} className="hover:underline">{l.name}</Link>'
      : '          <span>{l.name}</span>',
    "          <span className={`tabular-nums ${l.old ? 'text-muted' : 'font-semibold'}`}>",
    '            {l.value}',
    "            {l.old ? ' (old)' : null}",
    '          </span>',
    '        </li>',
    '      ))}',
    '    </ul>',
    '  );',
    '}',
    '',
  ].join('\n');
}

/** components/<name>.ts of a component that is a page (D-418). */
export function pageModuleStub(name: string): string {
  return [
    "import type { ComponentContext, ComponentData } from '@specdesk/ui';",
    '',
    `/** Page ${name}: one component over the whole page; \`window: true\` on the page gives it the whole window. */`,
    "export const props = { object: 'object' } as const;",
    '',
    'export interface Props {',
    '  object: string;',
    '}',
    '',
    '/** What the page reads; its people must be allowed to. */',
    'export function data(p: Props) {',
    "  return { object: p.object, query: 'limit=100' };",
    '}',
    '',
    '/** What it says of them: the view and the text form both show this. */',
    'export function items(p: Props, d: ComponentData, ctx: ComponentContext) {',
    "  const title = ctx.object?.title_field ?? 'record_name';",
    '  return d.rows.map((r) => ({',
    '    id: r.id,',
    '    name: String(r[title] ?? r.record_name),',
    '    href: ctx.href(p.object, r.id),',
    '  }));',
    '}',
    '',
    '/** The text form: what render --text, tests and agents read, and people when the view breaks. */',
    'export function text(p: Props, d: ComponentData, ctx: ComponentContext): string {',
    '  return items(p, d, ctx)',
    '    .map((i) => i.name)',
    "    .join('\\n');",
    '}',
    '',
  ].join('\n');
}

/** components/<name>.tsx beside it: it fills the page and follows the look of the app. */
export function pageViewStub(name: string): string {
  return [
    "import { Link, useLook, type ComponentViewProps } from '@specdesk/ui';",
    `import { items, type Props } from './${name}.js';`,
    '',
    `export default function ${viewName(name)}({ props, data, ctx }: ComponentViewProps<Props>) {`,
    '  // Colors for what draws by itself: a canvas, a map, 3D. Classes follow the look anyway.',
    '  const look = useLook();',
    '  return (',
    '    <div className="h-full overflow-auto p-4 md:p-6">',
    '      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">',
    '        {items(props, data, ctx).map((i, n) => (',
    '          <li key={i.id} className="flex items-center gap-3 rounded-sd border border-border bg-surface p-4">',
    '            <svg viewBox="0 0 10 10" className="size-3" aria-hidden>',
    '              <circle cx="5" cy="5" r="5" fill={look.series[n % look.series.length]} />',
    '            </svg>',
    '            <Link to={i.href} className="font-medium hover:underline">',
    '              {i.name}',
    '            </Link>',
    '          </li>',
    '        ))}',
    '      </ul>',
    '    </div>',
    '  );',
    '}',
    '',
  ].join('\n');
}

async function scaffoldComponent(
  dir: string,
  name: string,
  widget: boolean,
  edits: boolean,
  signalName?: string,
  page = false,
) {
  if (!NAME.test(name)) return usage(`bad component name '${name}' (lower_snake_case)`);
  if (!existsSync(join(dir, 'app.yaml'))) return usage(`no app.yaml in '${dir}'`);
  const base = join(dir, 'components', name);
  if (existsSync(`${base}.ts`) || existsSync(`${base}.tsx`))
    return usage(`component '${name}' already exists; edit components/${name}.ts`);
  if (page && (widget || signalName !== undefined))
    return usage('--page goes alone: a page is no widget, and reads signals with useSignal');
  let signal: SignalDef | undefined;
  let of: ObjectDef | undefined;
  if (signalName !== undefined) {
    if (widget) return usage('--signal goes with a page block, not with --widget or --edits');
    let { model, diagnostics } = await loadSpecDir(dir);
    // A page may name the component already: it stands in for itself while the app is read.
    if (!model && diagnostics.every((d) => d.message === `unknown component '${name}'`)) {
      await mkdir(join(dir, 'components'), { recursive: true });
      const stub = componentModuleStub(name, false).replace(
        /props = .*/,
        "props = { limit: 'number?' } as const;",
      );
      await writeFile(`${base}.ts`, stub);
      await writeFile(`${base}.tsx`, componentViewStub(name, false, false));
      ({ model, diagnostics } = await loadSpecDir(dir));
      await Promise.all([rm(`${base}.ts`), rm(`${base}.tsx`)]);
    }
    // What is wrong with the app is said in full.
    if (!model) return checkWritten(dir);
    const all = model.app.signals ?? [];
    signal = all.find((s) => s.name === signalName);
    if (!signal)
      return usage(
        `unknown signal '${signalName}'; ${all.length ? `signals: ${all.map((s) => s.name).join(', ')}` : 'app.yaml has none'}`,
      );
    of = model.objects.find((o) => o.name === signal!.of);
  }
  await mkdir(join(dir, 'components'), { recursive: true });
  await writeFile(
    `${base}.ts`,
    signal
      ? signalModuleStub(name, signal, of)
      : page
        ? pageModuleStub(name)
        : componentModuleStub(name, widget, edits),
  );
  await writeFile(
    `${base}.tsx`,
    signal
      ? signalViewStub(name, signal, of)
      : page
        ? pageViewStub(name)
        : componentViewStub(name, widget, edits),
  );
  const r = await checkWritten(dir);
  const use = widget
    ? `use it: widget: ${name} on a ${edits ? 'text ' : ''}field`
    : page
      ? `use it in views/_app.yaml: pages: { ${name}: { type: component, component: { name: ${name}, props: { object: <object> } } } }`
      : `use it: - component: { name: ${name}${signal ? '' : ', props: { title: Hello }'} } in a page`;
  return {
    ...r,
    stdout: `wrote components/${name}.ts, components/${name}.tsx; ${use}\n${r.stdout}`,
  };
}

export async function scaffoldCommand(args: readonly string[]): Promise<CliResult> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        roles: { type: 'string' },
        fields: { type: 'string' },
        states: { type: 'string' },
        field: { type: 'string' },
        page: { type: 'boolean' },
        widget: { type: 'boolean' },
        edits: { type: 'boolean' },
        signal: { type: 'string' },
        from: { type: 'string', multiple: true },
        'from-db': { type: 'string' },
        schema: { type: 'string' },
        tables: { type: 'string' },
        'dry-run': { type: 'boolean' },
      },
    });
  } catch (e) {
    return usage((e as Error).message.split('\n')[0]!);
  }
  const { positionals: p, values: v } = parsed;
  const source = v['from-db'];
  if (source === undefined && (v.schema ?? v.tables) !== undefined)
    return usage('--schema and --tables go with --from-db');
  if (source !== undefined && v.from) return usage('--from or --from-db, not both');
  const fromDb: FromDb | undefined =
    source === undefined
      ? undefined
      : {
          source,
          ...(v.schema === undefined ? {} : { schema: v.schema }),
          ...(v.tables === undefined
            ? {}
            : {
                tables: v.tables
                  .split(',')
                  .map((t) => t.trim())
                  .filter(Boolean),
              }),
        };
  if (p[0] === 'app' && p.length === 2) {
    const roles = (v.roles ?? 'admin,user').split(',').map((r) => r.trim());
    if (!roles.every((r) => NAME.test(r))) return usage('roles are lower_snake_case names');
    if (fromDb && v['dry-run'])
      return usage('--dry-run goes with scaffold object; an app is written to a new folder');
    return scaffoldApp(p[1]!, roles, v.from, fromDb);
  }
  if (p[0] === 'object' && fromDb && p.length === 2) {
    if (!(await appRoles(p[1]!))) return usage(`no app.yaml with roles in '${p[1]!}'`);
    const tables = await sourceTables(fromDb);
    if ('code' in tables) return tables;
    return scaffoldTables(p[1]!, tables, { dryRun: v['dry-run'] ?? false });
  }
  if (p[0] === 'object' && v.from && (p.length === 2 || p.length === 3)) {
    if (!(await appRoles(p[1]!))) return usage(`no app.yaml with roles in '${p[1]!}'`);
    if (p[2] !== undefined && !NAME.test(p[2]))
      return usage(`bad object name '${p[2]}' (lower_snake_case)`);
    return scaffoldSheets(p[1]!, v.from, {
      dryRun: v['dry-run'] ?? false,
      ...(p[2] === undefined ? {} : { name: p[2] }),
    });
  }
  if (p[0] === 'object' && p.length === 3) {
    if (!v.fields) return usage('object needs --fields');
    return scaffoldObject(p[1]!, p[2]!, v.fields);
  }
  if (p[0] === 'hook' && p.length === 5) return scaffoldHook(p[1]!, p[2]!, p[3]!, p[4]!);
  if (p[0] === 'workflow' && p.length === 3)
    return scaffoldWorkflow(p[1]!, p[2]!, v.states, v.field);
  if (p[0] === 'component' && p.length === 3)
    return scaffoldComponent(
      p[1]!,
      p[2]!,
      v.widget === true || v.edits === true,
      v.edits ?? false,
      v.signal,
      v.page,
    );
  return usage(
    p[0]
      ? `bad scaffold command '${p.join(' ')}'`
      : 'scaffold needs app, object, hook, workflow or component',
  );
}
