// SPDX-License-Identifier: AGPL-3.0-or-later
/** `specdesk types <dir>` (faz-38/03): writes hooks/_types.d.ts, and keeps the one an app has up to date. */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  formatDiagnostic,
  HOOK_TYPES,
  hookTypes,
  loadSpecDir,
  sameTypes,
  type SpecModel,
} from '@specdesk/spec';
import { checkDir, type CliResult } from './index.js';

/** Writes the types of a model unless they say the same already; true when written. */
export async function writeTypes(dir: string, model: SpecModel): Promise<boolean> {
  const file = join(dir, HOOK_TYPES);
  const old = existsSync(file) ? await readFile(file, 'utf8') : undefined;
  const next = hookTypes(model);
  if (old !== undefined && sameTypes(old, next)) return false;
  // `//` lines at the top, such as a license, stay.
  const head = /^(?:\/\/.*\n)*/.exec(old ?? '')![0];
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, head + next);
  return true;
}

/** After the spec changed: the types follow where an app has them; a broken spec leaves them. */
export async function refreshTypes(dir: string): Promise<void> {
  if (!existsSync(join(dir, HOOK_TYPES))) return;
  const { model } = await loadSpecDir(dir);
  if (model) await writeTypes(dir, model);
}

/** `check` of an app whose spec was just written. */
export async function checkWritten(
  dir: string,
  opts: Parameters<typeof checkDir>[1] = {},
): Promise<CliResult> {
  await refreshTypes(dir);
  return checkDir(dir, opts);
}

export async function typesCommand(args: readonly string[]): Promise<CliResult> {
  const [dir] = args;
  if (args.length !== 1 || dir!.startsWith('-'))
    return {
      code: 2,
      stdout: '',
      stderr: 'types needs one app directory\n  hint: specdesk types <dir>',
    };
  const { model, diagnostics } = await loadSpecDir(dir!);
  if (!model)
    return {
      code: 1,
      stdout: [
        ...diagnostics.slice(0, 5).map(formatDiagnostic),
        `spec has ${diagnostics.length} error(s); run specdesk check`,
      ].join('\n'),
      stderr: '',
    };
  const file = join(dir!, HOOK_TYPES);
  const wrote = await writeTypes(dir!, model);
  return {
    code: 0,
    stdout: wrote
      ? `wrote ${file} (${model.objects.length} objects); in a hook: import type { Objects } from './_types.d.ts'`
      : `${file} is up to date`,
    stderr: '',
  };
}
