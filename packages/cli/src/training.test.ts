// SPDX-License-Identifier: AGPL-3.0-or-later
/** examples/training (faz-32/02): sessions with seats, shown as cards (D-316). */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from './index.js';

const APP = resolve(import.meta.dirname, '../../../examples/training');
const FIXTURES = resolve(import.meta.dirname, '../fixtures/render-training');
const UPDATE = process.env['UPDATE_GOLDEN'] === '1';

const CASES: [string, string][] = [
  ['cards', '/session'],
  ['table', '/session?_as=table'],
  ['form', '/session/new'],
];

describe('examples/training', () => {
  it('checks clean', async () => {
    expect((await run(['check', APP])).stdout).toMatch(/^ok training: 3 objects/);
  });

  it.each(CASES)(
    'renders %s',
    async (name, route) => {
      const r = await run(['render', '--text', APP, route]);
      expect(r.stderr).toBe('');
      const file = join(FIXTURES, `${name}.txt`);
      const text = r.stdout + '\n';
      if (UPDATE || !existsSync(file)) writeFileSync(file, text);
      expect(text).toBe(readFileSync(file, 'utf8'));
    },
    30_000,
  );
});
