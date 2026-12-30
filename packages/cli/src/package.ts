// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Package commands (faz-9/06b, D-126): `package new|check` and `add <app> <package>`.
 * A package is a folder with specdesk.yaml (D-125); `add` writes app.yaml `use` and checks.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import {
  MANIFEST,
  formatDiagnostic,
  loadPackageDir,
  loadSpecDir,
  parseUse,
  resolvePackages,
} from '@specdesk/spec';
import { isSeq, parseDocument } from 'yaml';
import type { CliResult } from './index.js';
import { checkWritten } from './types.js';
import { keepLines } from './yaml-style.js';

export const PACKAGE_USAGE = [
  'usage: specdesk package new <dir> [--name <name>]   start a package (specdesk.yaml)',
  '       specdesk package check <dir>                 check a package on its own',
  '       specdesk add <app> <package>[@<range>]       use a package in an app',
  '  a package is found in <app>/packages/<name>/, node_modules, or given as ./path',
].join('\n');

const NAME = /^(?:@[a-z0-9][a-z0-9-]*\/)?[a-z][a-z0-9_.-]*$/;
const fail = (message: string, hint: string, code = 1): CliResult => ({
  code,
  stdout: '',
  stderr: `cli ${message}\n  hint: ${hint}`,
});
const ok = (stdout: string): CliResult => ({ code: 0, stdout, stderr: '' });

export async function packageCommand(args: readonly string[]): Promise<CliResult> {
  const [sub, dir, ...rest] = args;
  if (sub === 'new' && dir) {
    const i = rest.indexOf('--name');
    const name = i >= 0 ? rest[i + 1] : basename(resolve(dir)).toLowerCase();
    if (rest.length && (i !== 0 || rest.length !== 2))
      return fail(`unknown arguments '${rest.join(' ')}'`, PACKAGE_USAGE, 2);
    return newPackage(dir, name ?? '');
  }
  if (sub === 'check' && dir && rest.length === 0) return checkPackage(dir);
  return fail(
    sub ? `wrong arguments for 'package ${sub}'` : 'package needs a command',
    PACKAGE_USAGE,
    2,
  );
}

async function newPackage(dir: string, name: string): Promise<CliResult> {
  if (!NAME.test(name))
    return fail(
      `'${name}' is not a package name`,
      'lower case, digits, - _ . ; pass --name <name>',
      2,
    );
  if (existsSync(join(dir, MANIFEST)))
    return fail(`${join(dir, MANIFEST)} already exists`, 'use another folder');
  await mkdir(join(dir, 'objects'), { recursive: true });
  await writeFile(
    join(dir, MANIFEST),
    `package: ${name}\nversion: 0.1.0\ndescription: ''\nprovides:\n  objects: []\n`,
  );
  return ok(
    [
      `created ${join(dir, MANIFEST)}`,
      `next: add objects/<name>.yaml (list it under provides.objects), then specdesk package check ${dir}`,
    ].join('\n'),
  );
}

async function checkPackage(dir: string): Promise<CliResult> {
  const r = await loadPackageDir(dir);
  if (!r.model || !r.manifest) {
    const files = new Set(r.diagnostics.map((d) => d.file)).size;
    const n = r.diagnostics.length;
    return {
      code: 1,
      stdout: [
        ...r.diagnostics.map(formatDiagnostic),
        `${n} error${n === 1 ? '' : 's'} in ${files} file${files === 1 ? '' : 's'}`,
      ].join('\n'),
      stderr: '',
    };
  }
  const m = r.model;
  const fields = m.objects.reduce((n, o) => n + o.fields.length, 0);
  const views = m.views?.length ?? 0;
  return ok(
    `ok package ${r.manifest.package} ${r.manifest.version}: ${m.objects.length} object${m.objects.length === 1 ? '' : 's'}, ${fields} fields` +
      (views ? `, ${views} view${views === 1 ? '' : 's'}` : ''),
  );
}

/** `add <app> <package>`: one more `use` entry, then check; app.yaml is left as it was on errors. */
export async function addCommand(args: readonly string[]): Promise<CliResult> {
  const [app, entry, ...rest] = args;
  if (!app || !entry || rest.length)
    return fail(
      'add needs an app folder and a package',
      'specdesk add <app> <package>[@<range>]',
      2,
    );
  const appFile = join(app, 'app.yaml');
  if (!existsSync(appFile)) return fail(`${appFile} not found`, 'pass the app folder', 2);
  const found = resolvePackages(app, [entry]);
  if (found.diagnostics.length || !found.packages[0]) {
    const d = found.diagnostics[0]!;
    const where = d.file.endsWith('app.yaml') ? '' : `${d.file}:${d.line} `;
    return fail(`${where}${d.code} ${d.message}`, d.hint ?? 'see specdesk explain ' + d.code);
  }
  const pkg = found.packages[0];
  const { ref, range } = parseUse(entry);
  const path = ref.startsWith('.') || ref.startsWith('/');
  const written = path || range !== '*' ? entry : `${pkg.name}@^${pkg.version}`;

  const before = await readFile(appFile, 'utf8');
  const doc = parseDocument(before);
  const use = doc.get('use');
  if (use !== undefined && !isSeq(use))
    return fail('app.yaml `use` is not a list', 'make it use: [<package>]');
  const used = isSeq(use)
    ? use.items.map((i) => String((i as { value?: unknown }).value ?? i))
    : [];
  const already = resolvePackages(app, used).packages.find((p) => p.name === pkg.name);
  if (already)
    return fail(
      `the app already uses '${pkg.name}' (as '${already.use}')`,
      'change that entry instead',
    );
  if (isSeq(use)) use.add(doc.createNode(written));
  else {
    const seq = doc.createNode([written]);
    seq.flow = true;
    doc.set('use', seq);
  }
  const after = keepLines(before, doc.toString());
  await writeFile(appFile, after);
  const check = await checkWritten(app);
  if (check.code !== 0) {
    await writeFile(appFile, before);
    return { ...check, stdout: `${check.stdout}\napp.yaml left unchanged` };
  }
  // Package objects without permissions are invisible until the app grants some (D-125).
  const { model } = await loadSpecDir(app);
  const closed = (model?.objects ?? []).filter(
    (o) => o.package === pkg.name && Object.keys(o.permissions).length === 0,
  );
  const lines = [`added ${written} to ${appFile}`, check.stdout];
  for (const o of closed)
    lines.push(
      `${o.name} has no permissions yet: add objects/${o.name}.yaml with 'extend: ${o.name}' (no object key) and permissions`,
    );
  return ok(lines.join('\n'));
}
