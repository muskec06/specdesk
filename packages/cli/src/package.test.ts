// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadHooks } from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import { describe, expect, it } from 'vitest';
import { run } from './index.js';

const APP = relative(
  process.cwd(),
  fileURLToPath(new URL('../fixtures/package-app', import.meta.url)),
);

describe('an app that uses a local package (D-125)', () => {
  it('checks, migrates and renders with the package objects, views and extension', async () => {
    expect((await run(['check', APP])).stdout).toBe('ok deals: 2 objects, 6 fields, 2 views');

    const data = join(mkdtempSync(join(tmpdir(), 'specdesk-pkg-')), 'pg');
    const apply = await run(['db', 'apply', APP, '--pglite', data]);
    expect(apply.stdout.split('\n')).toEqual([
      '+ schema app_deals',
      '+ table contact',
      '+ table deal',
      '3 changes applied',
    ]);

    const list = (await run(['render', '--text', APP, '/contact/views/by_segment'])).stdout;
    expect(list.split('\n').slice(0, 2)).toEqual([
      '[list contact] 5 of 5 · view by_segment · sort full_name',
      '| Full Name | Segment |',
    ]);
    const people = (await run(['render', '--text', APP, '/contact/views/people'])).stdout;
    expect(people.split('\n')[1]).toBe('| Full Name | Email              |');
  }, 30_000);

  it("runs the package's hooks for its object", async () => {
    const { model } = await loadSpecDir(APP);
    const hooks = await loadHooks(APP, model!);
    const save = hooks.get('contact')!.before_save![0]!;
    expect(save.name).toBe('normalize_email');
    const doc: Record<string, unknown> = { full_name: 'Ada', email: 'Ada@Example.COM' };
    await save.fn({} as never, doc, null as never);
    expect(doc['email']).toBe('ada@example.com');
  });
});
