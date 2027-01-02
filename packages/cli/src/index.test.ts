// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CODES, FIELD_TYPES } from '@specdesk/spec';
import { allCodes, DEFAULT_LIMIT, run } from './index.js';

// Relative to the working directory, as a user would type it (keeps paths short).
const FIXTURES = relative(
  process.cwd(),
  fileURLToPath(new URL('../../spec/fixtures', import.meta.url)),
);
const DIAG_LINE = /^\S+:\d+ SD\d{3} \S/;

describe('specdesk cli basics', () => {
  it('prints the version', async () => {
    expect(await run(['--version'])).toEqual({ code: 0, stdout: '0.3.1', stderr: '' });
  });

  it('says how a command is written with --help', async () => {
    const help = async (...a: string[]) => {
      const r = await run([...a, '--help']);
      expect(r.code).toBe(0);
      return r.stdout.split('\n')[0];
    };
    expect(await help('scaffold', 'app')).toMatch(/^usage: specdesk scaffold app/);
    expect(await help('data', 'import', 'x')).toMatch(/^usage: specdesk data/);
    expect(await help('check')).toBe('usage: specdesk <command>');
  });

  it('rejects unknown commands with a hint', async () => {
    const r = await run(['chek']);
    expect(r.code).toBe(2);
    expect(r.stderr).toBe("cli unknown command 'chek'\n  hint: did you mean 'check'?");
  });
});

describe('specdesk check', () => {
  it('accepts the reference app examples/purchasing', async () => {
    const dir = relative(
      process.cwd(),
      fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)),
    );
    const r = await run(['check', dir]);
    expect(r.stdout).toMatch(/^ok purchasing: 5 objects, \d+ fields, 16 views, 4 pages$/);
    expect(r.code).toBe(0);
  });

  it('prints one summary line for a valid app', async () => {
    const r = await run(['check', join(FIXTURES, 'valid')]);
    expect(r).toEqual({ code: 0, stdout: 'ok purchasing: 2 objects, 14 fields', stderr: '' });
  });

  it('lists positioned diagnostics and a summary for an invalid app', async () => {
    const r = await run(['check', join(FIXTURES, 'values')]);
    expect(r.code).toBe(1);
    const lines = r.stdout.split('\n');
    expect(lines.at(-1)).toBe('16 errors in 3 files');
    const diagLines = lines.filter((l) => !l.startsWith('  hint: ')).slice(0, -1);
    expect(diagLines).toHaveLength(16);
    for (const l of diagLines) expect(l).toMatch(DIAG_LINE);
  });

  it('keeps the output small (token budget)', async () => {
    const r = await run(['check', join(FIXTURES, 'values')]);
    // 16 errors, each one diagnostic line plus one hint line.
    expect(r.stdout.length).toBeLessThan(16 * 150);
    // Without the file path, no line is longer than 100 characters.
    for (const l of r.stdout.split('\n')) {
      expect(l.replace(/^\S+:\d+ /, '').length).toBeLessThanOrEqual(100);
    }
  });

  it('cuts long output unless --all is given', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'specdesk-cli-'));
    mkdirSync(join(dir, 'objects'));
    writeFileSync(join(dir, 'app.yaml'), 'app: many\n');
    const fields = Array.from({ length: 30 }, (_, i) => `  f${i}: strng`).join('\n');
    writeFileSync(join(dir, 'objects', 'thing.yaml'), `object: thing\nfields:\n${fields}\n`);

    const short = await run(['check', dir]);
    expect(short.stdout.split('\n').slice(-2)).toEqual([
      `... ${30 - DEFAULT_LIMIT} more (use --all)`,
      '30 errors in 1 file',
    ]);
    const all = await run(['check', dir, '--all']);
    expect(all.stdout.split('\n').filter((l) => DIAG_LINE.test(l))).toHaveLength(30);
  });

  it('emits JSON with --json', async () => {
    const r = await run(['check', join(FIXTURES, 'references'), '--json']);
    expect(r.code).toBe(1);
    const out = JSON.parse(r.stdout) as {
      ok: boolean;
      summary: string;
      diagnostics: { code: string; line: number; hint: string }[];
    };
    expect(out.ok).toBe(false);
    expect(out.diagnostics[0]).toMatchObject({
      file: expect.stringMatching(/client\.yaml$/),
      line: 1,
      code: 'SD038',
    });
    expect(out.diagnostics.every((d) => d.hint.length > 0)).toBe(true);
  });

  it('rejects bad arguments', async () => {
    expect((await run(['check'])).code).toBe(2);
    expect((await run(['check', 'a', '--yaml'])).stderr).toMatch(/unknown option '--yaml'/);
  });
});

describe('specdesk explain', () => {
  it('lists every code with no argument', async () => {
    const r = await run(['explain']);
    expect(r.stdout.split('\n')).toHaveLength(allCodes().size);
    expect(allCodes().size).toBeGreaterThan(Object.keys(CODES).length);
  });

  it('explains one code, case-insensitive', async () => {
    const r = await run(['explain', 'sd030']);
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/^SD030 link target not found\n[\s\S]+\nfix: /);
  });

  it('suggests a close code for an unknown one', async () => {
    const r = await run(['explain', 'SD31']);
    expect(r.code).toBe(2);
    expect(r.stderr).toMatch(/did you mean 'SD0\d+'\?|explain/);
  });

  it('has an explanation for every code', () => {
    for (const c of Object.values(CODES)) expect(c.explain.length).toBeGreaterThan(20);
  });
});

describe('hooks that ask the machine (HK003)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'specdesk-hk-'));
  mkdirSync(join(dir, 'objects'));
  mkdirSync(join(dir, 'hooks'));
  writeFileSync(join(dir, 'app.yaml'), 'app: hk\nroles: [boss]\n');
  writeFileSync(
    join(dir, 'objects/doc.yaml'),
    'object: doc\nfields: { at: datetime }\nhooks: { before_save: stamp }\npermissions: { boss: all }\n',
  );
  const check = async (line: string, ...opts: string[]) => {
    writeFileSync(join(dir, 'hooks/doc.ts'), `export function stamp(ctx, doc) {\n  ${line}\n}\n`);
    return run(['check', dir, ...opts]);
  };

  it('are refused with their place and what to use', async () => {
    const r = await check('doc.at = new Date(Date.now());');
    expect(r.code).toBe(1);
    expect(r.stdout).toMatch(/hooks\/doc\.ts:2 HK003 Date\.now asks the machine/);
    expect(r.stdout).toContain('hint: use ctx.now');
  });

  it('pass with ctx.now, in a comment and with a reason that --json lists', async () => {
    expect((await check('doc.at = ctx.now; // not Date.now()')).code).toBe(0);
    const line = 'doc.at = new Date(Date.now()); // allow HK003: a clock on the wall';
    expect((await check(line)).stdout).toBe('ok hk: 1 objects, 1 fields');
    const out = JSON.parse((await check(line, '--json')).stdout) as { allowed: object[] };
    expect(out.allowed).toMatchObject([
      { line: 2, what: 'Date.now', reason: 'a clock on the wall' },
    ]);
  });
});

describe('specdesk schema', () => {
  it('describes every field type within a small budget', async () => {
    const r = await run(['schema']);
    expect(r.code).toBe(0);
    for (const t of FIELD_TYPES) expect(r.stdout).toContain(`\n  ${t}`);
    // 2300 → 2450 for the theme line (faz-12/01), → 2500 for search and q= (faz-16/01a),
    // → 2590 for $user, $now and {field} in filters (faz-17/04a).
    // → 2660 for the field permissions read and write (faz-17/04b2).
    // → 2900 for tone, icon, sample and logo_dark (faz-18/02c).
    // → 2980 for app icon and offline (faz-18/04, 05).
    // → 3040 for multiselect and has (faz-20/04).
    // → 3060 for the sidebar of the theme (faz-21/01b).
    // → 3160 for keep_deleted and after_restore (faz-21/02a).
    // → 3340 for forms (faz-21/04a) → 3370 for their labels (04d) → 3460 for timezone (faz-22/01a) → 3740 for currencies (23/02a) → 3920 for repeat, rates and hidden rows (23/06) → 4130 for reminders (24/02).
    // → 4430 for keep (26/04) → 4660 for emails (28/01) → 4740 for its dates and route (28/01b) → 4790 for links (28/02a) → 5075 for counts (28/02b) → 5180 for lists on forms (28/03) → 5420 for checks (29/01a) → 5540 for copies that follow (29/02) → 5760 for patterns and fields unique together (31/05).
    // The 5865 before held: +20 this month by name (37/07), +45 first days of periods in a filter (37/04), +35 paper of the app (37/02).
    expect(r.stdout.length).toBeLessThan(6605); // +85 percent (47/02e), +49 refetch (45/02a), +70 belongs (45/01a), +45 copy (42/04a), +55 minutes, months, up and down (42/01), +120 defaults that are worked out (40/02a), +45 weekday, month, year (40/01a), +123 rules about other records (40/01b)
    // +78 names of roles (39/02b), +37 days in expressions (39/05)
  });

  it('describes the view language on request', async () => {
    const r = await run(['schema', 'views']);
    expect(r.code).toBe(0);
    for (const t of ['list', 'form', 'kanban', 'calendar', 'master_detail', 'dashboard'])
      expect(r.stdout).toContain(t);
    expect(r.stdout.length).toBeLessThan(5480); // +36 columns of a day (42/04c), +5 this month by name (37/07), +60 page filters over links and by text, first days of periods (37/04), +61 text and lines to sign of a report (37/02), +50 roles of a view (35/05), +20 peers on charts (35/04), +31 edits (32/07), +120 funnel and scatter (32/06b), +95 heat, weekday and hour (32/06a), +110 labels (32/05), +40 draft (32/04), +200 what needs attention (32/03), +85 cards (32/02), +90 counts above a list and on a page (32/01), +40 stack (31/06a), +40 totals of a list (31/04), +230 marks (30/06), compare or before (30/07), +100 the same in reports (30/05b), +115 running and before (30/05a), +30 a group across (30/04), +210 filters of a page (30/02a), +180 lists in groups, links on forms (29/03c), +180 names over links everywhere (29/03b), +40 links in reports and prints (29/03a), +145 sending and sections of a print (25/05a, 25/06), +35 organisation in a print (25/04), +90 gantt (22/05), +90 tree (22/04), +30 better (21/01d), +30 has (20/04), +20 roles of menu and pages (20/03), +10 icon (18/02c), +250 page layout (12/02), +150 data blocks (12/03a), +150 pictures (12/03b), +100 record (12/03c), +130 components (12/04a), +50 widgets (12/04b), -50 compacted (12/06), +50 q= (16/01a), +70 dynamic values and match (17/04a), +50 hidden and home (17/04c1), +40 share (18/01)
  });

  it('describes signals on request (faz-33/01)', async () => {
    const r = await run(['schema', 'signals']);
    expect(r.code).toBe(0);
    for (const k of ['type*', 'stale_after', 'every', 'of: <object>', 'write'])
      expect(r.stdout).toContain(k);
    expect(r.stdout.length).toBeLessThan(1745); // +100 limits of the record, decimals, choices (35/01), +130 sending and pages (33/02, 33/04a), +150 marks and samples (33/07), +130 alerts (34/06)
  });

  it('describes what a hook can call', async () => {
    const r = await run(['schema', 'hooks']);
    expect(r.code).toBe(0);
    for (const k of [
      'ctx.records',
      'list(object, {filter:',
      '{rows, total}',
      'version',
      'ctx.fail',
    ])
      expect(r.stdout).toContain(k);
    expect(r.stdout.length).toBeLessThan(3180); // +130 steps of a workflow (43/01), +125 days of a hook (42/01), +15 names told by check (39/01), +11 texts by language (39/02a), +15 titles by language (38/05a), +160 typed hooks (38/03), +155 what a hook does not ask the machine (38/02), +120 what needs no hook (23/06), +30 copies that follow (29/02)
  });

  it('describes the routes of an app on request', async () => {
    const r = await run(['schema', 'routes']);
    for (const k of ['method*', 'roles*', 'takes', 'RouteContext<Objects>', 'ctx.fullAccess'])
      expect(r.stdout).toContain(k);
    expect(r.stdout.length).toBeLessThan(2500);
  });

  it('describes the workflow language on request', async () => {
    const r = await run(['schema', 'workflow']);
    expect(r.code).toBe(0);
    for (const k of ['transitions*', 'from*', 'to*', 'roles', 'require', 'set', '$user', 'now()'])
      expect(r.stdout).toContain(k);
    expect(r.stdout.length).toBeLessThan(2220); // +45 what waits in My work (47/02d), +15 titles by language (38/05a), +150 two pairs of eyes (32/04), +80 send (25/06), +50 emails (28/01)
  });
});
