// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Software bill of materials (faz-14/05): the production dependencies, as `pnpm licenses list
 * --prod --json` sees them, written as CycloneDX 1.5 JSON. The image carries it at
 * /opt/specdesk/sbom.cdx.json and the release attaches it.
 * Usage: node scripts/sbom.mjs [out-file]   (stdout without a file)
 */
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { URL } from 'node:url';

const root = new URL('../', import.meta.url);
const version = JSON.parse(
  readFileSync(new URL('packages/cli/package.json', root), 'utf8'),
).version;
const byLicense = JSON.parse(
  execFileSync('pnpm', ['licenses', 'list', '--prod', '--json'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }),
);

const purl = (name, v) => `pkg:npm/${name.replace(/^@/, '%40')}@${v}`;
const components = [];
for (const [license, pkgs] of Object.entries(byLicense)) {
  for (const p of pkgs) {
    if (p.name.startsWith('@specdesk/')) continue;
    for (const v of p.versions) {
      components.push({
        type: 'library',
        'bom-ref': purl(p.name, v),
        name: p.name,
        version: v,
        purl: purl(p.name, v),
        licenses: /^[A-Za-z0-9.+-]+$/.test(license)
          ? [{ license: { id: license } }]
          : [{ expression: license }],
        ...(p.homepage ? { externalReferences: [{ type: 'website', url: p.homepage }] } : {}),
      });
    }
  }
}
components.sort((a, b) => a['bom-ref'].localeCompare(b['bom-ref']));

const bom = {
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  serialNumber: `urn:uuid:${randomUUID()}`,
  version: 1,
  metadata: {
    timestamp: new Date().toISOString(),
    component: {
      type: 'application',
      'bom-ref': purl('specdesk', version),
      name: 'specdesk',
      version,
      licenses: [{ license: { id: 'AGPL-3.0-or-later' } }],
    },
  },
  components,
};
const text = JSON.stringify(bom, null, 2) + '\n';
if (process.argv[2]) {
  writeFileSync(process.argv[2], text);
  console.error(`sbom: ${components.length} components -> ${process.argv[2]}`);
} else process.stdout.write(text);
