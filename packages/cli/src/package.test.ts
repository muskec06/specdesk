// SPDX-License-Identifier: AGPL-3.0-or-later
import { cpSync, mkdtempSync, readFileSync } from 'node:fs';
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

  it('creates, checks and adds a package; add refuses what would break the app', async () => {
    const root = mkdtempSync(join(tmpdir(), 'specdesk-pkgcli-'));
    const app = join(root, 'crm');
    await run(['scaffold', 'app', app, '--roles', 'sales']);
    const pkg = join(app, 'packages', 'contacts');
    expect((await run(['package', 'new', pkg])).stdout.split('\n')[0]).toBe(
      `created ${join(pkg, 'specdesk.yaml')}`,
    );
    expect((await run(['package', 'check', pkg])).stdout).toBe(
      'ok package contacts 0.1.0: 0 objects, 0 fields',
    );
    cpSync(join(APP, 'packages', 'contacts'), pkg, { recursive: true });
    expect((await run(['package', 'check', pkg])).stdout).toBe(
      'ok package contacts 1.2.0: 1 object, 2 fields, 1 view',
    );

    const added = await run(['add', app, 'contacts']);
    expect(added.stdout.split('\n')).toEqual([
      `added contacts@^1.2.0 to ${join(app, 'app.yaml')}`,
      'ok crm: 2 objects, 4 fields, 1 views',
      "contact has no permissions yet: add objects/contact.yaml with 'extend: contact' (no object key) and permissions",
    ]);
    expect(readFileSync(join(app, 'app.yaml'), 'utf8')).toContain('use: [contacts@^1.2.0]\n');
    expect((await run(['add', app, 'contacts'])).stderr).toMatch(/already uses 'contacts'/);
    expect((await run(['add', app, 'contacts@^2'])).stderr).toMatch(
      /^cli PK002 package 'contacts' is 1\.2\.0, outside '\^2'/,
    );
    expect((await run(['add', app, 'crm'])).stderr).toMatch(/^cli PK001 package 'crm' not found/);
  }, 30_000);

  it('reports package problems with the file inside the package', async () => {
    const pkg = join(mkdtempSync(join(tmpdir(), 'specdesk-pkgbad-')), 'contacts');
    cpSync(join(APP, 'packages', 'contacts'), pkg, { recursive: true });
    const file = join(pkg, 'objects', 'contact.yaml');
    const { writeFileSync } = await import('node:fs');
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace(
        'hooks:',
        '  company: { type: link, to: company }\nhooks:',
      ),
    );
    const r = await run(['package', 'check', pkg]);
    expect(r.code).toBe(1);
    expect(r.stdout.split('\n')[0]).toBe(`${file}:6 SD030 link target 'company' not found`);
  });
});
