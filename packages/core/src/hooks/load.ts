// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { HOOK_EVENTS, resolvePackages, type SpecModel } from '@specdesk/spec';
import { allowTsNames } from './ts-names.js';
import type { HookFn, Hooks } from './types.js';

/**
 * Imports hooks/<object>.ts and hooks/_shared.ts of an app (Node's type stripping, no build)
 * and resolves the names the spec gives per event (D-064). A package's object takes its hooks
 * from the package folder (D-125). Throws for a missing export;
 * `specdesk check` reports those first (HK001).
 */
export async function loadHooks(
  appDir: string,
  model: SpecModel,
  opts: { fresh?: boolean } = {},
): Promise<Hooks> {
  allowTsNames();
  const hooks: Hooks = new Map();
  const modules = new Map<string, Record<string, unknown>>();
  const dirs = new Map(
    resolvePackages(appDir, model.app.use ?? []).packages.map((p) => [p.name, p.dir]),
  );
  const load = async (base: string, stem: string) => {
    const file = join(base, 'hooks', `${stem}.ts`);
    if (!modules.has(file)) {
      modules.set(
        file,
        existsSync(file)
          ? ((await import(
              // fresh: a changed file is imported anew (Node caches modules by URL)
              `${pathToFileURL(file).href}${opts.fresh ? `?v=${Math.round(statSync(file).mtimeMs)}` : ''}`
            )) as Record<string, unknown>)
          : {},
      );
    }
    return modules.get(file)!;
  };
  for (const o of model.objects) {
    const withHook = o.workflow?.transitions.filter((t) => t.hook !== undefined) ?? [];
    if (!o.hooks && withHook.length === 0) continue;
    const base = o.package === undefined ? appDir : dirs.get(o.package);
    if (base === undefined) throw new Error(`package '${o.package}' of ${o.name} not found`);
    const own = await load(base, o.name);
    const shared = await load(base, '_shared');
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

/**
 * The functions app.yaml names one by one, of its jobs and routes: each from hooks/<stem>.ts, else
 * from hooks/_shared.ts.
 */
export async function loadNamed(
  appDir: string,
  stem: string,
  named: readonly { name: string; hook: string }[],
  what: string,
): Promise<Map<string, unknown>> {
  const out = new Map<string, unknown>();
  if (!named.length) return out;
  allowTsNames();
  const mod = async (s: string) => {
    const file = join(appDir, 'hooks', `${s}.ts`);
    return existsSync(file)
      ? ((await import(pathToFileURL(file).href)) as Record<string, unknown>)
      : {};
  };
  const own = await mod(stem);
  const shared = await mod('_shared');
  for (const n of named) {
    const fn = own[n.hook] ?? shared[n.hook];
    if (typeof fn !== 'function')
      throw new Error(
        `${what} '${n.hook}' is not exported by hooks/${stem}.ts or hooks/_shared.ts`,
      );
    out.set(n.name, fn);
  }
  return out;
}
