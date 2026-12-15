// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * App packages (D-125): reusable objects, views and hooks an app includes with
 * `use: [<name>@<range>]` in app.yaml. A package is a folder with `specdesk.yaml`
 * (package, version, provides) and the usual objects/, views/, hooks/, assets/.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { Code } from './codes.js';
import type { Diagnostic } from './diagnostics.js';
import { parseWith } from './issues.js';
import { SourceFile } from './source.js';

export const MANIFEST = 'specdesk.yaml';
const NAME = /^(?:@[a-z0-9][a-z0-9-]*\/)?[a-z][a-z0-9_.-]*$/;
const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.+-]*)?$/;
const ident = z.string().regex(/^[a-z][a-z0-9_]*$/);

export const manifestSchema = z.strictObject({
  package: z.string().regex(NAME, 'a package name: lower case, digits, - _ . (npm scope allowed)'),
  version: z.string().regex(VERSION, 'a version like 1.0.0'),
  description: z.string().optional(),
  /** What the package ships; checked against its files so a reader can trust the list. */
  provides: z.strictObject({
    objects: z.array(ident),
    views: z.array(ident).optional(),
  }),
});
export type PackageManifest = z.infer<typeof manifestSchema>;

export interface ResolvedPackage {
  name: string;
  version: string;
  /** Folder of the package (holds specdesk.yaml). */
  dir: string;
  /** The `use` entry that named it. */
  use: string;
}

/** `contacts@^1.2`, `@acme/contacts@1`, `./shared/contacts` → reference and range ('*' when none). */
export function parseUse(entry: string): { ref: string; range: string } {
  const at = entry.indexOf('@', entry.startsWith('@') ? 1 : 0);
  return at > 0
    ? { ref: entry.slice(0, at), range: entry.slice(at + 1) }
    : { ref: entry, range: '*' };
}

type Triple = [number, number, number];
const cmp = (a: Triple, b: Triple) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/**
 * Whether `version` is in `range`: `*`, `1.2.3`, `1`, `1.2`, `1.x`, `^1.2.3`, `~1.2.3`, `>=1.2.3`.
 * Returns undefined for a range it cannot read.
 */
export function satisfies(version: string, range: string): boolean | undefined {
  const v = VERSION.exec(version);
  const m = /^(\^|~|>=)?(\d+|[x*])(?:\.(\d+|[x*]))?(?:\.(\d+|[x*]))?$/.exec(range.trim());
  if (range.trim() === '' || range.trim() === '*') return v !== null;
  if (!v || !m) return undefined;
  const have: Triple = [Number(v[1]), Number(v[2]), Number(v[3])];
  const op = m[1] ?? '';
  const parts = [m[2], m[3], m[4]];
  const wild = parts.findIndex((p) => p === undefined || p === 'x' || p === '*');
  const fixed = wild === -1 ? 3 : wild;
  const want = parts.map((p) =>
    p === undefined || p === 'x' || p === '*' ? 0 : Number(p),
  ) as Triple;
  if (op === '>=') return cmp(have, want) >= 0;
  if (cmp(have, want) < 0) return false;
  // How many leading components must equal the range's.
  let keep = fixed;
  if (op === '~') keep = Math.min(fixed, 2);
  if (op === '^') {
    const k = want.slice(0, fixed).findIndex((n) => n !== 0);
    keep = (k === -1 ? fixed - 1 : k) + 1;
  }
  return have.slice(0, keep).every((n, i) => n === want[i]);
}

/** The packages that ship with specdesk (D-127): packages-apps/ of a source checkout. */
export function bundledPackages(): string | undefined {
  // Plain strings: under jsdom the global URL class is not Node's.
  const here = import.meta.url;
  if (!here.startsWith('file:')) return undefined;
  return join(dirname(fileURLToPath(here)), '..', '..', '..', 'packages-apps');
}

/**
 * Folders searched for packages by name after the app's own (D-127): SPECDESK_PACKAGES
 * (a path list, e.g. /opt/specdesk/packages-apps in the image), then the bundled folder.
 */
export function packageRoots(env: Record<string, string | undefined> = process.env): string[] {
  const listed = (env['SPECDESK_PACKAGES'] ?? '').split(delimiter).filter((p) => p !== '');
  const bundled = bundledPackages();
  return bundled === undefined ? listed : [...listed, bundled];
}

/**
 * Where a `use` reference may live: a path, `<app>/packages/<name>`, node_modules upwards,
 * then the package roots.
 */
function locate(appDir: string, ref: string): string | undefined {
  if (ref.startsWith('.') || ref.startsWith('/')) {
    const dir = resolve(appDir, ref);
    return existsSync(join(dir, MANIFEST)) ? dir : undefined;
  }
  const local = join(appDir, 'packages', ref);
  if (existsSync(join(local, MANIFEST))) return local;
  for (let d = resolve(appDir); dirname(d) !== d; d = dirname(d)) {
    const dir = join(d, 'node_modules', ref);
    if (existsSync(join(dir, MANIFEST))) return dir;
  }
  for (const root of packageRoots()) {
    const dir = join(root, ref);
    if (existsSync(join(dir, MANIFEST))) return dir;
  }
  return undefined;
}

/** Reads and checks a package's specdesk.yaml; diagnostics point into that file. */
export function readManifest(dir: string): {
  manifest?: PackageManifest;
  diagnostics: Diagnostic[];
} {
  const src = new SourceFile(join(dir, MANIFEST), readFileSync(join(dir, MANIFEST), 'utf8'));
  const keys = Object.keys(manifestSchema.shape);
  const manifest =
    src.data === undefined
      ? undefined
      : parseWith(src, manifestSchema, src.data, [], (rel) =>
          rel[0] === 'provides' ? ['objects', 'views'] : keys,
        );
  if (manifest) checkProvides(dir, manifest, src);
  // A wrong provides list still loads the package, so its files are checked too.
  return manifest ? { manifest, diagnostics: src.diagnostics } : { diagnostics: src.diagnostics };
}

const stems = (dir: string, re: RegExp) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((n) => re.test(n))
        .map((n) => basename(n).replace(re, ''))
        .sort()
    : [];

function checkProvides(dir: string, m: PackageManifest, src: SourceFile): void {
  const kinds = [
    ['objects', stems(join(dir, 'objects'), /\.ya?ml$/), m.provides.objects],
    ['views', stems(join(dir, 'views'), /\.ya?ml$/), m.provides.views ?? []],
  ] as const;
  for (const [kind, files, listed] of kinds) {
    for (const f of files)
      if (!listed.includes(f))
        src.diag(
          'PK004',
          ['provides', kind],
          `${kind}/${f}.yaml is not listed in provides.${kind}`,
          {
            hint: `add '${f}' to provides.${kind}`,
          },
        );
    listed.forEach((n, i) => {
      if (!files.includes(n))
        src.diag(
          'PK004',
          ['provides', kind, i],
          `provides.${kind} lists '${n}' but ${kind}/${n}.yaml is missing`,
        );
    });
  }
}

/**
 * Resolves app.yaml `use` entries. Problems come back as diagnostics on app.yaml (at
 * `use[i]`) or on the package's specdesk.yaml.
 */
export function resolvePackages(
  appDir: string,
  use: readonly unknown[],
  appSrc?: SourceFile,
): { packages: ResolvedPackage[]; diagnostics: Diagnostic[] } {
  const packages: ResolvedPackage[] = [];
  const diagnostics: Diagnostic[] = [];
  const at = appSrc ?? new SourceFile(join(appDir, 'app.yaml'), '');
  const bad = (i: number, code: Code, message: string, hint?: string) =>
    at.diag(code, ['use', i], message, { hint });
  use.forEach((entry, i) => {
    if (typeof entry !== 'string') return; // the app schema reports it
    const { ref, range } = parseUse(entry);
    const dir = locate(appDir, ref);
    if (!dir)
      return bad(
        i,
        'PK001',
        `package '${ref}' not found`,
        `put it in ${join(appDir, 'packages', basename(ref))}/, node_modules or a SPECDESK_PACKAGES folder`,
      );
    const read = readManifest(dir);
    diagnostics.push(...read.diagnostics);
    const m = read.manifest;
    if (!m) return;
    if (!ref.startsWith('.') && !ref.startsWith('/') && m.package !== ref)
      return bad(i, 'PK003', `${join(dir, MANIFEST)} names package '${m.package}', not '${ref}'`);
    const ok = satisfies(m.version, range);
    if (ok === undefined)
      return bad(
        i,
        'PK002',
        `'${range}' is not a version range`,
        'use e.g. ^1.2.0, ~1.2.0, 1.x or *',
      );
    if (!ok)
      return bad(
        i,
        'PK002',
        `package '${m.package}' is ${m.version}, outside '${range}'`,
        `use '${m.package}@^${m.version}' or update the package`,
      );
    const twice = packages.find((p) => p.name === m.package);
    if (twice)
      return bad(
        i,
        'PK003',
        `package '${m.package}' is used twice`,
        `already used as '${twice.use}'`,
      );
    packages.push({ name: m.package, version: m.version, dir, use: entry });
  });
  return { packages, diagnostics: [...diagnostics, ...at.diagnostics] };
}
