// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * UI bundle budget (faz-9/07, D-128): gzip sizes of the built UI (packages/ui/dist-app).
 * "initial" is what index.html loads up front (entry script, module preloads, styles);
 * "app" is every asset but the studio's, which only a person who builds the app loads (D-236):
 * "studio". Run after `pnpm --filter @specdesk/ui build:app`; exits 1 over budget.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const BUDGET_KB = { initial: 280, app: 290, studio: 80 };
const dir = 'packages/ui/dist-app';
const html = readFileSync(join(dir, 'index.html'), 'utf8');
const initial = new Set([...html.matchAll(/(?:src|href)="\/(assets\/[^"]+)"/g)].map((m) => m[1]));
const kb = (n) => n / 1024;
let app = 0;
let studio = 0;
let first = 0;
const rows = [];
for (const name of readdirSync(join(dir, 'assets')).sort()) {
  const gz = gzipSync(readFileSync(join(dir, 'assets', name)), { level: 9 }).length;
  if (name.startsWith('studio-')) studio += gz;
  else app += gz;
  if (initial.has(`assets/${name}`)) first += gz;
  rows.push(
    `  ${name}: ${kb(gz).toFixed(1)} KB gzip${initial.has(`assets/${name}`) ? ' (initial)' : ''}`,
  );
}
console.log(rows.join('\n'));
const line = (k, v) => `${k} ${kb(v).toFixed(1)} KB gzip (budget ${BUDGET_KB[k]} KB)`;
console.log(line('initial', first));
console.log(line('app', app));
console.log(line('studio', studio));
// Renamed or split: it would count as the app and hide what happened.
if (!studio) console.log('no studio-*.js asset');
const over =
  !studio ||
  kb(first) > BUDGET_KB.initial ||
  kb(app) > BUDGET_KB.app ||
  kb(studio) > BUDGET_KB.studio;
if (over) console.log('bundle over budget: split a lazy chunk or drop a dependency');
process.exit(over ? 1 : 0);
