// SPDX-License-Identifier: AGPL-3.0-or-later
import type { SpecModel } from '@specdesk/spec';
import { loadNamed } from '../hooks/load.js';
import type { RouteFn, Routes } from './run.js';

/** Imports hooks/_routes.ts and hooks/_shared.ts and resolves the function of each route (D-420). */
export async function loadRoutes(appDir: string, model: SpecModel): Promise<Routes> {
  return (await loadNamed(appDir, '_routes', model.app.routes ?? [], 'route function')) as Map<
    string,
    RouteFn
  >;
}
