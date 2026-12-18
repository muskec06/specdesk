// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync, readdirSync } from 'node:fs';
import { PLATFORM_SCHEMA_VERSION } from '@specdesk/core';
import { describe, expect, it } from 'vitest';
import { SETTINGS } from './config.js';
import { version } from './index.js';

const root = new URL('../../../', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), 'utf8');
const changelog = read('CHANGELOG.md');

// The release notes and version numbers agree (faz-14/01).
describe('release', () => {
  it('gives every package, the image and the changelog one version', () => {
    const v = version();
    for (const dir of readdirSync(new URL('packages/', root))) {
      const pkg = JSON.parse(read(`packages/${dir}/package.json`)) as { version: string };
      expect(`${dir} ${pkg.version}`).toBe(`${dir} ${v}`);
    }
    expect(read('Dockerfile')).toContain(`ARG VERSION=${v}\n`);
    expect(changelog).toMatch(new RegExp(`^## ${v.replace(/\./g, '\\.')} — `, 'm'));
  });

  it('lists every platform schema version and every setting in the changelog', () => {
    const rows = [...changelog.matchAll(/^\| (\d+) \| .+ \|$/gm)].map((m) => Number(m[1]));
    expect(rows).toEqual(Array.from({ length: PLATFORM_SCHEMA_VERSION }, (_, i) => i + 1));
    const missing = SETTINGS.map((s) => s.env).filter((env) => !changelog.includes(`\`${env}\``));
    expect(missing).toEqual([]);
  });
});
