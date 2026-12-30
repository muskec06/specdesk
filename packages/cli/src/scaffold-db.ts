// SPDX-License-Identifier: AGPL-3.0-or-later
/** `specdesk scaffold app|object --from-db <url>` (faz-31/01): spec files from a database. */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  SourceDbError,
  objectsOf,
  readCatalogue,
  readSource,
  type Db,
  type SourceObject,
  type SourceTable,
} from '@specdesk/core';
import { didYouMean, loadSpecDir } from '@specdesk/spec';
import type { CliResult } from './index.js';
import { checkWritten } from './types.js';
import { flow } from './scaffold-sheet.js';
import { addToMenu, appRoles, permissionLines } from './scaffold.js';

export interface FromDb {
  /** An address, or the name of the environment variable that holds it. */
  source: string;
  schema?: string;
  tables?: string[];
  dryRun?: boolean;
}

const fail = (message: string, hint?: string): CliResult => ({
  code: 1,
  stdout: '',
  stderr: `cli ${message}${hint ? `\n  hint: ${hint}` : ''}`,
});

/** The tables asked for, or what keeps them from being read. */
export const sourceTables = (o: FromDb): Promise<SourceTable[] | CliResult> =>
  withSource(o, (_, tables) => Promise.resolve(tables));

/** Runs `fn` with the tables asked for, while the old database is open for reading. */
export async function withSource<T>(
  o: FromDb,
  fn: (db: Db, tables: SourceTable[]) => Promise<T>,
): Promise<T | CliResult> {
  let url = o.source;
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(url)) {
    const value = process.env[url];
    if (!value) return fail(`the environment has no ${url}`, 'write an address or a variable');
    url = value;
  }
  const schema = o.schema ?? 'public';
  try {
    return await readSource(url, async (db): Promise<T | CliResult> => {
      const all = await readCatalogue(db, schema);
      if (!all.length)
        return fail(`schema '${schema}' has no tables`, 'name another with --schema');
      if (!o.tables) return fn(db, all);
      const names = all.map((t) => t.name);
      const wrong = o.tables.find((t) => !names.includes(t));
      if (wrong !== undefined)
        return fail(
          `schema '${schema}' has no table '${wrong}'`,
          didYouMean(wrong, names) ?? `tables: ${names.slice(0, 20).join(', ')}`,
        );
      return fn(
        db,
        all.filter((t) => o.tables!.includes(t.name)),
      );
    });
  } catch (e) {
    if (e instanceof SourceDbError) return fail(e.message, e.hint);
    throw e;
  }
}

function fieldLines(o: SourceObject, indent: string): string[] {
  return o.fields.flatMap((f) =>
    f.rows
      ? [
          `${indent}${f.name}:`,
          `${indent}  type: table`,
          `${indent}  fields:`,
          ...fieldLines(f.rows, `${indent}    `),
        ]
      : [`${indent}${f.name}: ${flow(f.def)}`],
  );
}

const objectText = (o: SourceObject, roles: readonly string[]) =>
  `${[
    `object: ${o.name}`,
    ...(o.description ? [`description: ${flow(o.description)}`] : []),
    ...(o.title_field ? [`title_field: ${o.title_field}`] : []),
    'fields:',
    ...fieldLines(o, '  '),
    ...(o.unique ? ['unique:', ...o.unique.map((x) => `  - [${x.join(', ')}]`)] : []),
    'permissions:',
    ...permissionLines(roles),
  ].join('\n')}\n`;

const viewText = (o: SourceObject) =>
  `object: ${o.name}\nviews:\n  list:\n    type: list\n    columns: [${o.fields
    .filter((f) => !['longtext', 'table'].includes(f.def.type))
    .slice(0, 6)
    .map((f) => f.name)
    .join(', ')}]\n`;

/** One line for an object, with what was left out of it below. */
function about(o: SourceObject): string[] {
  const kinds = (type: string) => o.fields.filter((f) => f.def.type === type);
  const links = kinds('link').map((f) => `${f.name}>${String(f.def['to'])}`);
  const tables = kinds('table').map((f) => `${f.name} (${f.rows!.fields.length} fields)`);
  const more = [
    ...(links.length ? [`links ${links.join(', ')}`] : []),
    ...(tables.length ? [`rows ${tables.join(', ')}`] : []),
  ];
  const left = (x: SourceObject, at = '') =>
    x.left.map((l) => `  left out: ${at}${l.what}: ${l.why}`);
  return [
    `${o.name}: ${o.fields.length} field${o.fields.length === 1 ? '' : 's'}${more.length ? `; ${more.join('; ')}` : ''}`,
    ...left(o),
    ...kinds('table').flatMap((f) => left(f.rows!, `${f.name}.`)),
  ];
}

/** Writes objects for the tables into an app that is there. */
export async function scaffoldTables(
  dir: string,
  tables: SourceTable[],
  /** `fresh`: the app was just begun and has a currency, but no objects to load yet. */
  o: { dryRun?: boolean; fresh?: boolean } = {},
): Promise<CliResult> {
  const roles = (await appRoles(dir)) ?? [];
  const { model } = await loadSpecDir(dir);
  if (!model && !o.fresh)
    return fail('the app has errors', `mend them first: specdesk check ${dir}`);
  const { objects, left } = objectsOf(tables, {
    known: (model?.objects ?? []).map((x) => x.name),
    // Without a currency an amount is a number like others.
    money: o.fresh === true || model?.app.currency !== undefined,
  });
  const lines = [...objects.flatMap(about), ...left.map((l) => `left out: ${l.what}: ${l.why}`)];
  if (o.dryRun) return { code: 0, stdout: [...lines, 'nothing written'].join('\n'), stderr: '' };
  const file = (path: string) => join(dir, path);
  // An object may stand in a file of another name; no file is written over.
  const there = objects.find((x) => existsSync(file(`objects/${x.name}.yaml`)));
  if (there) return fail(`objects/${there.name}.yaml is there already`, 'rename the file');
  await mkdir(file('objects'), { recursive: true });
  await mkdir(file('views'), { recursive: true });
  const app = file('views/_app.yaml');
  let menu = existsSync(app) ? await readFile(app, 'utf8') : undefined;
  for (const x of objects) {
    await writeFile(file(`objects/${x.name}.yaml`), objectText(x, roles));
    const view = file(`views/${x.name}.yaml`);
    if (!existsSync(view) && x.fields.some((f) => !['longtext', 'table'].includes(f.def.type)))
      await writeFile(view, viewText(x));
    if (menu !== undefined) menu = addToMenu(menu, x.name) ?? menu;
  }
  if (menu !== undefined) await writeFile(app, menu);
  const r = await checkWritten(dir);
  return {
    ...r,
    stdout: [
      ...lines,
      ...(objects.length
        ? [
            `wrote objects/, views/ (${objects.length} objects); ids of the old tables are not taken over`,
          ]
        : ['nothing written']),
      r.stdout,
    ].join('\n'),
  };
}
