// SPDX-License-Identifier: AGPL-3.0-or-later
/** HK003: a hook asks the platform, not the machine (faz-38/02). */
import { describe, expect, it } from 'vitest';
import { checkHookCode } from './hook-check.js';
import { formatDiagnostic } from './diagnostics.js';

const found = (text: string, file = 'hooks/doc.ts') =>
  checkHookCode(file, text).diagnostics.map(
    (d) => `${d.line}:${d.col} ${d.message.split(' asks')[0]}`,
  );

describe('what a hook asks the machine', () => {
  it('says the place, the code and what to use instead', () => {
    const [d] = checkHookCode(
      'hooks/doc.ts',
      'export function stamp(ctx, doc) {\n  doc.at = Date.now();\n}\n',
    ).diagnostics;
    expect(formatDiagnostic(d!)).toBe(
      "hooks/doc.ts:2 HK003 Date.now asks the machine, not the platform\n  hint: use ctx.now (a Date) or ctx.today ('YYYY-MM-DD')",
    );
  });

  it.each([
    ['new Date()', 'new Date()'],
    ['new Date( )', 'new Date( )'],
    ['+new Date', 'new Date'],
    ['Date()', 'Date()'],
    ['globalThis.Date.now()', 'Date.now'],
    ['performance.now()', 'performance.now'],
    ['Math.random()', 'Math.random'],
    ['Math\n.random()', 'Math .random'],
    ['crypto.randomUUID()', 'crypto.randomUUID'],
    ['await fetch(url)', 'fetch'],
    ['globalThis.fetch(url)', 'fetch'],
    ['process.env.HOME', 'process.env'],
    ["await import('node:fs/promises')", "'node:fs/promises'"],
    ['require("https")', "'https'"],
    ['`it is ${new Date()} now`', 'new Date()'],
    ['`${`${a}`}${Date.now()}`', 'Date.now'],
    ['a / 2 + Date.now() / 3', 'Date.now'],
    ["x['a//b'] + Date.now()", 'Date.now'],
    ["/[/]'/.test(x) && Date.now()", 'Date.now'],
  ])('finds %s', (code, what) => {
    expect(found(`const v = ${code};`).map((x) => x.replace(/^\S+ /, ''))).toEqual([what]);
  });

  it.each([
    'new Date(doc.at)',
    'new Date(ctx.now)',
    'ctx.now.getTime()',
    'new Dates()',
    'Date.UTC(2026, 1, 1)',
    'Math.round(x)',
    'doc.fetch(x)',
    'prefetch(x)',
    'my.process.env',
    '1 // Date.now()',
    '1 /* new Date() */',
    "'Date.now()'",
    '"it\'s Date.now()"',
    '`new Date()`',
    '`a \\` Date.now() ${x} Math.random()`',
    '/Date.now()/.test(x)',
    "import('./_shared.ts')",
    "'node:fs'",
  ])('lets %s pass', (code) => {
    expect(found(`const v = ${code};`)).toEqual([]);
  });

  it('finds modules of the machine that are imported, not types of them', () => {
    expect(
      found(
        [
          "import { readFileSync } from 'node:fs';",
          "import type { Stats } from 'node:fs';",
          "import { basename } from 'node:path'",
          "import 'node:net'",
          "import { a,\n  b } from './_shared.ts';",
          "export { get } from 'http';",
        ].join('\n'),
      ),
    ).toEqual(["1:31 'node:fs'", "4:9 'node:net'", "7:22 'http'"]);
  });

  it('tells types apart without semicolons, and in time', () => {
    const file = "import type a from 'fs'\nimport { type b, important } from 'fs'\n";
    expect(found(file)).toEqual(["2:36 'fs'"]);
    const long = "import type a from 'fs'\nx.Date.now()\n".repeat(8000);
    const from = performance.now();
    expect(found(long)).toEqual([]);
    expect(performance.now() - from).toBeLessThan(1500);
  });

  it('lets a job ask other programs, but not the clock or chance', () => {
    const text =
      "import { get } from 'node:https';\nfetch(process.env.X);\nDate.now() + Math.random();\n";
    expect(found(text, 'app/hooks/_jobs.ts')).toEqual(['3:1 Date.now', '3:14 Math.random']);
    expect(found(text)).toHaveLength(5);
  });

  it('lets a line pass that says why, on it or before it', () => {
    const r = checkHookCode(
      'hooks/doc.ts',
      [
        'const a = Date.now(); // allow HK003: measures only itself',
        '// allow HK003: the rate of the day',
        'const b = await fetch(url);',
        'const c = Date.now(); // allow HK003',
        'const d = Date.now();',
        "const e = Date.now() + '// allow HK003: no';",
      ].join('\n'),
    );
    expect(r.allowed).toEqual([
      { file: 'hooks/doc.ts', line: 1, what: 'Date.now', reason: 'measures only itself' },
      { file: 'hooks/doc.ts', line: 3, what: 'fetch', reason: 'the rate of the day' },
    ]);
    expect(r.diagnostics.map((d) => d.line)).toEqual([4, 5, 6]);
    expect(r.diagnostics[0]!.hint).toMatch(/say why/);
  });

  it('takes time in line with the length of a file', () => {
    const start = performance.now();
    for (const x of ['`${', '/', "'", 'import type ', 'new Date ', '// allow HK003 ', 'from ', ' '])
      found(x.repeat(200_000 / x.length));
    expect(performance.now() - start).toBeLessThan(4000);
  });
});
