// SPDX-License-Identifier: AGPL-3.0-or-later
import type { SpecModel } from '@specdesk/spec';
import { loadNamed } from '../hooks/load.js';
import type { AskFn, RouteFn, Routes } from './run.js';

/** Imports hooks/_routes.ts and hooks/_shared.ts and resolves the function of each route (D-420). */
export async function loadRoutes(appDir: string, model: SpecModel): Promise<Routes> {
  const named = (model.app.routes ?? []).flatMap((r) => [
    { name: r.name, hook: r.hook },
    ...(r.ask === undefined ? [] : [{ name: `${r.name}.ask`, hook: r.ask }]),
  ]);
  const found = await loadNamed(appDir, '_routes', named, 'route function');
  const out: Routes = new Map();
  for (const r of model.app.routes ?? []) {
    const run = found.get(r.name) as RouteFn;
    out.set(r.name, r.ask === undefined ? run : { run, ask: found.get(`${r.name}.ask`) as AskFn });
  }
  return out;
}
