// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildSite, checkLinks, formatProblem, readPages, renderMarkdown, slug } from './build.js';

const SITE = fileURLToPath(new URL('../../../docs/site', import.meta.url));

function site(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'specdesk-docs-'));
  mkdirSync(dir, { recursive: true });
  for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text);
  return dir;
}

describe('docs site (D-121)', () => {
  it('builds docs/site with no broken links', () => {
    const out = mkdtempSync(join(tmpdir(), 'specdesk-docs-out-'));
    const r = buildSite(SITE, out);
    expect(r.problems.map(formatProblem)).toEqual([]);
    expect(r.pages).toBe(5);
    const html = readFileSync(join(out, 'install.html'), 'utf8');
    expect(html).toContain('<title>Install — specdesk</title>');
    expect(html).toContain('<a href="deploy.html#settings">deployment guide</a>');
    expect(html).toContain('<a href="install.html" aria-current="page">Install</a>');
    expect(readFileSync(join(out, 'install.md'), 'utf8')).toMatch(/^# Install/);
  });

  it('reports broken links, missing anchors and pages outside nav.yaml', () => {
    const dir = site({
      'nav.yaml': '- a.md\n- b.md\n- gone.md\n',
      'a.md': '# A\n\nSee [b](b.md#usage) and [c](c.md).\n\n```\n[not](checked.md)\n```\n',
      'b.md': '# B\n\n## Usage\n\n[top](#b) [self](#nothing) [web](https://example.com/x)\n',
      'extra.md': '# Extra\n',
    });
    const { pages, problems } = readPages(dir);
    expect([...problems, ...checkLinks(pages)].map(formatProblem)).toEqual([
      'extra.md:1 DC003 extra.md is not in nav.yaml',
      "nav.yaml:4 DC001 no page 'gone.md'",
      "a.md:3 DC001 broken link 'c.md'",
      "b.md:5 DC002 no heading '#nothing' in b.md",
    ]);
    const out = join(dir, 'out');
    expect(buildSite(dir, out).problems).toHaveLength(4);
  });

  it('renders headings with ids and page links as .html', () => {
    expect(slug('Backup, restore and upgrades')).toBe('backup-restore-and-upgrades');
    expect(slug('`serve` settings')).toBe('serve-settings');
    expect(renderMarkdown('## Run it\n\n[x](install.md#docker) [y](https://a.b/c.md)')).toBe(
      '<h2 id="run-it">Run it</h2>\n<p><a href="install.html#docker">x</a> <a href="https://a.b/c.md">y</a></p>\n',
    );
  });
});
