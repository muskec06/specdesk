// SPDX-License-Identifier: AGPL-3.0-or-later
/** Typed hooks (faz-38/03): what the compiler says, and that the types follow the spec. */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { run } from './index.js';

const APP = fileURLToPath(new URL('../../../examples/purchasing', import.meta.url));

/** What tsc says of these files, as if they lay beside the hooks of the purchasing app. */
function compile(files: Record<string, string>): string[] {
  const at = (name: string) => join(APP, 'hooks', name);
  const mine = new Map(Object.entries(files).map(([n, text]) => [at(n), text]));
  const { config } = ts.readConfigFile(at('tsconfig.json'), (f) => ts.sys.readFile(f));
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, join(APP, 'hooks'));
  const host = ts.createCompilerHost(options);
  const { readFile, fileExists, getSourceFile } = host;
  host.readFile = (f) => mine.get(f) ?? readFile(f);
  host.fileExists = (f) => mine.has(f) || fileExists(f);
  host.getSourceFile = (f, o, ...rest) =>
    mine.has(f) ? ts.createSourceFile(f, mine.get(f)!, o) : getSourceFile(f, o, ...rest);
  const program = ts.createProgram([...mine.keys()], { ...options, noEmit: true }, host);
  return ts.getPreEmitDiagnostics(program).map((d) => {
    const line = d.file ? d.file.getLineAndCharacterOfPosition(d.start!).line + 1 : 0;
    return `${line} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`;
  });
}

/** Each line in a before_save hook of an order; the numbers of the lines that do not compile. */
function refused(lines: string[]): number[] {
  const head = `import type { HookContext, HookDoc } from '@specdesk/core';
import type { Objects } from './_types.d.ts';
export async function f(ctx: HookContext<Objects, 'purchase_order'>, doc: HookDoc<Objects, 'purchase_order'>, prev: Objects['purchase_order']) {
`;
  const out = compile({ 'probe.ts': `${head}${lines.map((l) => `{ ${l} }`).join('\n')}\n}\n` });
  return [...new Set(out.map((x) => Number(x.split(' ')[0]) - 4))].sort((a, b) => a - b);
}

describe('a typed hook', () => {
  it('compiles when it says what the spec says', () => {
    expect(
      refused([
        "doc.notes = null; doc.delivery_date = ctx.today; doc.status = 'draft';",
        "if (!doc.supplier) ctx.fail('delivery_date', 'X1', 'no');",
        "if (!doc.supplier) ctx.fail('lines[0].qty', 'X1', 'no');",
        "const s = await ctx.records.get('supplier', prev.supplier); void s?.supplier_name;",
        "const l = await ctx.records.list('item', { filter: { active: true, unit: 'kg' }, where: [{ field: 'last_price', op: 'gt', value: 1 }], sort: { field: 'item_code', dir: 'desc' }, limit: 5 }); void l.rows[0]?.unit;",
        "const o = await ctx.records.insert('purchase_order', { supplier: prev.supplier, lines: [{ item: 'x', qty: '1', price: '2' }] }); await ctx.records.update('purchase_order', o.id, { notes: 'n', version: o.version });",
        "const p = await ctx.records.transition('purchase_order', prev.id, 'submit', { notes: 'n' }); void p.supplier;",
        "if (ctx.attachPdf) await ctx.attachPdf('notes');",
        'for (const l of doc.lines ?? []) l.qty = String(Number(l.qty) + 1);',
        'const n: number = Number(prev.lines[0]!.price) * 2; void n;',
      ]),
    ).toEqual([]);
  }, 60_000);

  it('does not compile with a field, object, option or type the spec does not have', () => {
    const lines = [
      'void doc.delivery;',
      "doc.status = 'sended';",
      "ctx.fail('delivery', 'X1', 'no');",
      "await ctx.records.get('suplier', 'x');",
      "await ctx.records.list('item', { filter: { colour: 'red' } });",
      "await ctx.records.list('item', { filter: { unit: 'miles' } });",
      "await ctx.records.list('item', { sort: { field: 'colour' } });",
      "const l = await ctx.records.list('purchase_order'); void l.rows[0]!.lines;",
      "await ctx.records.insert('item', { colour: 'red' });",
      "await ctx.records.update('item', 'x', { last_price: 12.5 });",
      "await ctx.records.insert('purchase_order', { lines: [{ itm: 'x' }] });",
      "await ctx.records.transition('purchase_order', 'x', 'submitt');",
      // Of another object, and one without a workflow.
      "await ctx.records.transition('purchase_order', 'x', 'reject');",
      "await ctx.records.transition('item', 'x', 'submit');",
      "await ctx.records.transition('purchase_order', 'x', 'submit', { colour: 'red' });",
      // Money is text: two of them do not add up with `+`.
      'const sum: number = prev.lines[0]!.price + prev.lines[1]!.price; void sum;',
      "prev.grand_total = '1';",
      'const id: string = doc.id; void id;',
    ];
    expect(refused(lines)).toEqual(lines.map((_, i) => i));
  }, 60_000);

  it('may still take any name without types', () => {
    const text = readFileSync(join(APP, '../helpdesk/hooks/ticket.ts'), 'utf8');
    const job = `import type { JobContext, HookContext, HookDoc } from '@specdesk/core';
export async function j(ctx: JobContext) { const r = await ctx.records.list('any', { filter: { x: 1 } }); void r.rows[0]?.['y']; }
export function h(ctx: HookContext, doc: HookDoc) { doc['any'] = 1; ctx.fail('any', 'X1', 'no'); }
`;
    expect(compile({ 'ticket.ts': text, 'any.ts': job })).toEqual([]);
  }, 60_000);
});

describe('specdesk types', () => {
  const copy = () => {
    const dir = mkdtempSync(join(tmpdir(), 'specdesk-types-'));
    // The app finds its package beside it, as in the repository.
    const app = join(dir, 'examples/purchasing');
    cpSync(APP, app, { recursive: true, filter: (f) => !/node_modules|dist/.test(f) });
    cpSync(join(APP, '../../packages-apps'), join(dir, 'packages-apps'), { recursive: true });
    return app;
  };

  it('is what the example has, and follows what scaffold writes', async () => {
    const dir = copy();
    const file = join(dir, 'hooks/_types.d.ts');
    expect((await run(['types', dir])).stdout).toMatch(/is up to date$/);
    const r = await run(['scaffold', 'object', dir, 'colour', '--fields', 'name:text!']);
    expect([r.code, r.stdout]).toEqual([0, expect.not.stringContaining('HK004')]);
    const text = readFileSync(file, 'utf8');
    expect(text).toContain('  colour: Colour;');
    expect(text.startsWith('// SPDX-License-Identifier')).toBe(true);

    await run(['scaffold', 'hook', dir, 'supplier', 'after_save', 'tell']);
    expect(readFileSync(join(dir, 'hooks/supplier.ts'), 'utf8')).toMatch(
      /^import type \{ HookContext \}.*\nimport type \{ Objects \} from '.\/_types.d.ts';\n[^]*tell\(ctx: HookContext<Objects, 'supplier'>, doc: Objects\['supplier'\]\)/,
    );
  });

  it('writes none for an app that has none until it is asked to', async () => {
    const dir = copy();
    const file = join(dir, 'hooks/_types.d.ts');
    rmSync(file);
    await run(['scaffold', 'object', dir, 'colour', '--fields', 'name:text!']);
    expect(existsSync(file)).toBe(false);
    expect((await run(['check', dir])).stdout).not.toContain('HK004');
    expect((await run(['types', dir])).stdout).toMatch(/^wrote .*_types\.d\.ts \(6 objects\)/);
    expect((await run(['types'])).code).toBe(2);
  });
});
