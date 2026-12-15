// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { formatDiagnostic } from './diagnostics.js';
import { loadSpecDir } from './fs.js';
import { bundledPackages, packageRoots, parseUse, satisfies } from './packages.js';

const FIXTURE = fileURLToPath(new URL('../../cli/fixtures/package-app', import.meta.url));

/** A copy of the fixture app with `change` applied; returns the check lines, paths relative. */
async function check(change: (dir: string) => void = () => {}) {
  const dir = join(mkdtempSync(join(tmpdir(), 'specdesk-pkg-')), 'app');
  cpSync(FIXTURE, dir, { recursive: true });
  change(dir);
  const r = await loadSpecDir(dir);
  return {
    ...r,
    lines: r.diagnostics.map((d) =>
      formatDiagnostic(d)
        .split(dir + '/')
        .join(''),
    ),
  };
}
const edit = (file: string, from: string, to: string) =>
  writeFileSync(file, readFileSync(file, 'utf8').replace(from, to));

describe('version ranges (D-125)', () => {
  it.each([
    ['1.2.0', '*', true],
    ['1.2.0', '1.2.0', true],
    ['1.2.1', '1.2.0', false],
    ['1.9.0', '1', true],
    ['1.9.0', '1.x', true],
    ['2.0.0', '1.x', false],
    ['1.2.5', '1.2', true],
    ['1.3.0', '1.2', false],
    ['1.4.0', '^1.2', true],
    ['1.1.9', '^1.2', false],
    ['2.0.0', '^1.2.0', false],
    ['0.2.9', '^0.2.3', true],
    ['0.3.0', '^0.2.3', false],
    ['0.0.4', '^0.0.3', false],
    ['1.2.9', '~1.2.3', true],
    ['1.3.0', '~1.2.3', false],
    ['3.0.0', '>=1.2.0', true],
    ['1.0.0', '>=1.2.0', false],
    ['1.0.0-beta', '1.0.0', true],
  ])('%s in %s → %s', (v, range, want) => expect(satisfies(v, range)).toBe(want));

  it('reads use entries and rejects unreadable ranges', () => {
    expect(parseUse('contacts@^1')).toEqual({ ref: 'contacts', range: '^1' });
    expect(parseUse('@acme/contacts@1.x')).toEqual({ ref: '@acme/contacts', range: '1.x' });
    expect(parseUse('../shared/contacts')).toEqual({ ref: '../shared/contacts', range: '*' });
    expect(satisfies('1.0.0', '1.0 || 2.0')).toBeUndefined();
  });
});

describe('app packages (D-125)', () => {
  it('merges the package, applies the extension and keeps app and package views', async () => {
    const { model, lines } = await check();
    expect(lines).toEqual([]);
    expect(model!.app.use).toEqual(['contacts@^1.2']);
    const contact = model!.objects.find((o) => o.name === 'contact')!;
    expect(contact.package).toBe('contacts');
    expect(contact.fields.map((f) => f.name)).toEqual(['full_name', 'email', 'segment']);
    expect(Object.keys(contact.permissions)).toEqual(['sales', 'viewer']);
    expect(model!.objects.find((o) => o.name === 'deal')!.package).toBeUndefined();
    expect(model!.views!.map((v) => `${v.object}.${v.name}`)).toEqual([
      'contact.by_segment',
      'contact.people',
    ]);
  });

  it('names both files when an object is defined twice', async () => {
    const { lines } = await check((d) =>
      writeFileSync(join(d, 'objects', 'contact.yaml'), 'object: contact\nfields:\n  x: text\n'),
    );
    expect(lines.join('\n')).toMatch(
      /^objects\/contact\.yaml:1 SD031 object 'contact' already defined\n {2}hint: first defined in .*packages\/contacts\/objects\/contact\.yaml$/m,
    );
  });

  it('reports a missing package, a version outside the range and a bad range on app.yaml', async () => {
    const missing = await check((d) => edit(join(d, 'app.yaml'), 'contacts@', 'contact@'));
    expect(missing.lines[0]).toMatch(/^app\.yaml:5 PK001 package 'contact' not found/);
    const old = await check((d) => edit(join(d, 'app.yaml'), '^1.2', '^2'));
    expect(old.lines[0]).toBe(
      "app.yaml:5 PK002 package 'contacts' is 1.2.0, outside '^2'\n  hint: use 'contacts@^1.2.0' or update the package",
    );
    const local = await check((d) =>
      edit(join(d, 'app.yaml'), 'contacts@^1.2', './packages/contacts'),
    );
    expect(local.lines).toEqual([]);
  });

  it('checks the manifest, extensions, views and what a package may hold', async () => {
    const pkg = (d: string, f: string) => join(d, 'packages', 'contacts', f);
    const provides = await check((d) =>
      edit(pkg(d, 'specdesk.yaml'), 'views: [contact]', 'views: []'),
    );
    expect(provides.lines.join('\n')).toMatch(
      /^packages\/contacts\/specdesk\.yaml:\d+ PK004 views\/contact\.yaml is not listed in provides\.views/m,
    );
    const clash = await check((d) =>
      edit(join(d, 'objects', 'contact.yaml'), 'segment:', 'email:'),
    );
    expect(clash.lines[0]).toMatch(
      /^objects\/contact\.yaml:4 PK007 field 'email' is already defined\n {2}hint: in .*packages\/contacts\/objects\/contact\.yaml/,
    );
    const unknown = await check((d) =>
      edit(join(d, 'objects', 'contact.yaml'), 'extend: contact', 'extend: contacts'),
    );
    expect(unknown.lines[0]).toMatch(
      /PK006 object 'contacts' not found\n {2}hint: did you mean 'contact'/,
    );
    const view = await check((d) =>
      edit(join(d, 'views', 'contact.yaml'), 'by_segment:', 'people:'),
    );
    expect(view.lines[0]).toMatch(
      /^views\/contact\.yaml:3 VW005 view 'people' of 'contact' is already defined/,
    );
    const menu = await check((d) => writeFileSync(pkg(d, 'views/_app.yaml'), 'menu: []\n'));
    expect(menu.lines.some((l) => l.includes('PK005 the menu and pages belong to the app'))).toBe(
      true,
    );
    const field = await check((d) =>
      edit(pkg(d, 'objects/contact.yaml'), 'type: text, format', 'type: txt, format'),
    );
    expect(field.lines[0]).toMatch(/^packages\/contacts\/objects\/contact\.yaml:5 SD020/);
    // Without the extension the package's object has no permissions: valid, nobody sees it.
    const bare = await check((d) => {
      rmSync(join(d, 'objects', 'contact.yaml'));
      rmSync(join(d, 'views', 'contact.yaml'));
    });
    expect(bare.lines).toEqual([]);
    expect(bare.model!.objects.find((o) => o.name === 'contact')!.permissions).toEqual({});
  });

  it('finds packages in SPECDESK_PACKAGES folders and the bundled packages-apps (D-127)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'specdesk-roots-'));
    expect(packageRoots({ SPECDESK_PACKAGES: `${root}${delimiter}/x` })).toEqual([
      root,
      '/x',
      bundledPackages(),
    ]);
    expect(existsSync(join(bundledPackages()!, 'contacts', 'specdesk.yaml'))).toBe(true);
    mkdirSync(join(root, 'tags', 'objects'), { recursive: true });
    writeFileSync(
      join(root, 'tags', 'specdesk.yaml'),
      'package: tags\nversion: 2.0.0\nprovides:\n  objects: [tag]\n',
    );
    writeFileSync(
      join(root, 'tags', 'objects', 'tag.yaml'),
      'object: tag\nfields:\n  name: text\n',
    );
    const use = (d: string) =>
      edit(join(d, 'app.yaml'), 'use: [contacts@^1.2]', 'use: [contacts@^1.2, tags@2]');
    expect((await check(use)).lines[0]).toMatch(/PK001 package 'tags' not found/);
    process.env['SPECDESK_PACKAGES'] = root;
    try {
      const r = await check(use);
      expect(r.lines).toEqual([]);
      expect(r.model!.objects.find((o) => o.name === 'tag')!.package).toBe('tags');
    } finally {
      delete process.env['SPECDESK_PACKAGES'];
    }
  });
});
