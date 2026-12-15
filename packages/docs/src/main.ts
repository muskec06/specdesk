// SPDX-License-Identifier: AGPL-3.0-or-later
/** `pnpm docs:build [<src>] [<out>]`: docs/site → docs-dist (D-121). */
import { relative } from 'node:path';
import { buildSite, formatProblem } from './build.js';

const [src = 'docs/site', out = 'docs-dist'] = process.argv.slice(2);
const r = buildSite(src, out);
if (r.problems.length) {
  for (const p of r.problems) console.error(formatProblem({ ...p, file: `${src}/${p.file}` }));
  console.error(`docs: ${r.problems.length} problem(s); nothing written`);
  process.exitCode = 1;
} else {
  console.log(`docs: ${r.pages} pages → ${relative(process.cwd(), out) || '.'}`);
}
