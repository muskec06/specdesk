// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildSite,
  checkLinks,
  formatProblem,
  llmsFull,
  readPages,
  renderMarkdown,
  searchIndex,
  slug,
  type SearchEntry,
} from './build.js';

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
    expect(r.pages).toBe(30);
    const html = readFileSync(join(out, 'install.html'), 'utf8');
    expect(html).toContain('<title>Install — specdesk</title>');
    expect(html).toContain('<a href="deploy.html#settings">deployment guide</a>');
    expect(html).toContain('<a href="install.html" aria-current="page">Install</a>');
    expect(readFileSync(join(out, 'install.md'), 'utf8')).toMatch(/^# Install/);
    expect(html).toContain('<h2>Reference</h2>\n<a href="reference-spec.html">Spec language</a>');
    const full = readFileSync(join(out, 'llms-full.txt'), 'utf8');
    expect(full).toMatch(/^# specdesk documentation \(all pages\)/);
    expect(full).toContain('<!-- reference-hooks.md -->\n# Reference: hook context');
    const search = JSON.parse(readFileSync(join(out, 'search.json'), 'utf8')) as SearchEntry[];
    expect(search).toContainEqual(
      expect.objectContaining({ url: 'deploy.html#settings', title: 'Deploying specdesk › Settings' }),
    );
  });

  it('indexes sections as plain text for search', () => {
    const pages = [
      {
        file: 'a.md',
        title: 'A',
        markdown: '# A\n\nIntro with [a link](b.md) and `code`.\n\n## `serve` settings\n\n| x \\<y\\> |\n',
      },
    ];
    expect(searchIndex(pages)).toEqual([
      { url: 'a.html', title: 'A', text: 'Intro with a link and code .' },
      { url: 'a.html#serve-settings', title: 'A › serve settings', text: 'x <y>' },
    ]);
    expect(llmsFull(pages)).toContain('<!-- a.md -->\n# A\n');
  });

  it('reports broken links, missing anchors and pages outside nav.yaml', () => {
    const dir = site({
      'nav.yaml': '- a.md\n- group: More\n  pages:\n    - b.md\n    - gone.md\n',
      'a.md': '# A\n\nSee [b](b.md#usage) and [c](c.md).\n\n```\n[not](checked.md)\n```\n',
      'b.md': '# B\n\n## Usage\n\n[top](#b) [self](#nothing) [web](https://example.com/x)\n',
      'extra.md': '# Extra\n',
    });
    const { pages, problems } = readPages(dir);
    expect([...problems, ...checkLinks(pages)].map(formatProblem)).toEqual([
      'extra.md:1 DC003 extra.md is not in nav.yaml',
      "nav.yaml:5 DC001 no page 'gone.md'",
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
