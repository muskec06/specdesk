// SPDX-License-Identifier: AGPL-3.0-or-later
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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
    const named = [
      ...read('docs/site/install.md').matchAll(/(?:specdesk:|checkout v)(\d[\d.]*\d)/g),
    ];
    expect(named.map((m) => m[1])).toEqual([v, v]);
    expect(changelog).toMatch(new RegExp(`^## ${v.replace(/\./g, '\\.')} — `, 'm'));
  });

  it('lists every platform schema version and every setting in the changelog', () => {
    const rows = [...changelog.matchAll(/^\| (\d+) \| .+ \|$/gm)].map((m) => Number(m[1]));
    expect(rows).toEqual(Array.from({ length: PLATFORM_SCHEMA_VERSION }, (_, i) => i + 1));
    const missing = SETTINGS.map((s) => s.env).filter((env) => !changelog.includes(`\`${env}\``));
    expect(missing).toEqual([]);
  });

  it('publishes only from a version tag and ships the SBOM in the image (faz-14/05)', () => {
    const wf = read('.github/workflows/release.yml');
    const publish = wf.slice(wf.indexOf('\n  publish:'));
    expect(publish).toContain("if: github.ref_type == 'tag'");
    expect(wf.slice(0, wf.indexOf('\n  publish:'))).not.toMatch(/gh release create|docker push/);
    // No release speaks of an image that is not there.
    expect(publish.indexOf('docker push')).toBeLessThan(publish.indexOf('gh release create'));
    expect(publish).toContain('gh workflow run docs.yml');
    // A fix of an older version becomes neither `latest` nor the docs online.
    expect(publish.match(/= "\$newest" \]; then/g)).toHaveLength(2);
    expect(read('Dockerfile')).toContain('node scripts/sbom.mjs /out/sbom.cdx.json');
  });

  it('says a release in short, with links that work outside the repository (faz-46/05)', () => {
    const repo = 'https://example.test/o/r';
    const script = fileURLToPath(new URL('scripts/release-notes.mjs', root));
    const notes = execFileSync('node', [script, version(), repo], { encoding: 'utf8' });
    expect(notes).not.toMatch(/^Phase \d/m);
    expect(notes.length).toBeLessThan(10_000);
    const links = [...notes.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]!);
    expect(links.length).toBeGreaterThanOrEqual(2);
    for (const link of links) {
      const file = link.split(`${repo}/blob/v${version()}/`)[1]?.split('#')[0];
      expect([link, file !== undefined && existsSync(new URL(file, root))]).toEqual([link, true]);
    }
    expect(() => execFileSync('node', [script, '9.9.9', repo], { stdio: 'pipe' })).toThrow(
      /no section for 9\.9\.9/,
    );
  });
});
