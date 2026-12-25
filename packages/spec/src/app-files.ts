// SPDX-License-Identifier: AGPL-3.0-or-later
/** The files that make an app (faz-26/05), to hand it over: spec, code and pictures, nothing else. */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { appPackages } from './fs.js';

/** Named one by one: a folder may also hold keys, databases and backups. */
const FILES = [
  'app.yaml',
  'app.yml',
  'specdesk.yaml',
  'package.json',
  'tsconfig.json',
  'README.md',
];
const FOLDERS = ['objects', 'views', 'hooks', 'components', 'src', 'assets'];

export interface AppFile {
  /** With `/`, relative to the app folder; packages are under `packages/<name>/`. */
  path: string;
  data: Uint8Array;
}

/** Links, dot files, node_modules and dist are left out. */
function* walk(dir: string, rel: string): Generator<{ path: string; file: string }> {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : 1,
  )) {
    if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === 'dist') continue;
    const path = `${rel}/${e.name}`;
    if (e.isDirectory()) yield* walk(join(dir, e.name), path);
    else if (e.isFile()) yield { path, file: join(dir, e.name) };
  }
}

function* filesOf(dir: string, rel = ''): Generator<{ path: string; file: string }> {
  for (const n of FILES)
    if (existsSync(join(dir, n))) yield { path: `${rel}${n}`, file: join(dir, n) };
  for (const n of FOLDERS) if (existsSync(join(dir, n))) yield* walk(join(dir, n), `${rel}${n}`);
}

/** The app in `dir` with the packages it uses, wherever these are kept. */
export function* appFiles(dir: string): Generator<AppFile> {
  const { packages } = appPackages(dir);
  for (const { path, file } of filesOf(dir)) {
    let data: Uint8Array = readFileSync(file);
    // A package named by a path is found by its name in the copy.
    if (/^app\.ya?ml$/.test(path)) {
      let text = Buffer.from(data).toString('utf8');
      for (const p of packages)
        if (/^[./]/.test(p.use)) text = text.replace(p.use, `${p.name}@${p.version}`);
      data = Buffer.from(text);
    }
    yield { path, data };
  }
  for (const p of packages)
    for (const { path, file } of filesOf(p.dir, `packages/${p.name}/`))
      yield { path, data: readFileSync(file) };
}
