// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Dependency license check (faz-14/03b, D-007): every production dependency must carry a
 * license that can ship inside an AGPL-3.0-or-later program. Reads `pnpm licenses list --prod
 * --json`; exits 1 and names the package when one is outside the list.
 * Usage: node scripts/licenses.mjs
 */
import { execFileSync } from 'node:child_process';

// Permissive licenses and weak copyleft that combine with the AGPL.
const ALLOWED = new Set([
  'MIT',
  'MIT-0',
  'ISC',
  '0BSD',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'MPL-2.0',
  'CC0-1.0',
  'Unlicense',
  'AGPL-3.0-or-later',
]);
// Packages whose license field is missing or not SPDX, checked by hand.
const REVIEWED = {
  'dejavu-fonts-ttf': 'DejaVu fonts license (Bitstream Vera terms, permissive), in the print PDF',
};

const out = execFileSync('pnpm', ['licenses', 'list', '--prod', '--json'], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});
const byLicense = JSON.parse(out);
const bad = [];
let count = 0;
for (const [license, pkgs] of Object.entries(byLicense)) {
  for (const p of pkgs) {
    count++;
    if (p.name.startsWith('@specdesk/')) continue;
    // "A OR B" needs one allowed license, "A AND B" all of them.
    const parts = license
      .split(/\s+(?:OR|AND)\s+|[()]/)
      .map((l) => l.trim())
      .filter(Boolean);
    const ok = / AND /.test(license)
      ? parts.every((l) => ALLOWED.has(l))
      : parts.some((l) => ALLOWED.has(l));
    if (!ok && !REVIEWED[p.name]) bad.push(`${p.name}@${p.versions.join(',')}: ${license}`);
  }
}
if (bad.length) {
  console.error(`licenses: ${bad.length} package(s) outside the allowed list (D-007):`);
  for (const b of bad) console.error(`  ${b}`);
  console.error('  hint: replace the package, or review it and add it to REVIEWED in this script');
  process.exit(1);
}
console.log(`licenses: ok, ${count} production packages`);
