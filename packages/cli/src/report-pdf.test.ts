// SPDX-License-Identifier: AGPL-3.0-or-later
/** A report on paper (faz-36/05): the numbers of the screen, read back from the PDF. */
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { pdfPageCount, reportPdf, type ReportPaper } from '@specdesk/ui/node';
import { describe, expect, it } from 'vitest';
import { run } from './index.js';

const EXAMPLE = resolve(import.meta.dirname, '../../../examples/purchasing');

/** The lines of text of each page, as written, by the ToUnicode maps of its fonts. */
function pdfPages(pdf: Buffer): string[][] {
  const raw = pdf.toString('latin1');
  const objects = new Map<string, { head: string; body: string }>();
  for (const m of raw.matchAll(/(?:^|\n)(\d+) 0 obj\n/g)) {
    const at = m.index + m[0].length;
    const end = raw.indexOf('endobj', at);
    const s = raw.slice(at, end).indexOf('stream\n');
    const head = s < 0 ? raw.slice(at, end) : raw.slice(at, at + s);
    let body = '';
    if (s >= 0) {
      const bytes = pdf.subarray(at + s + 7, raw.indexOf('\nendstream', at));
      body = (head.includes('FlateDecode') ? inflateSync(bytes) : bytes).toString('latin1');
    }
    objects.set(m[1]!, { head, body });
  }
  const ref = (head: string, key: string) =>
    objects.get(new RegExp(`/${key} (\\d+) 0 R`).exec(head)?.[1] ?? '');
  const letters = (font: string): string[] => {
    const cmap = ref(objects.get(font)!.head, 'ToUnicode')!.body;
    return [...cmap.matchAll(/\[([^\]]*)\]/g)].flatMap((m) =>
      [...m[1]!.matchAll(/<([0-9a-f ]*)>/g)].map((x) =>
        String.fromCharCode(...(x[1]!.match(/[0-9a-f]{4}/g) ?? []).map((h) => parseInt(h, 16))),
      ),
    );
  };
  return [...objects.values()]
    .filter((x) => /\/Type \/Page\b/.test(x.head))
    .map((page) => {
      const fonts = new Map(
        [...ref(page.head, 'Resources')!.head.matchAll(/\/(F\d+) (\d+) 0 R/g)].map((m) => [
          m[1]!,
          letters(m[2]!),
        ]),
      );
      let font: string[] = [];
      return [
        ...ref(page.head, 'Contents')!.body.matchAll(/\/(F\d+) \S+ Tf|\[([^\]]*)\] TJ/g),
      ].flatMap((m) => {
        if (m[1]) {
          font = fonts.get(m[1])!;
          return [];
        }
        const hex = [...m[2]!.matchAll(/<([0-9a-f]*)>/g)].map((x) => x[1]).join('');
        return [(hex.match(/.{4}/g) ?? []).map((h) => font[parseInt(h, 16)]).join('')];
      });
    });
}

describe('specdesk render --pdf of a report', () => {
  it.each([
    ['en', 'Spend by month', 'Filters: Status is not Cancelled', 'Page 1 of 1'],
    ['tr', 'Aylara göre harcama', 'Filtreler: Durum eşit değildir İptal', 'Sayfa 1 / 1'],
  ])('has the numbers of the screen (%s)', async (lang, title, filter, foot) => {
    const out = join(await mkdtemp(join(tmpdir(), 'sd-pdf-')), 'r.pdf');
    const route = '/purchase_order/views/spend_by_month';
    const wrote = await run(['render', EXAMPLE, route, '--pdf', out, '--lang', lang]);
    expect(wrote.stdout).toContain(`: ${title}, 1 page(s), `);
    const text = await run(['render', '--text', EXAMPLE, route, '--lang', lang]);
    const cells = text.stdout
      .split('\n')
      .filter((l) => l.startsWith('|'))
      .flatMap((l) => l.split('|').map((c) => c.trim()))
      .filter(Boolean);
    // Heads, two suppliers and the total.
    expect(cells.length).toBeGreaterThanOrEqual(13);
    const [page] = pdfPages(await readFile(out));
    const from = page!.indexOf(cells[0]!);
    expect(page!.slice(from, from + cells.length)).toEqual(cells);
    expect(page).toEqual(expect.arrayContaining(['Acme Trading Ltd', title, filter, foot]));
  });

  it('is for reports and prints only', async () => {
    const wrong = await run(['render', EXAMPLE, '/item', '--pdf', '/nowhere/x.pdf']);
    expect(wrong.stderr).toMatch(/^cli --pdf needs a print route .*, or a report/);
  });
});

describe('a report to sign (faz-37/02)', () => {
  const app = async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sd-sign-'));
    const files = {
      'app.yaml':
        'app: calls\nroles: [boss]\nlanguages: [en, tr]\npaper: Letter\ncompany: { name: Lift & Co }\n',
      'objects/call.yaml': `object: call
label: { en: Service call, tr: Servis çağrısı }
fields:
  city: { type: select, options: [Ankara, Bursa], label: { en: City, tr: Şehir } }
  lift: { type: select, options: [A1, B2], label: { en: Lift, tr: Asansör } }
  cost: { type: int, sample: [10, 20, 30], label: { en: Cost, tr: Maliyet } }
permissions: { boss: all }
`,
      'views/call.yaml': `object: call
views:
  open: { type: list, columns: [city, lift], label: { en: Open calls, tr: Açık çağrılar } }
  costs:
    type: report
    label: { en: Costs, tr: Giderler }
    group_by: [city, lift]
    measures: [count, 'sum:cost']
    totals: true
    footer: { en: 'Checked at {company.name}.', tr: '{company.name} içinde denetlendi.' }
    sign: [{ en: Prepared by, tr: Hazırlayan }, { en: Approved by, tr: Onaylayan }]
`,
      'views/_app.yaml':
        'pages: { home: { type: dashboard, blocks: [{ list: { object: call, view: open } }, { list: { object: call } }] } }\n',
    };
    for (const [name, text] of Object.entries(files)) {
      await mkdir(dirname(join(dir, name)), { recursive: true });
      await writeFile(join(dir, name), text);
    }
    return dir;
  };

  it('has two lines to sign on the paper of the app, and the subtotals of the text form', async () => {
    const dir = await app();
    const route = '/call/views/costs';
    const text = (await run(['render', '--text', dir, route])).stdout;
    const out = join(dir, 'r.pdf');
    await run(['render', dir, route, '--pdf', out]);
    const pdf = await readFile(out);
    expect(pdf.toString('latin1')).toContain('/MediaBox [0 0 612 792]');
    const page = pdfPages(pdf).at(-1)!;
    expect(page).toEqual(
      expect.arrayContaining(['Checked at Lift & Co.', 'Prepared by', 'Approved by']),
    );
    expect(text).toMatch(/^to sign: Prepared by \| Approved by$/m);
    const sums = [...text.matchAll(/^\| Total: (\S+)([^\n]*)$/gm)];
    expect(sums.map((m) => m[1])).toEqual(['Ankara', 'Bursa']);
    for (const [, city, rest] of sums) {
      const numbers = rest!.split('|').map((c) => c.trim());
      const at = page.indexOf(city!);
      expect(page.slice(at + 1, at + 3)).toEqual(numbers.filter(Boolean));
    }
    const wide = join(dir, 'a4.pdf');
    await run(['render', dir, route, '--pdf', wide, '--paper', 'A4', '--lang', 'tr']);
    const other = await readFile(wide);
    expect(other.toString('latin1')).toContain('/MediaBox [0 0 595.28 841.89]');
    expect(pdfPages(other).at(-1)).toEqual(
      expect.arrayContaining(['Lift & Co içinde denetlendi.', 'Hazırlayan', 'Onaylayan']),
    );
  });

  it('calls a list on a page by the name of its view', async () => {
    const text = (await run(['render', '--text', await app(), '/p/home'])).stdout;
    expect(text.match(/^## .*$/gm)).toEqual(['## Open calls', '## Service call']);
  });
});

const NOW = new Date('2027-01-05T10:00:00Z');
const column = (label: string, align: 'left' | 'right' = 'right') =>
  ({ field: label, label, type: 'text', align }) as const;
const paper = (vm: Partial<ReportPaper['vm']>): ReportPaper => ({
  vm: {
    kind: 'report',
    object: 'x',
    view: 'v',
    title: 'T',
    filter: '',
    columns: [],
    groups: 1,
    rows: [],
    truncated: false,
    totalLabel: 'Total',
    ...vm,
  },
  lang: 'en',
  subject: 'Orders',
  filters: [],
  made: 'now',
  accent: '#3b5bdb',
});

describe('reportPdf', () => {
  const customers = Array.from({ length: 12 }, (_, i) => `Customer ${i + 1}`);
  const grouped = {
    groups: 2,
    columns: [column('Customer', 'left'), column('Month', 'left'), column('Spend')],
    rows: customers.flatMap((c, i) =>
      Array.from({ length: 9 }, (_, m) => ({
        keys: [c, `m${m}`],
        cells: [c, `Month ${m + 1}`, `€${i * 10 + m}.00`],
        values: [i * 10 + m],
        marks: [m > 7 ? { tone: 'danger' as const, bar: 1 } : { bar: m / 9 }],
      })),
    ),
    sections: customers.map((label, i) => ({
      key: label,
      label,
      subtotal: [`€${i}000.00`],
      rows: Array.from({ length: 9 }, (_, m) => i * 9 + m),
    })),
    totals: ['€99,999.00'],
  };

  it('stays quick with names that have no end', async () => {
    const at = performance.now();
    const long = 'x'.repeat(40_000);
    const rows = Array.from({ length: 50 }, (_, i) => ({
      keys: [`${i}${long}`],
      cells: [`${i}${long}`, String(i)],
      values: [i],
    }));
    const pdf = await reportPdf(
      paper({ groups: 1, columns: [column('Name', 'left'), column('Count')], rows }),
    );
    expect(pdfPageCount(pdf)).toBeLessThan(15);
    expect(performance.now() - at).toBeLessThan(10_000);
  });

  it('repeats the headings, and the group that goes on, on every page', async () => {
    const pdf = await reportPdf(paper(grouped), { now: NOW });
    const pages = pdfPages(pdf);
    expect(pages.length).toBe(pdfPageCount(pdf));
    expect(pages.length).toBeGreaterThanOrEqual(3);
    for (const p of pages) expect(p).toContain('Month');
    expect(
      pages
        .slice(1)
        .flat()
        .some((x) => x.endsWith('(continued)')),
    ).toBe(true);
    const all = pages.flat();
    // Every number once, marked ones with their sign, every subtotal and the total.
    for (const r of grouped.rows) {
      const text = (r.marks[0]!.tone ? '!! ' : '') + r.cells[2]!;
      expect(all.filter((x) => x === text)).toHaveLength(1);
    }
    for (const s of grouped.sections) expect(all).toContain(s.subtotal[0]);
    expect(pages.at(-1)).toContain('€99,999.00');
  });

  it('ends with who signs, never alone on a page', async () => {
    const footer = `Seen and approved. ${'All of it counts. '.repeat(30)}The end.`;
    const pages = new Set<number>();
    for (let n = 28; n < 46; n++) {
      const rows = Array.from({ length: n }, (_, i) => ({
        keys: [`${i}`],
        cells: [`Row ${i + 1}`, `${i}`],
        values: [i],
      }));
      const vm = {
        columns: [column('Name', 'left'), column('Count')],
        rows,
        // With a total or without one, the last line goes with them.
        ...(n % 2 ? { totals: ['999'] } : {}),
        sign: ['Prepared by', 'Approved by'],
      };
      const pdf = await reportPdf({ ...paper(vm), footer }, { now: NOW });
      const last = pdfPages(pdf).at(-1)!;
      pages.add(pdfPageCount(pdf));
      expect(last, `${n} rows`).toEqual(
        expect.arrayContaining([n % 2 ? '999' : `Row ${n}`, 'Prepared by', 'Approved by']),
      );
      // The whole text, although it is longer than a name may be.
      expect(last.join(' ')).toContain('The end.');
    }
    expect([...pages]).toEqual([1, 2]);
  });

  const across = (n: number) => {
    const heads = Array.from({ length: n }, (_, i) => ({ label: `M${i + 1}` }));
    const texts = heads.map((_, i) => `€1,234,5${10 + i}.00`);
    return paper({
      columns: [column('Customer', 'left'), ...heads.map((h) => column(h.label))],
      cross: { label: 'Month', heads, measures: ['Spend'] },
      rows: [{ keys: ['a'], cells: ['Ada', ...texts], values: [] }],
    });
  };
  const box = (pdf: Buffer) =>
    /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(pdf.toString('latin1'))!.slice(1).map(Number);

  it('stands upright, goes across the page, or in parts, as wide as it is', async () => {
    const [upright, wide, parts] = await Promise.all(
      [3, 8, 30].map((n) => reportPdf(across(n), { now: NOW })),
    );
    expect(box(upright!)).toEqual([595.28, 841.89]);
    expect(box(wide!)).toEqual([841.89, 595.28]);
    const all = pdfPages(parts!).flat();
    for (const text of across(30).vm.rows[0]!.cells.slice(1))
      expect(all.filter((x) => x === text)).toEqual([text]);
    // The first column stands in each part.
    const heads = all.filter((x) => x.startsWith('Columns '));
    expect(heads.length).toBeGreaterThanOrEqual(3);
    expect(heads[0]).toMatch(/^Columns 1 to \d+ of 30$/);
    expect(all.filter((x) => x === 'Ada')).toHaveLength(heads.length);
    expect(box(await reportPdf(across(3), { now: NOW, paper: 'Letter' }))).toEqual([612, 792]);
  });

  const points = ['A', 'B', 'C'].map((label, i) => ({
    key: label,
    label: `Name ${label}`,
    value: i * 5,
    text: `€${i * 5}`,
  }));
  const axis = (label: string) => ({
    label,
    from: 0,
    to: 10,
    ticks: [0, 10].map((value) => ({ value, text: String(value) })),
  });
  it.each([
    ['bar', {}, ['Name A', 'Name C', '€10']],
    ['donut', {}, ['Name B', '€10']],
    [
      'line',
      {
        lines: ['2027', '2026'],
        points: points.map((p) => ({ ...p, axis: p.key, before: { value: 1, text: '€1' } })),
      },
      ['A', 'C', '€10', '2027', '2026'],
    ],
    [
      'heat',
      {
        heat: { from: 0, to: 9, low: '€0', high: '€9' },
        stack: {
          label: 'Day',
          parts: [
            { id: 'm', label: 'Mon' },
            { id: 't', label: 'Tue' },
          ],
        },
        points: points.map((p) => ({ ...p, parts: [{ value: 9, text: '€9' }, undefined] })),
      },
      ['Mon', 'Tue', 'Name C', '€9', 'Sum  €0'],
    ],
    [
      'funnel',
      { points: points.map((p) => ({ ...p, share: { percent: 40, text: '40%' } })) },
      ['Name A', '↓ 40%', '€5'],
    ],
    [
      'scatter',
      {
        scatter: { x: axis('Days'), y: axis('Worth') },
        points: points.map((p) => ({ ...p, x: { value: 3, text: '3' } })),
      },
      ['↑ Worth', 'Days →', '10'],
    ],
  ] as const)('draws its chart: %s', async (chart, more, says) => {
    const vm = paper({
      columns: [column('Name', 'left'), column('Sum')],
      rows: [{ keys: ['a'], cells: ['row', '1'], values: [1] }],
      chartModel: {
        kind: 'chart',
        span: 4,
        spanMd: 2,
        label: 'T',
        chart,
        groupLabel: 'Name',
        measureLabel: 'Sum',
        points,
        ...(more as object),
      },
    });
    const [page] = pdfPages(await reportPdf(vm, { now: NOW }));
    expect(page).toEqual(expect.arrayContaining([...says, 'row', '1']));
  });

  it('says so when there is nothing, and when it was cut short', async () => {
    expect(pdfPages(await reportPdf(paper({}), { now: NOW })).flat()).toContain('No data');
    const cut = await reportPdf({ ...across(2), vm: { ...across(2).vm, truncated: true } });
    expect(pdfPages(cut).flat().join(' ')).toContain('Only the first 1 groups are shown');
  });
});
