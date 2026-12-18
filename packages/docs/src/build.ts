// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The docs site builder (D-121): markdown pages in one folder, a page order in nav.yaml,
 * one static HTML file per page plus the markdown itself (for agents). Internal links
 * and anchors are checked; a broken one fails the build with `file:line code message`.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { Marked, type Tokens } from 'marked';
import { parse as parseYaml } from 'yaml';

export interface Page {
  /** File name in the source folder, e.g. `install.md`. */
  file: string;
  /** Page title: the first `# heading`. */
  title: string;
  /** Nav group (`{group, pages}` in nav.yaml); top level when unset. */
  group?: string;
  markdown: string;
}

export interface DocsProblem {
  file: string;
  line: number;
  code: string;
  message: string;
}

export const DOCS_CODES = {
  DC001: { title: 'broken link', hint: 'link to a page of the site (name.md) or a full URL' },
  DC002: { title: 'missing anchor', hint: 'link to a heading of the page: #lower-case-words' },
  DC003: { title: 'page not in nav.yaml', hint: 'list every page once in nav.yaml' },
  DC004: { title: 'page without a title', hint: 'start the page with a # heading' },
} as const;

export const formatProblem = (p: DocsProblem): string =>
  `${p.file}:${p.line} ${p.code} ${p.message}`;

/** GitHub-style heading id: lower case, punctuation dropped, spaces to dashes. */
export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

/** Reads the pages in nav order; problems for pages missing from nav or without a title. */
export function readPages(dir: string): { pages: Page[]; problems: DocsProblem[] } {
  const problems: DocsProblem[] = [];
  const navText = readFileSync(join(dir, 'nav.yaml'), 'utf8');
  type Item = string | { group: string; pages: string[] };
  const nav: { file: string; group?: string }[] = (
    (parseYaml(navText) ?? []) as Item[]
  ).flatMap((it) =>
    typeof it === 'string' ? [{ file: it }] : it.pages.map((file) => ({ file, group: it.group })),
  );
  const listed = nav.map((n) => n.file);
  const files = readdirSync(dir).filter((f) => f.endsWith('.md'));
  for (const f of files)
    if (!listed.includes(f))
      problems.push({ file: f, line: 1, code: 'DC003', message: `${f} is not in nav.yaml` });
  for (const f of listed)
    if (!files.includes(f))
      problems.push({
        file: 'nav.yaml',
        line: navText.split('\n').findIndex((l) => l.includes(f)) + 1,
        code: 'DC001',
        message: `no page '${f}'`,
      });
  const pages: Page[] = [];
  for (const { file, group } of nav.filter((n) => files.includes(n.file))) {
    const markdown = readFileSync(join(dir, file), 'utf8');
    const title = /^# (.+)$/m.exec(markdown)?.[1]?.trim();
    if (!title) problems.push({ file, line: 1, code: 'DC004', message: 'no # title' });
    pages.push({ file, title: title ?? file, markdown, ...(group ? { group } : {}) });
  }
  return { pages, problems };
}

/** Heading ids of a page (the anchors other pages may link to). */
export function anchors(markdown: string): Set<string> {
  const ids = new Set<string>();
  for (const line of withoutCode(markdown)) {
    const m = /^#{1,6} (.+)$/.exec(line.raw);
    if (m) ids.add(slug(m[1]!));
  }
  return ids;
}

/** Lines outside fenced code blocks, with their line numbers. */
function withoutCode(markdown: string): { text: string; raw: string; line: number }[] {
  const out: { text: string; raw: string; line: number }[] = [];
  let fenced = false;
  markdown.split('\n').forEach((text, i) => {
    if (/^\s*```/.test(text)) fenced = !fenced;
    else if (!fenced) out.push({ text: text.replace(/`[^`]*`/g, ''), raw: text, line: i + 1 });
  });
  return out;
}

/** Checks every link of every page against the pages and their headings. */
export function checkLinks(pages: Page[]): DocsProblem[] {
  const ids = new Map(pages.map((p) => [p.file, anchors(p.markdown)]));
  const problems: DocsProblem[] = [];
  for (const p of pages) {
    for (const { text, line } of withoutCode(p.markdown)) {
      for (const m of text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
        const href = m[1]!;
        if (/^(https?:|mailto:)/.test(href)) continue;
        const [target, anchor] = href.split('#') as [string, string | undefined];
        const page = target === '' ? p.file : target;
        const known = ids.get(page);
        if (!known) {
          problems.push({ file: p.file, line, code: 'DC001', message: `broken link '${href}'` });
        } else if (anchor !== undefined && !known.has(anchor)) {
          problems.push({
            file: p.file,
            line,
            code: 'DC002',
            message: `no heading '#${anchor}' in ${page}`,
          });
        }
      }
    }
  }
  return problems;
}

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Markdown to HTML with heading ids and `.md` links pointing at the `.html` pages. */
export function renderMarkdown(markdown: string): string {
  const marked = new Marked({
    renderer: {
      heading(this: { parser: { parseInline(t: Tokens.Generic[]): string } }, h: Tokens.Heading) {
        const html = this.parser.parseInline(h.tokens);
        return `<h${h.depth} id="${slug(h.text)}">${html}</h${h.depth}>\n`;
      },
      link(
        this: { parser: { parseInline(t: Tokens.Generic[]): string } },
        l: Tokens.Link,
      ): string {
        const href = /^(https?:|mailto:)/.test(l.href)
          ? l.href
          : l.href.replace(/^([^#]+)\.md(#|$)/, '$1.html$2');
        const title = l.title ? ` title="${escape(l.title)}"` : '';
        return `<a href="${escape(href)}"${title}>${this.parser.parseInline(l.tokens)}</a>`;
      },
    },
  });
  return marked.parse(markdown, { async: false });
}

const STYLE = `:root{color-scheme:light dark;--fg:#1d2433;--muted:#5b6475;--bg:#fff;--line:#e3e6ec;--accent:#2f5bd3;--code:#f4f6f9}
@media (prefers-color-scheme:dark){:root{--fg:#e4e7ee;--muted:#9aa3b5;--bg:#14171d;--line:#2a2f3a;--accent:#8aa8ff;--code:#1c2029}}
*{box-sizing:border-box}body{margin:0;font:16px/1.6 system-ui,sans-serif;color:var(--fg);background:var(--bg)}
.wrap{display:flex;max-width:1100px;margin:0 auto}nav{flex:0 0 210px;padding:32px 16px;border-right:1px solid var(--line);min-height:100vh}
nav .brand{font-weight:700;font-size:18px;margin-bottom:16px;display:block;color:var(--fg);text-decoration:none}nav .ver{font-size:12px;font-weight:400;color:var(--muted)}
nav h2{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin:20px 8px 6px}nav a{display:block;padding:4px 8px;border-radius:6px;color:var(--muted);text-decoration:none}nav a[aria-current]{color:var(--fg);background:var(--code);font-weight:600}
main{flex:1;min-width:0;padding:32px 40px 64px}a{color:var(--accent)}h1{margin-top:0}
pre{background:var(--code);padding:12px 16px;border-radius:8px;overflow-x:auto}code{font:14px/1.5 ui-monospace,monospace}
:not(pre)>code{background:var(--code);padding:1px 5px;border-radius:4px}
table{border-collapse:collapse}th,td{border:1px solid var(--line);padding:6px 10px;text-align:left}
footer{margin-top:48px;color:var(--muted);font-size:14px}
@media (max-width:760px){.wrap{display:block}nav{min-height:0;border-right:0;border-bottom:1px solid var(--line)}main{padding:24px 16px}}`;

function layout(page: Page, pages: Page[], body: string): string {
  const html = (f: string) => f.replace(/\.md$/, '.html');
  let group: string | undefined;
  const links = pages
    .map((p) => {
      const head = p.group && p.group !== group ? `<h2>${escape(p.group)}</h2>\n` : '';
      group = p.group;
      const short = p.title.replace(/^Reference: /, '');
      const label =
        p.file === 'index.md' ? 'Introduction' : short[0]!.toUpperCase() + short.slice(1);
      const current = p.file === page.file ? ' aria-current="page"' : '';
      return `${head}<a href="${html(p.file)}"${current}>${escape(label)}</a>`;
    })
    .join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(page.title)}${page.file === 'index.md' ? '' : ' — specdesk'}</title>
<link rel="stylesheet" href="style.css">
<link rel="alternate" type="text/plain" href="llms-full.txt" title="All pages for agents">
<link rel="alternate" type="text/markdown" href="${page.file}">
</head>
<body>
<div class="wrap">
<nav><a class="brand" href="index.html">specdesk <span class="ver">${escape(VERSION)}</span></a>
${links}
</nav>
<main>
${body}<footer>Markdown of this page: <a href="${page.file}">${page.file}</a></footer>
</main>
</div>
</body>
</html>
`;
}

/** The release the site documents: this package's version (all packages share it). */
export const VERSION = (
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string;
  }
).version;

export interface BuildResult {
  pages: number;
  problems: DocsProblem[];
}

/** Builds the site from `src` into `out`; writes nothing when a link is broken. */
export function buildSite(src: string, out: string): BuildResult {
  const { pages, problems } = readPages(src);
  problems.push(...checkLinks(pages));
  if (problems.length) return { pages: pages.length, problems };
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'style.css'), STYLE + '\n');
  for (const p of pages) {
    const name = basename(p.file, '.md');
    writeFileSync(join(out, `${name}.html`), layout(p, pages, renderMarkdown(p.markdown)));
    writeFileSync(join(out, p.file), p.markdown);
  }
  writeFileSync(join(out, 'search.json'), JSON.stringify(searchIndex(pages)) + '\n');
  writeFileSync(join(out, 'llms-full.txt'), llmsFull(pages));
  return { pages: pages.length, problems: [] };
}

export interface SearchEntry {
  /** Page and anchor, e.g. `deploy.html#settings`. */
  url: string;
  title: string;
  /** Plain text of the section (markdown marks removed), at most 600 characters. */
  text: string;
}

/** One entry per page section (`#` and `##` headings) for a client-side search. */
export function searchIndex(pages: Page[]): SearchEntry[] {
  const out: SearchEntry[] = [];
  for (const p of pages) {
    const html = p.file.replace(/\.md$/, '.html');
    let cur: SearchEntry | undefined;
    for (const { raw: text } of withoutCode(p.markdown)) {
      const h = /^(#{1,2}) (.+)$/.exec(text);
      if (h) {
        const title = h[1] === '#' ? p.title : `${p.title} › ${h[2]!.replace(/`/g, '').trim()}`;
        cur = { url: h[1] === '#' ? html : `${html}#${slug(h[2]!)}`, title, text: '' };
        out.push(cur);
      } else if (cur && text.trim() && !text.startsWith('#')) {
        const plain = text
          .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
          .replace(/^>\s?/, '')
          .replace(/\\([<>|])/g, '$1')
          .replace(/[`*|]/g, ' ')
          .replace(/(^|\s)_+|_+(\s|$)/g, ' ');
        cur.text = `${cur.text} ${plain.replace(/\s+/g, ' ').trim()}`.trim().slice(0, 600);
      }
    }
  }
  return out;
}

/** Every page's markdown in nav order: the whole docs in one file for agents. */
export function llmsFull(pages: Page[]): string {
  const head = '# specdesk documentation (all pages)\n\nGenerated from docs/site; one section per page.\n';
  return [head, ...pages.map((p) => `<!-- ${p.file} -->\n${p.markdown.trim()}\n`)].join('\n');
}

/** True when `dir` holds a docs site (nav.yaml). */
export const isSite = (dir: string): boolean => existsSync(join(dir, 'nav.yaml'));
