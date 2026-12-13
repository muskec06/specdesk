// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { HOOK_EVENTS, type SpecModel } from '@specdesk/spec';
import type { HookFn, Hooks } from './types.js';

/**
 * Imports hooks/<object>.ts and hooks/_shared.ts of an app (Node's type stripping, no build)
 * and resolves the names the spec gives per event (D-064). Throws for a missing export;
 * `specdesk check` reports those first (HK001).
 */
export async function loadHooks(
  appDir: string,
  model: SpecModel,
  opts: { fresh?: boolean } = {},
): Promise<Hooks> {
  const hooks: Hooks = new Map();
  const modules = new Map<string, Record<string, unknown>>();
  const load = async (stem: string) => {
    if (!modules.has(stem)) {
      const file = join(appDir, 'hooks', `${stem}.ts`);
      modules.set(
        stem,
        existsSync(file)
          ? ((await import(
              // fresh: a changed file is imported anew (Node caches modules by URL)
              `${pathToFileURL(file).href}${opts.fresh ? `?v=${Math.round(statSync(file).mtimeMs)}` : ''}`
            )) as Record<string, unknown>)
          : {},
      );
    }
    return modules.get(stem)!;
  };
  for (const o of model.objects) {
    const withHook = o.workflow?.transitions.filter((t) => t.hook !== undefined) ?? [];
    if (!o.hooks && withHook.length === 0) continue;
    const own = await load(o.name);
    const shared = await load('_shared');
    const resolve = (name: string, where: string) => {
      const fn = own[name] ?? shared[name];
      if (typeof fn !== 'function')
        throw new Error(
          `hook '${name}' (${o.name} ${where}) is not exported by hooks/${o.name}.ts or hooks/_shared.ts`,
        );
      return { name, fn: fn as HookFn };
    };
    const byEvent: NonNullable<ReturnType<Hooks['get']>> = {};
    for (const e of HOOK_EVENTS) {
      const names = o.hooks?.[e];
      if (names) byEvent[e] = names.map((name) => resolve(name, e));
    }
    if (withHook.length)
      byEvent.transitions = Object.fromEntries(
        withHook.map((t) => [t.name, resolve(t.hook!, `transition ${t.name}`)]),
      );
    hooks.set(o.name, byEvent);
  }
  return hooks;
}
