// SPDX-License-Identifier: AGPL-3.0-or-later
import * as nodeModule from 'node:module';

let on = false;

/**
 * Lets the code of an app name a TypeScript file `./x.js`, as TypeScript and bundlers do, where
 * only `./x.ts` is there. Node strips types but looks for the name as written.
 */
export function allowTsNames(): void {
  if (on) return;
  on = true;
  // Node 22.15 and later; before, such a file is named `./x.ts`.
  nodeModule.registerHooks?.({
    resolve(specifier, context, next) {
      try {
        return next(specifier, context);
      } catch (e) {
        const own = /^\.\.?\//.test(specifier) && !context.parentURL?.includes('/node_modules/');
        if (!own || !/\.jsx?$/.test(specifier)) throw e;
        try {
          return next(specifier.replace(/\.js(x?)$/, '.ts$1'), context);
        } catch {
          throw e; // the name its author knows
        }
      }
    },
  });
}
