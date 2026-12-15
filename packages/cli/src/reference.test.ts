// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readPages } from '@specdesk/docs';
import { describe, expect, it } from 'vitest';
import { referencePages } from './reference.js';

const SITE = fileURLToPath(new URL('../../../docs/site/', import.meta.url));

describe('generated reference pages (D-122)', () => {
  it('match the sources (UPDATE_GOLDEN=1 rewrites docs/site/reference-*.md)', async () => {
    const pages = await referencePages();
    const stale: string[] = [];
    for (const [file, text] of Object.entries(pages)) {
      const path = `${SITE}${file}`;
      if (process.env['UPDATE_GOLDEN']) writeFileSync(path, text);
      else if (!existsSync(path) || readFileSync(path, 'utf8') !== text) stale.push(file);
    }
    expect(stale, 'stale reference pages; run UPDATE_GOLDEN=1 pnpm test reference').toEqual([]);
    // Every generated page is in the site's navigation.
    const listed = readPages(SITE).pages.map((p) => p.file);
    for (const file of Object.keys(pages)) expect(listed).toContain(file);
  }, 30_000);
});
