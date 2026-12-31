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
      "app.yaml:3 IN002 4 names have no label, so none in 'tr': 3 in objects/book.yaml, 1 in app.yaml",
      "objects/book.yaml:2 IN001 label has no 'tr' text",
      "objects/book.yaml:5 IN001 shelf.label has no 'tr' text",
      "objects/book.yaml:18 IN001 notify.title has no 'tr' text",
      "views/book.yaml:6 IN001 card.title has no 'en' text",
      "views/book.yaml:8 IN001 card.footer has no 'tr' text",
      'ok library: 1 objects, 3 fields, 1 views; 6 warnings',
    ]);
    const j = JSON.parse((await run(['check', dir, '--json'])).stdout) as {
      ok: boolean;
      warnings: { code: string }[];
    };
    expect(j.ok).toBe(true);
    expect(j.warnings.map((w) => w.code)).toEqual(['IN002', ...Array<string>(5).fill('IN001')]);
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
      'app.yaml#role_labels.librarian,Librarian,',
      'objects/book.yaml#label,Book,',
      'objects/book.yaml#fields.shelf.label,Shelf,',
      'objects/book.yaml#workflow.transitions.close.notify.0.title,{record_name} closed,',
      'objects/book.yaml#fields.title.label,Title,',
      'objects/book.yaml#fields.status.options.0.label,Open,',
      'objects/book.yaml#fields.status.options.1.label,Closed,',
      'views/book.yaml#views.card.footer,Thanks,',
    ]);
    const out = join(dir, 'out.csv');
    expect((await run(['i18n', 'export', dir, '--lang', 'tr', '--out', out])).stdout).toBe(
      `wrote ${out}: 13 text(s), tr`,
    );
  });

  it('imports translations, keeping the one-line style', async () => {
    const file = csv(
      'objects/book.yaml#label,Book,Kitap',
      'objects/book.yaml#fields.shelf.label,Shelf,Raf',
      'objects/book.yaml#fields.status.label,Status,Durum',
      'objects/book.yaml#workflow.transitions.close.notify.0.title,{record_name} closed,{record_name} kapandı',
      'views/book.yaml#views.card.footer,Thanks,"Sağ olun, iyi okumalar"',
    );
    const dry = await run(['i18n', 'import', dir, file, '--lang', 'tr', '--dry-run']);
    expect(dry.stdout).toBe('i18n tr: would write 4 text(s) in 2 file(s); 4 still missing');
    expect(readFileSync(join(dir, 'objects/book.yaml'), 'utf8')).toContain('label: Book');
    const r = await run(['i18n', 'import', dir, file, '--lang', 'tr']);
    expect(r.stdout).toBe('i18n tr: wrote 4 text(s) in 2 file(s); 4 still missing');
    const book = readFileSync(join(dir, 'objects/book.yaml'), 'utf8');
    expect(book).toContain('label: { en: Book, tr: Kitap }');
    expect(book).toContain('title: { en: "{record_name} closed", tr: "{record_name} kapandı" }');
    expect(book).toContain('shelf: { type: text, label: { en: Shelf, tr: Raf } }');
    expect(readFileSync(join(dir, 'views/book.yaml'), 'utf8')).toContain(
      'footer: { en: Thanks, tr: "Sağ olun, iyi okumalar" }',
    );
    expect((await run(['check', dir])).stdout).toMatch(/; 2 warnings$/);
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

/** A lift service whose names have no label: the words a translator has to see (faz-37/01). */
const LIFTS = fileURLToPath(new URL('../fixtures/lifts', import.meta.url));
const WORDS: Record<string, string> = {
  Technician: 'Teknisyen',
  Office: 'Ofis',
  Lifts: 'Asansörler',
  'Motor Current': 'Motor akımı',
  Building: 'Bina',
  Name: 'Ad',
  City: 'Şehir',
  Inspected: 'Denetlendi',
  Lift: 'Asansör',
  Code: 'Kod',
  'Max Current': 'En yüksek akım',
  Call: 'Çağrı',
  Problem: 'Arıza',
  'Say more': 'Biraz daha yazın',
  Cost: 'Maliyet',
  Status: 'Durum',
  Reported: 'Bildirildi',
  Planned: 'Planlandı',
  'Needs Part': 'Parça bekliyor',
  Fixed: 'Onarıldı',
  Parts: 'Parçalar',
  Part: 'Parça',
  Size: 'Boy',
  Small: 'Küçük',
  Large: 'Büyük',
  Plan: 'Planla',
  'Need Part': 'Parça iste',
  Fix: 'Onar',
  'What happened': 'Ne oldu',
  Bill: 'Fatura',
  'Open Calls': 'Açık çağrılar',
  'Cost By Lift': 'Asansöre göre maliyet',
  Home: 'Ana sayfa',
  'What waits today': 'Bugün bekleyenler',
  Papers: 'Belgeler',
  Work: 'İş',
  'What to do first': 'Önce yapılacaklar',
};

describe('names the app makes itself (D-359)', () => {
  it('are Turkish on every screen after one export and import', async () => {
    cpSync(LIFTS, dir, { recursive: true, force: true });
    rmSync(join(dir, 'objects/book.yaml'));
    rmSync(join(dir, 'views/book.yaml'));
    expect((await run(['check', dir])).stdout).toMatch(
      /app\.yaml:4 IN002 \d+ names have no label, so none in 'tr': \d+ in objects\/call\.yaml, /,
    );
    const out = (await run(['i18n', 'export', dir, '--lang', 'tr', '--missing'])).stdout;
    const rows = out
      .split('\n')
      .slice(1)
      .map((r) => r.split(','));
    expect(new Set(rows.map((r) => r[1]))).toEqual(new Set(Object.keys(WORDS)));
    const file = csv(...rows.map(([key, source]) => `${key},${source},${WORDS[source!]}`));
    expect((await run(['i18n', 'import', dir, file, '--lang', 'tr'])).stdout).toMatch(
      new RegExp(`wrote ${rows.length} text\\(s\\) in 6 file\\(s\\); 0 still missing$`),
    );
    expect((await run(['check', dir])).stdout).toMatch(/^ok lifts: [^;]*$/);
    // The files stay as somebody would write them.
    const call = readFileSync(join(dir, 'objects/call.yaml'), 'utf8');
    expect(call).toContain('cost: { type: money, label: { en: Cost, tr: Maliyet } }');
    expect(call).toContain('{ value: needs_part, label: { en: Needs Part, tr: Parça bekliyor } }');

    const english = new RegExp(`(?<![\\p{L}_])(${Object.keys(WORDS).join('|')})(?![\\p{L}_])`, 'u');
    expect((await run(['render', '--text', dir, '/call'])).stdout).toMatch(english);
    const screens = ['/', '/call', '/call/new', '/call/@1', '/call/views/open_calls', '/lift/@1'];
    for (const at of [...screens, '/building/new', '/call/views/cost_by_lift', '/p/home']) {
      const r = await run(['render', '--text', dir, at, '--lang', 'tr']);
      expect(r.code, `${at}: ${r.stderr}`).toBe(0);
      expect(r.stdout.match(english)?.[0], `${at}\n${r.stdout}`).toBeUndefined();
      if (at === '/call/@1') expect(r.stdout).toMatch(/transitions: Planla \[plan\] -> Planlandı/);
    }
  }, 60_000);
});
