// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { appPackages } from '@specdesk/spec';

/** assets/ folders of the packages an app uses, for /_pkg-assets/<name>/ (faz-10/05). */
export function packageAssets(dir: string): { name: string; dir: string }[] {
  const app = join(dir, 'app.yaml');
  const text = existsSync(app) ? readFileSync(app, 'utf8') : undefined;
  return appPackages(dir, text)
    .packages.filter((p) => existsSync(join(p.dir, 'assets')))
    .map((p) => ({ name: p.name, dir: resolve(p.dir, 'assets') }));
}
