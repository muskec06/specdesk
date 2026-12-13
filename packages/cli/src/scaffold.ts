// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `specdesk scaffold app|object` (faz-6/03a, D-085): minimal, valid starting files. Labels are
 * left out (they default from names) so generated files stay short for agents.
 */
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { FIELD_TYPES, RESERVED_FIELD_NAMES } from '@specdesk/spec';
import { isMap, isSeq, parseDocument, YAMLSeq } from 'yaml';
import { checkDir, type CliResult } from './index.js';

export const SCAFFOLD_USAGE = [
  'usage: specdesk scaffold app <dir> [--roles a,b]',
  '       specdesk scaffold object <dir> <name> --fields "<f>,<f>,..."',
  '  field: name:type  then  >target (link)  =a|b|c (select)  ! (required)',
  '  e.g. "code:text!,qty:decimal,supplier:link>supplier!,status:select=draft|done"',
].join('\n');

const NAME = /^[a-z][a-z0-9_]{0,62}$/;
const COMPACT_TYPES = FIELD_TYPES.filter((t) => t !== 'table');

const usage = (message: string): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `cli ${message}\n  hint: ${SCAFFOLD_USAGE.split('\n')
    .slice(0, 2)
    .map((l) => l.replace(/^\s*(usage: )?/, ''))
    .join(' | ')}`,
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
      const m = /^([^:]+):([a-z]+)(?:>([^!=]+)|=([^!]+))?(!)?$/.exec(item);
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
      if (type === 'select' && !opts)
        return bad('select needs options', `write ${name}:select=a|b`);
      if (type !== 'select' && opts)
        return bad(`'=' is only for selects`, `write ${name}:select=${opts}`);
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
export function objectYaml(
  name: string,
  fields: readonly CompactField[],
  roles: readonly string[],
) {
  const lines = [`object: ${name}`, 'fields:'];
  for (const f of fields) {
    const keys = [`type: ${f.type}`];
    if (f.to) keys.push(`to: ${f.to}`);
    if (f.options) keys.push(`options: [${f.options.join(', ')}]`);
    if (f.options) keys.push(`default: ${f.options[0]}`);
    if (f.required) keys.push('required: true');
    lines.push(`  ${f.name}: { ${keys.join(', ')} }`);
  }
  lines.push('permissions:', ...roles.map((r) => `  ${r}: all`));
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
  return doc.toString();
}

async function appRoles(dir: string): Promise<string[] | undefined> {
  const file = join(dir, 'app.yaml');
  if (!existsSync(file)) return undefined;
  const roles = parseDocument(await readFile(file, 'utf8')).toJS()?.roles;
  return Array.isArray(roles) ? roles.map(String) : undefined;
}

async function scaffoldApp(dir: string, roles: string[]): Promise<CliResult> {
  if (existsSync(dir) && readdirSync(dir).length) return usage(`'${dir}' is not empty`);
  const name =
    basename(resolve(dir))
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .replace(/^[^a-z]+/, '') || 'app';
  await mkdir(join(dir, 'objects'), { recursive: true });
  await mkdir(join(dir, 'views'), { recursive: true });
  await mkdir(join(dir, 'hooks'), { recursive: true });
  await writeFile(join(dir, 'app.yaml'), `app: ${name}\nroles: [${roles.join(', ')}]\n`);
  await writeFile(join(dir, 'views', '_app.yaml'), 'menu:\n  - items: [note]\n');
  const note: CompactField[] = [
    { name: 'title', type: 'text', required: true },
    { name: 'body', type: 'longtext', required: false },
  ];
  await writeFile(join(dir, 'objects', 'note.yaml'), objectYaml('note', note, roles));
  await writeFile(
    join(dir, 'package.json'),
    `${JSON.stringify({ name, private: true, type: 'module' }, null, 2)}\n`,
  );
  const r = await checkDir(dir);
  return {
    ...r,
    stdout: `created ${dir}: app.yaml, views/_app.yaml, objects/note.yaml, package.json\n${r.stdout}`,
  };
}

async function scaffoldObject(dir: string, name: string, fieldSpec: string): Promise<CliResult> {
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
  await mkdir(join(dir, 'objects'), { recursive: true });
  await mkdir(join(dir, 'views'), { recursive: true });
  await writeFile(objFile, objectYaml(name, fields as CompactField[], roles));
  await writeFile(viewFile, viewsYaml(name, fields as CompactField[]));
  const wrote = [`objects/${name}.yaml`, `views/${name}.yaml`];
  const appViews = join(dir, 'views', '_app.yaml');
  if (existsSync(appViews)) {
    const next = addToMenu(await readFile(appViews, 'utf8'), name);
    if (next !== undefined) {
      await writeFile(appViews, next);
      wrote.push('views/_app.yaml (menu)');
    }
  }
  const r = await checkDir(dir);
  return { ...r, stdout: `wrote ${wrote.join(', ')}\n${r.stdout}` };
}

export async function scaffoldCommand(args: readonly string[]): Promise<CliResult> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { roles: { type: 'string' }, fields: { type: 'string' } },
    });
  } catch (e) {
    return usage((e as Error).message.split('\n')[0]!);
  }
  const { positionals: p, values: v } = parsed;
  if (p[0] === 'app' && p.length === 2) {
    const roles = (v.roles ?? 'admin,user').split(',').map((r) => r.trim());
    if (!roles.every((r) => NAME.test(r))) return usage('roles are lower_snake_case names');
    return scaffoldApp(p[1]!, roles);
  }
  if (p[0] === 'object' && p.length === 3) {
    if (!v.fields) return usage('object needs --fields');
    return scaffoldObject(p[1]!, p[2]!, v.fields);
  }
  return usage(p[0] ? `bad scaffold command '${p.join(' ')}'` : 'scaffold needs app or object');
}
