// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { SpecModel } from '@specdesk/spec';
import { allowTsNames } from '../hooks/ts-names.js';
import type { JobFn, Jobs } from './runner.js';

/** Imports hooks/_jobs.ts and hooks/_shared.ts and resolves each job's hook (D-078). */
export async function loadJobs(appDir: string, model: SpecModel): Promise<Jobs> {
  const jobs: Jobs = new Map();
  if (!model.app.jobs?.length) return jobs;
  allowTsNames();
  const mod = async (stem: string) => {
    const file = join(appDir, 'hooks', `${stem}.ts`);
    return existsSync(file)
      ? ((await import(pathToFileURL(file).href)) as Record<string, unknown>)
      : {};
  };
  const own = await mod('_jobs');
  const shared = await mod('_shared');
  for (const j of model.app.jobs) {
    const fn = own[j.hook] ?? shared[j.hook];
    if (typeof fn !== 'function')
      throw new Error(`job hook '${j.hook}' is not exported by hooks/_jobs.ts or hooks/_shared.ts`);
    jobs.set(j.name, fn as JobFn);
  }
  return jobs;
}
