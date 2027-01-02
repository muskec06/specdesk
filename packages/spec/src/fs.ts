// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, readFileSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { sortDiagnostics, type Diagnostic } from './diagnostics.js';
import { loadSpec, type LoadResult, type SpecSource } from './load.js';
import {
  MANIFEST,
  readManifest,
  resolvePackages,
  type PackageManifest,
  type ResolvedPackage,
} from './packages.js';
import { SourceFile } from './source.js';
import { isPlainObject } from './util.js';

const YAML_RE = /\.ya?ml$/;

/** objects/*.yaml, views/*.yaml, hooks/*.ts and components/*.ts(x) of an app or package folder, sorted. */
async function specFiles(dir: string): Promise<string[]> {
  const paths: string[] = [];
  for (const [sub, re] of [
    ['objects', YAML_RE],
    ['views', YAML_RE],
    ['hooks', /\.ts$/],
    // Tests stand beside what they test.
    ['components', /^(?!.*\.test\.).*\.tsx?$/],
  ] as const) {
    const at = join(dir, sub);
    if (!existsSync(at)) continue;
    const names = (await readdir(at)).filter((n) => re.test(n)).sort();
    paths.push(...names.map((n) => join(at, n)));
  }
  return paths;
}

/** The packages app.yaml `use`s (D-125), or none when app.yaml is missing or broken. */
export function appPackages(
  dir: string,
  appText?: string,
): { packages: ResolvedPackage[]; diagnostics: Diagnostic[] } {
  const path = ['app.yaml', 'app.yml'].map((n) => join(dir, n)).find((p) => existsSync(p));
  const text = appText ?? (path ? readFileSync(path, 'utf8') : undefined);
  if (text === undefined || path === undefined) return { packages: [], diagnostics: [] };
  const src = new SourceFile(path, text);
  const use = isPlainObject(src.data) ? src.data['use'] : undefined;
  if (!Array.isArray(use)) return { packages: [], diagnostics: [] };
  return resolvePackages(dir, use, src);
}

/**
 * Reads `<dir>/app.yaml`, `<dir>/objects/*.yaml`, `<dir>/views/*.yaml` and `<dir>/hooks/*.ts`,
 * plus the same folders of each package app.yaml `use`s (D-125), and loads them.
 * `overrides` (path as `join(dir, ...)` gives it → text) replaces or adds files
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
  paths.push(...(await specFiles(dir)));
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
  const appText = sources.find((s) => /(^|[\\/])app\.ya?ml$/.test(s.path))?.text;
  const used = appPackages(dir, appText);
  // Package files first: a clash is then reported on the app's file, which the app can change.
  const fromPackages: SpecSource[] = [];
  for (const p of used.packages) {
    for (const path of await specFiles(p.dir))
      fromPackages.push({
        path,
        text: overrides[path] ?? (await readFile(path, 'utf8')),
        package: p.name,
      });
  }
  const result = loadSpec([...fromPackages, ...sources], { root: dir });
  if (result.model && used.packages.length)
    result.model.packages = used.packages.map((p) => ({ name: p.name, version: p.version }));
  if (used.diagnostics.length === 0) return result;
  return { diagnostics: sortDiagnostics([...used.diagnostics, ...result.diagnostics]) };
}

/**
 * Checks a package folder on its own (D-126): its manifest and files, as if an app with no
 * declared roles used it. Links must stay inside the package (or point to `user`).
 */
export async function loadPackageDir(
  dir: string,
): Promise<LoadResult & { manifest?: PackageManifest }> {
  const manifestPath = join(dir, MANIFEST);
  if (!existsSync(manifestPath))
    return {
      diagnostics: [
        {
          file: manifestPath,
          line: 1,
          col: 1,
          code: 'PK001',
          message: `no ${MANIFEST} in ${dir}`,
          hint: 'create one with specdesk package new <dir>',
        },
      ],
    };
  const read = readManifest(dir);
  if (!read.manifest) return { diagnostics: read.diagnostics };
  const name = read.manifest.package;
  const sources: SpecSource[] = [
    // A stand-in app: no roles (any role name passes), a currency for money fields.
    { path: join(dir, '(package check app).yaml'), text: 'app: package_check\ncurrency: EUR\n' },
  ];
  for (const path of await specFiles(dir))
    sources.push({ path, text: await readFile(path, 'utf8'), package: name });
  const result = loadSpec(sources, { root: dir });
  const diagnostics = sortDiagnostics([...read.diagnostics, ...result.diagnostics]);
  return diagnostics.length
    ? { diagnostics, manifest: read.manifest }
    : { ...result, manifest: read.manifest };
}
