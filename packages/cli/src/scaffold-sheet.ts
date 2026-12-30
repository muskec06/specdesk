// SPDX-License-Identifier: AGPL-3.0-or-later
/** `specdesk scaffold app|object --from <file>` (faz-25/03a): spec files proposed from sheets. */
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve, sep } from 'node:path';
import {
  DataError,
  parseCsv,
  proposeObjects,
  readXlsx,
  type KnownObject,
  type ProposedField,
  type ProposedObject,
  type SheetTable,
} from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import { Document, Scalar, visit } from 'yaml';
import type { CliResult } from './index.js';
import { checkWritten } from './types.js';
import { addToMenu, appRoles, permissionLines, type ObjectAccess } from './scaffold.js';

/** Where the rows of a table are, for the commands that import them. */
interface Source {
  /** Position in the files. */
  file: number;
  sheet?: string;
}

/** On one line, whatever it holds: a comment of an old database may have several. */
export const flow = (v: unknown): string => {
  const doc = new Document(v);
  visit(doc, {
    Scalar(_, node) {
      if (typeof node.value === 'string' && /[\n\r\u0085\u2028\u2029]/.test(node.value))
        node.type = Scalar.QUOTE_DOUBLE;
    },
  });
  return doc
    .toString({
      collectionStyle: 'flow',
      lineWidth: 0,
      flowCollectionPadding: true,
      doubleQuotedMinMultiLineLength: 1e9,
    })
    .trim();
};

/** The label a name has without one: `vergi_no` → `Vergi No`. */
const titled = (name: string) =>
  name
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

function fieldLine(f: ProposedField): string {
  const { name, label, options, ...rest } = f;
  // A label the name already says stays out of the file.
  const said = titled(name) === label;
  return `  ${name}: ${flow({
    type: rest.type,
    ...(said ? {} : { label }),
    ...(options
      ? {
          options: options.map((o) =>
            o.value === o.label ? o.value : { value: o.value, label: o.label },
          ),
        }
      : {}),
    ...(rest.to ? { to: rest.to } : {}),
    ...(rest.format ? { format: rest.format } : {}),
    ...(rest.scale === undefined ? {} : { scale: rest.scale }),
    ...(rest.required ? { required: true } : {}),
    ...(rest.unique ? { unique: true } : {}),
  })}`;
}

/** What of a proposal goes into the file. */
export type SheetSpec = Pick<ProposedObject, 'name' | 'label' | 'fields'> & {
  title_field?: string | undefined;
};

/** objects/<name>.yaml of a proposal. */
export function proposedYaml(
  o: SheetSpec,
  roles: readonly string[],
  /** Without it every role gets every right. */
  access?: ObjectAccess,
): string {
  const said = titled(o.name) === o.label;
  return `${[
    `object: ${o.name}`,
    ...(said ? [] : [`label: ${flow(o.label)}`]),
    ...(o.title_field ? [`title_field: ${o.title_field}`] : []),
    'fields:',
    ...o.fields.map(fieldLine),
    'permissions:',
    ...permissionLines(roles, access),
  ].join('\n')}\n`;
}

const viewYaml = (o: SheetSpec) =>
  `object: ${o.name}\nviews:\n  list:\n    type: list\n    columns: [${o.fields
    .filter((f) => f.type !== 'longtext')
    .slice(0, 6)
    .map((f) => f.name)
    .join(', ')}]\n`;

/** The tables of the files: each CSV one, each sheet of an Excel file one. */
export function readTables(
  files: readonly { name: string; data: string | Buffer }[],
): { tables: SheetTable[]; from: Source[] } | string {
  const tables: SheetTable[] = [];
  const from: Source[] = [];
  for (const [file, { name, data }] of files.entries()) {
    const own = basename(name, extname(name));
    if (typeof data === 'string' || data.subarray(0, 2).toString('latin1') !== 'PK') {
      const rows = parseCsv(data.toString('utf8'));
      if (rows instanceof DataError) return `${basename(name)}:${rows.format()}`;
      tables.push({ name: own, rows });
      from.push({ file });
      continue;
    }
    const { sheets, problems } = readXlsx(data);
    for (const sheet of sheets.length ? sheets : [undefined]) {
      const r = sheet === undefined ? { rows: [], problems } : readXlsx(data, { sheet });
      const p = r.problems[0];
      if (p) return `${basename(name)}:${p.line} ${p.at} IM008 ${p.message}`;
      if (!r.rows.length) continue;
      // "Sheet1" says less than the name of its file.
      const plain = sheets.length === 1 || /^(sheet|sayfa)\s*\d+$/i.test(sheet ?? '');
      tables.push({ name: plain ? own : sheet!, rows: r.rows });
      from.push(sheets.length > 1 ? { file, sheet: sheet! } : { file });
    }
  }
  return tables.length ? { tables, from } : 'the files have no rows';
}

/** The same for files on disk. */
export function readSheets(paths: readonly string[]): ReturnType<typeof readTables> {
  const files: { name: string; data: Buffer }[] = [];
  for (const path of paths)
    try {
      files.push({ name: path, data: readFileSync(path) });
    } catch {
      return `${path} IM006 cannot read the file`;
    }
  return readTables(files);
}

/** The proposal for tables, with the objects the app has already. */
export async function propose(
  dir: string,
  { tables, from }: { tables: SheetTable[]; from: Source[] },
): Promise<{ object: ProposedObject; source: Source }[]> {
  const { model } = await loadSpecDir(dir);
  const known: KnownObject[] = (model?.objects ?? []).map((x) => ({
    name: x.name,
    labels: Object.values(x.label),
  }));
  return proposeObjects(tables, known).map((object) => ({
    object,
    source: from[tables.indexOf(object.table)]!,
  }));
}

/** Writes the spec files of objects; returns the paths and what puts everything back. */
export async function writeObjects(
  dir: string,
  objects: readonly SheetSpec[],
  roles: readonly string[],
  opts: { views: boolean; access?: ObjectAccess },
): Promise<{ wrote: string[]; undo: () => Promise<void> }> {
  const before = new Map<string, string | undefined>();
  const wrote: string[] = [];
  const write = async (path: string, text: string) => {
    const file = join(dir, path);
    if (!before.has(path))
      before.set(path, existsSync(file) ? await readFile(file, 'utf8') : undefined);
    await writeFile(file, text);
    if (!wrote.includes(path)) wrote.push(path);
  };
  await mkdir(join(dir, 'objects'), { recursive: true });
  await mkdir(join(dir, 'views'), { recursive: true });
  const menu = 'views/_app.yaml';
  for (const x of objects) {
    await write(`objects/${x.name}.yaml`, proposedYaml(x, roles, opts.access));
    if (opts.views && !existsSync(join(dir, 'views', `${x.name}.yaml`)))
      await write(`views/${x.name}.yaml`, viewYaml(x));
    const text = existsSync(join(dir, menu)) ? await readFile(join(dir, menu), 'utf8') : undefined;
    const next = text === undefined ? undefined : addToMenu(text, x.name);
    if (next !== undefined) await write(menu, next);
  }
  return {
    wrote,
    undo: async () => {
      for (const [path, text] of before)
        await (text === undefined
          ? rm(join(dir, path), { force: true })
          : writeFile(join(dir, path), text));
    },
  };
}

const about = (o: ProposedObject): string[] => [
  `${o.name}: ${o.fields
    .map(
      (f) =>
        `${f.name}:${f.type}${f.to ? `>${f.to}` : ''}${f.options ? `=${f.options.map((x) => x.value).join('|')}` : ''}${f.required ? '!' : ''}${f.unique ? ' unique' : ''}`,
    )
    .join(', ')} (${o.rows} rows)`,
  ...o.left.map((l) => `  left out: '${l.header}', ${l.why}`),
];

/** A sheet an agent names: only one that lies in the app's folder is read. */
export function sheetIn(dir: string, file: string): string | CliResult {
  const root = resolve(dir);
  const at = resolve(root, file);
  // A link in the folder may lead out of it.
  const real = existsSync(at) ? realpathSync(at) : at;
  const inside = (p: string, base: string) => p.startsWith(base + sep);
  if (
    inside(at, root) &&
    inside(real, existsSync(root) ? realpathSync(root) : root) &&
    /\.(csv|xlsx)$/i.test(at)
  )
    return at;
  return {
    code: 1,
    stdout: '',
    stderr: `mcp '${file}' is not a .csv or .xlsx file in the app's folder\n  hint: put it there first`,
  };
}

/** Writes the objects proposed from the files into an app that is there; `name` for one table. */
export async function scaffoldSheets(
  dir: string,
  files: readonly string[],
  o: { name?: string; dryRun?: boolean },
): Promise<CliResult> {
  const fail = (line: string): CliResult => ({ code: 1, stdout: '', stderr: line });
  const read = readSheets(files);
  if (typeof read === 'string') return fail(read);
  const { tables } = read;
  if (o.name !== undefined) {
    if (tables.length > 1) return fail(`cli one name for ${tables.length} sheets; leave it out`);
    tables[0]!.name = o.name;
  }
  const roles = (await appRoles(dir)) ?? [];
  const found = await propose(dir, read);
  const objects = found.map((x) => x.object);
  const empty = objects.find((x) => !x.fields.length);
  if (empty) return fail(`${empty.name} IM006 the sheet has no header row`);
  const lines = objects.flatMap(about);
  if (o.dryRun) return { code: 0, stdout: [...lines, 'nothing written'].join('\n'), stderr: '' };

  const { wrote } = await writeObjects(dir, objects, roles, { views: true });
  const r = await checkWritten(dir);
  const arg = (s: string) => (/^[\w./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);
  return {
    ...r,
    stdout: [
      ...lines,
      `wrote ${wrote.join(', ')}`,
      r.stdout,
      'rows, after db apply (each with --pglite <path> or DATABASE_URL):',
      ...found.map(({ object, source: { file, sheet } }) => {
        const more = sheet === undefined ? '' : ` --sheet ${arg(sheet)}`;
        return `  specdesk data import ${arg(dir)} ${object.name} ${arg(files[file]!)}${more} --user <email>`;
      }),
    ].join('\n'),
  };
}
