// SPDX-License-Identifier: AGPL-3.0-or-later
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { run } from './index.js';

const FIXTURE = fileURLToPath(new URL('../../spec/fixtures/translations', import.meta.url));
const EXAMPLE = fileURLToPath(new URL('../../../examples/purchasing', import.meta.url));
let dir = '';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sd-i18n-'));
  cpSync(FIXTURE, dir, { recursive: true });
  rmSync(join(dir, 'expected.txt'));
  rmSync(join(dir, 'canonical.json'));
});

const csv = (...rows: string[]) => {
  const file = join(dir, 'tr.csv');
  writeFileSync(file, ['key,source,translation', ...rows].join('\n'));
  return file;
};

describe('specdesk check warnings', () => {
  it('lists missing translations as warnings and still passes', async () => {
    const r = await run(['check', dir]);
    expect(r.code).toBe(0);
    const lines = r.stdout.split('\n').filter((l) => !l.startsWith('  '));
    expect(lines.map((l) => l.replace(`${dir}/`, ''))).toEqual([
      "objects/book.yaml:2 IN001 label has no 'tr' text",
      "objects/book.yaml:5 IN001 shelf.label has no 'tr' text",
      "views/book.yaml:6 IN001 card.title has no 'en' text",
      "views/book.yaml:8 IN001 card.footer has no 'tr' text",
      'ok library: 1 objects, 3 fields, 1 views; 4 warnings',
    ]);
    const j = JSON.parse((await run(['check', dir, '--json'])).stdout) as {
      ok: boolean;
      warnings: { code: string }[];
    };
    expect(j.ok).toBe(true);
    expect(j.warnings.map((w) => w.code)).toEqual(['IN001', 'IN001', 'IN001', 'IN001']);
  });

  it("takes a plain text as the app's first language (D-237)", async () => {
    const app = join(dir, 'app.yaml');
    const only = async (languages: string) => {
      writeFileSync(
        app,
        readFileSync(app, 'utf8').replace(/^languages: .*$/m, `languages: ${languages}`),
      );
      return (await run(['check', dir])).stdout;
    };
    // `label: Book` is Turkish in a Turkish app, and lacks English once that comes second.
    expect(await only('[tr]')).not.toContain('book.yaml:2 IN001');
    expect(await only('[tr, en]')).toContain("book.yaml:2 IN001 label has no 'en' text");
  });

  it('finds no missing translation in the example', async () => {
    expect((await run(['check', EXAMPLE])).stdout).not.toContain('IN001');
  });
});

describe('specdesk i18n', () => {
  it('exports texts as CSV, all or only the missing ones', async () => {
    const all = (await run(['i18n', 'export', dir, '--lang', 'tr'])).stdout.split('\n');
    expect(all[0]).toBe('key,source,translation');
    expect(all).toContain('objects/book.yaml#fields.status.label,Status,Durum');
    expect(all).toContain('views/book.yaml#views.card.title,Kitap kartı,Kitap kartı');
    const missing = await run(['i18n', 'export', dir, '--lang', 'tr', '--missing']);
    expect(missing.stdout.split('\n')).toEqual([
      'key,source,translation',
      'objects/book.yaml#label,Book,',
      'objects/book.yaml#fields.shelf.label,Shelf,',
      'views/book.yaml#views.card.footer,Thanks,',
    ]);
    const out = join(dir, 'out.csv');
    expect((await run(['i18n', 'export', dir, '--lang', 'tr', '--out', out])).stdout).toBe(
      `wrote ${out}: 8 text(s), tr`,
    );
  });

  it('imports translations, keeping the one-line style', async () => {
    const file = csv(
      'objects/book.yaml#label,Book,Kitap',
      'objects/book.yaml#fields.shelf.label,Shelf,Raf',
      'objects/book.yaml#fields.status.label,Status,Durum',
      'views/book.yaml#views.card.footer,Thanks,"Sağ olun, iyi okumalar"',
    );
    const dry = await run(['i18n', 'import', dir, file, '--lang', 'tr', '--dry-run']);
    expect(dry.stdout).toBe('i18n tr: would write 3 text(s) in 2 file(s); 0 still missing');
    expect(readFileSync(join(dir, 'objects/book.yaml'), 'utf8')).toContain('label: Book');
    const r = await run(['i18n', 'import', dir, file, '--lang', 'tr']);
    expect(r.stdout).toBe('i18n tr: wrote 3 text(s) in 2 file(s); 0 still missing');
    const book = readFileSync(join(dir, 'objects/book.yaml'), 'utf8');
    expect(book).toContain('label: { en: Book, tr: Kitap }');
    expect(book).toContain('shelf: { type: text, label: { en: Shelf, tr: Raf } }');
    expect(readFileSync(join(dir, 'views/book.yaml'), 'utf8')).toContain(
      'footer: { en: Thanks, tr: "Sağ olun, iyi okumalar" }',
    );
    expect((await run(['check', dir])).stdout).toMatch(/; 1 warning$/);
  });

  it('refuses unknown keys, bad headers and the default language', async () => {
    const bad = await run([
      'i18n',
      'import',
      dir,
      csv('objects/book.yaml#nope,X,Y'),
      '--lang',
      'tr',
    ]);
    expect(bad).toMatchObject({
      code: 1,
      stdout: expect.stringMatching(
        /tr\.csv:2 'objects\/book\.yaml#nope' is not a text of the app$/,
      ),
    });
    writeFileSync(join(dir, 'h.csv'), 'a,b\n');
    expect((await run(['i18n', 'import', dir, join(dir, 'h.csv'), '--lang', 'tr'])).stdout).toMatch(
      /h\.csv:1 header must be key,source,translation$/,
    );
    expect((await run(['i18n', 'export', dir, '--lang', 'en'])).stderr).toMatch(
      /^cli 'en' is the default language/,
    );
    expect((await run(['i18n', 'export', dir])).stderr).toMatch(/^cli pass --lang/);
    expect((await run(['i18n', 'translate', dir])).stderr).toMatch(
      /^cli i18n needs export or import/,
    );
  });
});
