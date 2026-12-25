// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The first-app tutorial as a test (faz-9/08c): every bash block of docs/site/first-app.md
 * runs in order in an empty folder, a `text` block right after a command is its expected
 * output ("..." ends a prefix), a `csv` block is the file named before it, the `ts` block fills in the hook, and `serve` must answer.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../../..');
const BIN = join(ROOT, 'packages/cli/bin/specdesk.js');
const DOC = join(ROOT, 'docs/site/first-app.md');
const PORT = 3417;

interface Block {
  lang: string;
  body: string;
  /** Only blank lines between this block and the one before it. */
  adjacent: boolean;
  /** The file named last in the text before a `csv` block, which holds its rows. */
  file?: string | undefined;
}

function blocks(md: string): Block[] {
  const out: Block[] = [];
  const re = /```(\w*)\n([\s\S]*?)```/g;
  let last = 0;
  for (let m = re.exec(md); m; m = re.exec(md)) {
    const before = md.slice(last, m.index);
    const file = [...before.matchAll(/`(\w+\.csv)`/g)].at(-1)?.[1];
    out.push({ lang: m[1]!, body: m[2]!, adjacent: before.trim() === '', file });
    last = m.index + m[0].length;
  }
  return out;
}

/** Splits a shell line into words, keeping double-quoted parts together. */
const words = (line: string) =>
  [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]!).slice(1);

describe('docs/site/first-app.md', () => {
  it('runs as written', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'specdesk-tutorial-'));
    const env = { ...process.env, SPECDESK_PASSWORD: 'tutorial-password' };
    const list = blocks(readFileSync(DOC, 'utf8'));
    let lastOut = '';
    let ran = 0;
    for (const [i, b] of list.entries()) {
      if (b.lang === 'bash') {
        for (const line of b.body.split('\n').filter((l) => l.startsWith('specdesk '))) {
          const args = words(line);
          if (args[0] === 'serve') {
            await serveAnswers(dir, [...args, '--port', String(PORT)], env);
            ran++;
            continue;
          }
          const r = spawnSync('node', [BIN, ...args], { cwd: dir, env, encoding: 'utf8' });
          expect(r.status, `${line}\n${r.stderr}`).toBe(0);
          lastOut = r.stdout.trim();
          ran++;
        }
      } else if (b.lang === 'text' && b.adjacent && list[i - 1]?.lang === 'bash') {
        const want = b.body.trimEnd().split('\n');
        const cut = want.indexOf('...');
        const got = lastOut.split('\n');
        expect(cut < 0 ? got : got.slice(0, cut)).toEqual(cut < 0 ? want : want.slice(0, cut));
      } else if (b.lang === 'csv') {
        writeFileSync(join(dir, b.file!), b.body);
      } else if (b.lang === 'ts') {
        writeFileSync(join(dir, 'library/hooks/loan.ts'), b.body);
        const r = spawnSync('node', [BIN, 'check', 'library'], { cwd: dir, encoding: 'utf8' });
        expect(r.stdout.trim()).toMatch(/^ok library:/);
      }
    }
    expect(ran).toBeGreaterThanOrEqual(8);
  }, 120_000);
});

/** Starts `serve`, waits for /_health, signs in with the init password, then stops it. */
async function serveAnswers(cwd: string, args: string[], env: NodeJS.ProcessEnv) {
  const p = spawn('node', [BIN, ...args], { cwd, env, stdio: 'ignore' });
  try {
    const base = `http://127.0.0.1:${PORT}/api/v1`;
    for (let i = 0; ; i++) {
      try {
        if ((await fetch(`${base}/_health`)).ok) break;
      } catch {
        // not up yet
      }
      if (i > 150) throw new Error('serve did not start');
      await new Promise((r) => setTimeout(r, 200));
    }
    const login = await fetch(`${base}/_auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'you@example.com', password: 'tutorial-password' }),
    });
    expect(login.status).toBe(200);
  } finally {
    p.kill('SIGTERM');
  }
}
