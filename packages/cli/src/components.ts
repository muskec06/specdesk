// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { allowTsNames } from '@specdesk/core';
import type { SpecModel } from '@specdesk/spec';
import { clearComponents, registerComponent, type ComponentModule } from '@specdesk/ui/node';

/**
 * Imports components/<name>.ts of an app (Node's type stripping, like hooks) and registers
 * them for the text form (faz-12/04a). `fresh` re-imports files changed since the last load.
 */
export async function loadComponents(
  dir: string,
  model: SpecModel,
  opts: { fresh?: boolean } = {},
): Promise<void> {
  clearComponents();
  allowTsNames();
  for (const c of model.components ?? []) {
    const file = join(dir, 'components', `${c.name}.ts`);
    if (!existsSync(file)) continue;
    const v = opts.fresh ? `?v=${Math.round(statSync(file).mtimeMs)}` : '';
    const mod = (await import(`${pathToFileURL(file).href}${v}`)) as ComponentModule;
    if (typeof mod.text !== 'function')
      throw new Error(`components/${c.name}.ts does not export text`);
    registerComponent(c.name, mod);
  }
}
