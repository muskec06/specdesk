// SPDX-License-Identifier: AGPL-3.0-or-later
/** HK005: a hook that names what the app does not have (faz-39/01). */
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
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { run } from './index.js';

const APP = join(import.meta.dirname, '../../evals/apps/tools-start');
const REPO = join(import.meta.dirname, '../../..');
const root = mkdtempSync(join(tmpdir(), 'sd-hook-names-'));
let dir = '';
let n = 0;
beforeEach(() => {
  dir = join(root, `a${n++}`);
  cpSync(APP, dir, { recursive: true });
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const PLAIN = "import type { HookContext, HookDoc } from '@specdesk/core';\n";
const hook = (body: string, head = PLAIN, args = 'ctx: HookContext, doc: HookDoc') =>
  `${head}export async function f(${args}): Promise<void> {\n${body}\n}\n`;
/** `<line> <message>[ (hint)]` of each warning. */
async function told(text: string, file = 'loan.ts', code = 'HK005'): Promise<string[]> {
  mkdirSync(join(dir, 'hooks'), { recursive: true });
  writeFileSync(join(dir, 'hooks', file), text);
  const r = await run(['check', dir, '--json']);
  const out = JSON.parse(r.stdout) as {
    ok: boolean;
    warnings?: { line: number; code: string; message: string; hint: string }[];
  };
  expect(out.ok).toBe(true);
  return (out.warnings ?? [])
    .filter((w) => w.code === code)
    .map((w) => `${w.line} ${w.message}${w.hint.startsWith('did') ? ` (${w.hint})` : ''}`);
}

describe('names in hooks', () => {
  it('tells fields, objects and options the app does not have, without types in the hook', async () => {
    expect(
      await told(
        hook(`  if (!doc['custmer']) ctx.fail('custmer', 'XX001', 'x');
  if (doc.status === 'lentt') return;
  await ctx.records.get('toool', String(doc.tool));
  const t = await ctx.records.get('tool', String(doc.tool));
  doc.due = t.max_day;
  const { rows } = await ctx.records.list('loan', {
    filter: { status: 'len' },
    where: [{ field: 'du', op: 'lt', value: ctx.today }],
    sort: { field: 'feee' },
  });
  await ctx.records.update('loan', rows[0].id, { statu: 'x' });
  await ctx.records.insert('customer', { name: 'x', nam: 2 });
  switch (doc.status) { case 'gone': break; }
  await ctx.records.transition('loan', rows[0].id, 'lendd');
  await ctx.records.transition('customer', rows[0].id, 'lend');`),
      ),
    ).toEqual([
      "3 'custmer' is not a field of loan (did you mean 'customer'?)",
      "3 'custmer' is not a field of loan (did you mean 'customer'?)",
      "4 'lentt' is not one of reserved, lent, returned (did you mean 'lent'?)",
      "5 'toool' is not an object of the app (did you mean 'tool'?)",
      "7 'max_day' is not a field of tool (did you mean 'max_days'?)",
      "9 'len' is not one of reserved, lent, returned (did you mean 'lent'?)",
      expect.stringMatching(/^10 'du' is not one of .* \(did you mean 'due'\?\)$/),
      expect.stringMatching(/^11 'feee' is not one of .* \(did you mean 'fee'\?\)$/),
      "13 'statu' is not a field of loan (did you mean 'status'?)",
      "14 'nam' is not a field of customer (did you mean 'name'?)",
      "15 'gone' is not one of reserved, lent, returned",
      expect.stringMatching(/^16 'lendd' is not one of .* \(did you mean 'lend'\?\)$/),
      "17 'lend' is not a step: the object has no workflow",
    ]);
  });

  it('lets a loose hook be loose: only names count', async () => {
    expect(
      await told(
        hook(
          `  const t = await ctx.records.get('tool', doc.tool);
  doc.fee = t.day_price * 2;
  for (const k of ['due', 'fee']) doc[k] = null;
  const seen: Record<string, unknown> = { ...doc };
  seen.anything = createHash('sha1').update(process.version);
  other(ctx, doc);`,
          `${PLAIN}import { createHash } from 'node:crypto';\nimport { other } from './_shared.ts';\n`,
        ),
      ),
    ).toEqual([]);
  });

  it('reads a typed hook as typed code, with the types of the spec, not of a file behind it', async () => {
    const file = join(dir, 'hooks/_types.d.ts');
    rmSync(file);
    const typed = hook(
      `  const t = await ctx.records.get('tool', doc.tool);
  doc.fee = 12;
  doc.due = t.day_price;`,
      `${PLAIN}import type { Objects } from './_types.d.ts';\n`,
      "ctx: HookContext<Objects, 'loan'>, doc: HookDoc<Objects, 'loan'>",
    );
    expect(await told(typed)).toEqual([
      expect.stringMatching(/^4 Argument of type 'string \| undefined'/),
      expect.stringMatching(/^5 Type 'number' is not assignable to type 'string'/),
      "6 't' is possibly 'undefined'",
    ]);
    expect(existsSync(file)).toBe(false);
  });

  it('knows jobs, and shared files that serve every object', async () => {
    expect(
      await told(
        "import type { JobContext } from '@specdesk/core';\nexport async function f(ctx: JobContext) {\n  await ctx.records.list('loans');\n  await fetch('https://example.com');\n}\n",
        '_jobs.ts',
      ),
    ).toEqual(["3 'loans' is not an object of the app (did you mean 'loan'?)"]);
    writeFileSync(join(dir, 'hooks/_jobs.ts'), '');
    const shared = hook(
      "  doc['whatever'] = 1;\n  ctx.fail('any', 'XX001', 'x');\n  await ctx.records.get('loans', 'x');",
    );
    expect(await told(shared, '_shared.ts')).toEqual([
      "5 'loans' is not an object of the app (did you mean 'loan'?)",
    ]);
  });

  it('tells what a hook says in one language of two', async () => {
    expect(
      await told(
        hook(`  if (doc.fee) ctx.fail('fee', 'XX001', 'no fee yet');
  if (doc.due) ctx.fail('due', 'XX001', { en: 'no', tr: 'olmaz' });
  await ctx.notify({ role: 'desk' }, { en: \`Lent \${doc.id}\` });
  const text = 'worked out';
  await ctx.notify({ role: 'desk' }, text);`),
        'loan.ts',
        'IN001',
      ),
    ).toEqual([
      "3 the text of ctx.fail has no 'tr' text",
      "5 the text of ctx.notify has no 'tr' text",
    ]);
  });

  it('finds nothing in the examples', async () => {
    for (const app of ['purchasing', 'helpdesk']) {
      const r = await run(['check', join(REPO, 'examples', app)]);
      expect(r.stdout).not.toMatch(/HK005|IN001/);
    }
  });

  it('a first hook gets the types, one in an app with hooks of its own does not', async () => {
    rmSync(join(dir, 'hooks'), { recursive: true });
    const add = (name: string) => run(['scaffold', 'hook', dir, 'loan', 'before_save', name]);
    expect((await add('one')).stdout).toContain('hooks/loan.ts, hooks/_types.d.ts');
    expect(readFileSync(join(dir, 'hooks/loan.ts'), 'utf8')).toContain(
      "HookContext<Objects, 'loan'>",
    );
    rmSync(join(dir, 'hooks/_types.d.ts'));
    expect((await add('two')).stdout).not.toContain('_types');
    expect(existsSync(join(dir, 'hooks/_types.d.ts'))).toBe(false);
  });
}, 60_000);
