// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * UI bundle budget (faz-9/07, D-247): gzip sizes of the built UI (packages/ui/dist-app), as a
 * person waits for them. "start" is what index.html loads up front (entry script, module
 * preloads, styles); "screen" the largest part loaded when a screen is first opened; "studio"
 * is for people who build the app. The sum is shown only: the service worker fetches the rest in
 * the background. Run after `pnpm --filter @specdesk/ui build:app`; exits 1 over budget.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const BUDGET_KB = { start: 265, screen: 20, studio: 100 };
const dir = 'packages/ui/dist-app';
const html = readFileSync(join(dir, 'index.html'), 'utf8');
const initial = new Set([...html.matchAll(/(?:src|href)="\/(assets\/[^"]+)"/g)].map((m) => m[1]));
const kb = (n) => n / 1024;
let all = 0;
let screen = 0;
let studio = 0;
let start = 0;
const rows = [];
for (const name of readdirSync(join(dir, 'assets')).sort()) {
  const gz = gzipSync(readFileSync(join(dir, 'assets', name)), { level: 9 }).length;
  all += gz;
  if (initial.has(`assets/${name}`)) start += gz;
  else if (name.startsWith('studio-')) studio += gz;
  else screen = Math.max(screen, gz);
  rows.push(
    `  ${name}: ${kb(gz).toFixed(1)} KB gzip${initial.has(`assets/${name}`) ? ' (start)' : ''}`,
  );
}
console.log(rows.join('\n'));
const line = (k, v) => `${k} ${kb(v).toFixed(1)} KB gzip (budget ${BUDGET_KB[k]} KB)`;
console.log(line('start', start));
console.log(line('screen', screen));
console.log(line('studio', studio));
console.log(`all ${kb(all).toFixed(1)} KB gzip`);
// Renamed or split: it would count as a screen and hide what happened.
if (!studio) console.log('no studio-*.js asset');
const over =
  !studio ||
  kb(start) > BUDGET_KB.start ||
  kb(screen) > BUDGET_KB.screen ||
  kb(studio) > BUDGET_KB.studio;
if (over) console.log('bundle over budget: split a lazy chunk or drop a dependency');
process.exit(over ? 1 : 0);
