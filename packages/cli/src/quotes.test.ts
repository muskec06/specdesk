// SPDX-License-Identifier: AGPL-3.0-or-later
/** examples/quotes (faz-23/02b): records in three currencies, summed in the app's (D-248). */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sampleRates } from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import { describe, expect, it } from 'vitest';
import { run } from './index.js';

const APP = resolve(import.meta.dirname, '../../../examples/quotes');
const FIXTURES = resolve(import.meta.dirname, '../fixtures/render-quotes');
const UPDATE = process.env['UPDATE_GOLDEN'] === '1';

const CASES: [string, string][] = [
  ['home', '/p/home'],
  ['list', '/quote'],
  ['board', '/quote/views/board'],
  ['report', '/quote/views/by_month'],
];

describe('examples/quotes', () => {
  it('checks clean', async () => {
    expect((await run(['check', APP])).stdout).toMatch(/^ok quotes: 3 objects/);
  });

  it.each(CASES)(
    'renders %s',
    async (name, route) => {
      const r = await run(['render', '--text', APP, route]);
      expect(r.stderr).toBe('');
      expect(r.stdout).not.toContain('DA016');
      const file = join(FIXTURES, `${name}.txt`);
      const text = r.stdout + '\n';
      if (UPDATE || !existsSync(file)) writeFileSync(file, text);
      expect(text).toBe(readFileSync(file, 'utf8'));
    },
    30_000,
  );

  it('has sample rates for every currency and month, near the real ones', async () => {
    const model = (await loadSpecDir(APP)).model!;
    const rates = sampleRates(model, new Date('2027-03-20T10:00:00Z'));
    expect(rates).toHaveLength(52);
    expect(rates[0]).toMatchObject({ currency: 'USD', date: '2025-02-01' });
    expect(rates.at(-1)).toMatchObject({ currency: 'GBP', date: '2027-03-01' });
    for (const r of rates) {
      const x = Number(r['rate']);
      expect(x).toBeGreaterThan(r['currency'] === 'USD' ? 0.85 : 1.1);
      expect(x).toBeLessThan(r['currency'] === 'USD' ? 0.96 : 1.25);
    }
  });
});
