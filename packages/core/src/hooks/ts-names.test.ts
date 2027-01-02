// SPDX-License-Identifier: AGPL-3.0-or-later
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, expect, it } from 'vitest';

const dir = mkdtempSync(join(tmpdir(), 'sd-names-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const url = (file: string) => JSON.stringify(pathToFileURL(file).href);

// In a process of its own: vitest finds such files by itself, Node does not.
const node = (file: string) =>
  promisify(execFile)(process.execPath, [
    '--input-type=module',
    '-e',
    `const { allowTsNames } = await import(${url(join(import.meta.dirname, 'ts-names.ts'))});
     allowTsNames();
     const m = await import(${url(join(dir, file))});
     console.log(m.said);`,
  ]).then(
    (r) => r.stdout.trim(),
    (e: { stderr: string }) => e.stderr,
  );

it('finds a TypeScript file named .js, and names a missing one as it was written', async () => {
  writeFileSync(join(dir, 'other.ts'), "export const said: string = 'found';\n");
  writeFileSync(join(dir, 'plain.js'), "export const said = 'the .js file';\n");
  writeFileSync(join(dir, 'plain.ts'), "export const said = 'the .ts file';\n");
  writeFileSync(join(dir, 'a.ts'), "export { said } from './other.js';\n");
  writeFileSync(join(dir, 'b.ts'), "export { said } from './plain.js';\n");
  writeFileSync(join(dir, 'c.ts'), "export { said } from './gone.js';\n");
  expect(await node('a.ts')).toBe('found');
  expect(await node('b.ts')).toBe('the .js file');
  expect(await node('c.ts')).toMatch(/Cannot find module '.*gone\.js'/);
});
