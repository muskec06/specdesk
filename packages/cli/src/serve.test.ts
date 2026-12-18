// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPgliteDb, ensurePlatformSchema, sql } from '@specdesk/core';
import { describe, expect, it } from 'vitest';
import { run } from './index.js';
import { serveCommand } from './serve.js';

const EXAMPLE = relative(
  process.cwd(),
  fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)),
);

describe('specdesk serve', () => {
  it('refuses an unmigrated database, then serves with --migrate', async () => {
    const data = join(mkdtempSync(join(tmpdir(), 'specdesk-serve-')), 'pg');
    const behind = await serveCommand([EXAMPLE, '--pglite', data, '--port', '0']);
    expect(behind.close).toBeUndefined();
    expect(behind.result.code).toBe(1);
    expect(behind.result.stdout.split('\n').at(-1)).toBe(
      'database is behind the spec; run specdesk db apply or pass --migrate',
    );

    const s = await serveCommand([EXAMPLE, '--pglite', data, '--port', '0', '--migrate']);
    try {
      expect(s.result.code).toBe(0);
      const lines = s.result.stdout.split('\n');
      const [first, second] = lines;
      // The app's component views are bundled when the UI is built (faz-12/04c).
      const third = lines.find((l) => !l.startsWith('components: ') && l !== first && l !== second);
      expect(first).toMatch(
        /^serving purchasing \(5 objects\) on http:\/\/127\.0\.0\.1:\d+\/api\/v1$/,
      );
      expect(second).toBe('8 change(s) applied');
      expect(third).toMatch(/^(UI on http|no UI)/);
      const base = first!.split(' on ')[1]!;
      if (third!.startsWith('UI on')) {
        expect(lines).toContain('components: 2 view(s)');
        const js = await fetch(`${base.replace('/api/v1', '')}/_app-components/components.js`);
        expect(js.status).toBe(200);
      }
      const r = await fetch(`${base}/item`);
      expect(r.status).toBe(401);
      expect(await r.json()).toMatchObject({ errors: [{ code: 'AU001' }] });
    } finally {
      await s.close?.();
    }
  }, 30_000);

  it('prints the OpenAPI document', async () => {
    const r = await run(['openapi', EXAMPLE]);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ openapi: '3.1.0' });
    expect((await run(['openapi'])).stderr).toMatch(/^cli openapi needs one app directory/);
  });

  it('refuses a database written by a newer specdesk (D-120)', async () => {
    const data = join(mkdtempSync(join(tmpdir(), 'specdesk-serve-')), 'pg');
    const db = await createPgliteDb(data);
    await ensurePlatformSchema(db);
    await db.query(sql`UPDATE sd_core.meta SET value = '99' WHERE key = 'platform_schema'`);
    await db.close();
    const s = await serveCommand([EXAMPLE, '--pglite', data, '--port', '0', '--migrate'], {});
    expect(s.close).toBeUndefined();
    expect(s.result.code).toBe(1);
    expect(s.result.stdout).toMatch(
      /^database:sd_core\.meta PL010 platform schema 99 is newer than this specdesk \(\d+\)\n {2}hint: /,
    );
  }, 30_000);

  it('checks its arguments', async () => {
    expect((await run(['serve'])).stderr).toMatch(/^cli serve needs one app directory/);
    expect((await run(['serve', EXAMPLE, '--port', 'x', '--pglite', 'p'])).stderr).toMatch(
      /^cli invalid port 'x'/,
    );
    expect((await serveCommand([EXAMPLE], {})).result.stderr).toMatch(/^cli no database/);
  });
});
