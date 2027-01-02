// SPDX-License-Identifier: AGPL-3.0-or-later
import type { SpecModel } from '@specdesk/spec';
import { loadNamed } from '../hooks/load.js';
import type { Jobs } from './runner.js';

/** Imports hooks/_jobs.ts and hooks/_shared.ts and resolves each job's hook (D-078). */
export async function loadJobs(appDir: string, model: SpecModel): Promise<Jobs> {
  return (await loadNamed(appDir, '_jobs', model.app.jobs ?? [], 'job hook')) as Jobs;
}
