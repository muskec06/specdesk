// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { loadSpec, type LoadResult, type SpecSource } from './load.js';

const YAML_RE = /\.ya?ml$/;

/**
 * Reads `<dir>/app.yaml`, `<dir>/objects/*.yaml`, `<dir>/views/*.yaml` and `<dir>/hooks/*.ts`
 * and loads them. `overrides` (path as `join(dir, ...)` gives it → text) replaces or adds files
 * without touching the disk, to check a proposed change (D-083).
 */
export async function loadSpecDir(
  dir: string,
  overrides: Readonly<Record<string, string>> = {},
): Promise<LoadResult> {
  const paths: string[] = [];
  for (const name of ['app.yaml', 'app.yml']) {
    if (existsSync(join(dir, name))) paths.push(join(dir, name));
  }
  const objectsDir = join(dir, 'objects');
  if (existsSync(objectsDir)) {
    const names = (await readdir(objectsDir)).filter((n) => YAML_RE.test(n)).sort();
    paths.push(...names.map((n) => join(objectsDir, n)));
  }
  const viewsDir = join(dir, 'views');
  if (existsSync(viewsDir)) {
    const names = (await readdir(viewsDir)).filter((n) => YAML_RE.test(n)).sort();
    paths.push(...names.map((n) => join(viewsDir, n)));
  }
  const hooksDir = join(dir, 'hooks');
  if (existsSync(hooksDir)) {
    const names = (await readdir(hooksDir)).filter((n) => n.endsWith('.ts')).sort();
    paths.push(...names.map((n) => join(hooksDir, n)));
  }
  for (const path of Object.keys(overrides)) if (!paths.includes(path)) paths.push(path);
  const sources: SpecSource[] = await Promise.all(
    paths.map(async (path) => ({ path, text: overrides[path] ?? (await readFile(path, 'utf8')) })),
  );
  if (sources.length === 0) {
    return {
      diagnostics: [
        {
          file: join(dir, 'app.yaml'),
          line: 1,
          col: 1,
          code: 'SD040',
          message: 'app.yaml not found',
        },
      ],
    };
  }
  return loadSpec(sources, { root: dir });
}
