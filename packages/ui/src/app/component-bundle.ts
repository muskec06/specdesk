// SPDX-License-Identifier: AGPL-3.0-or-later
import type { SpecModel } from '@specdesk/spec/browser';

/** Where `specdesk serve` publishes the app's component bundle (D-153). */
export const COMPONENTS_BASE = '/_app-components/';

interface Shared {
  modules: Record<string, unknown>;
  /** Fetched only for an app with component views. */
  late: Record<string, () => Promise<unknown>>;
}
const g = globalThis as { __specdesk?: Shared };

/**
 * Hands React and @specdesk/ui to the component bundle (faz-12/04c): it imports them from
 * here, so app views share the UI's React (hooks, context) instead of carrying a copy.
 * `late` ones are loaded with the bundle: nobody else waits for them at the start (faz-29/04).
 */
export function shareModules(modules: Record<string, unknown>, late: Shared['late'] = {}): void {
  g.__specdesk = { modules, late };
}

let loading: Promise<void> | undefined;
/** Longest wait for the components at the start (ms). */
const WAIT = 10_000;

/**
 * Loads components.js (and its CSS) once when the app has component views; the bundle
 * registers each module and view. A failed load is reported and the text form is shown.
 */
export function loadComponentBundle(model: SpecModel, base = COMPONENTS_BASE): Promise<void> {
  const shared = g.__specdesk;
  if (!shared || !model.components?.some((c) => c.view)) return Promise.resolve();
  if (loading) return loading;
  const bundle = (async () => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `${base}components.css`;
    document.head.append(link);
    await Promise.all(
      Object.entries(shared.late).map(async ([name, load]) => {
        shared.modules[name] ??= await load();
      }),
    );
    await import(/* @vite-ignore */ `${base}components.js`);
  })().catch((e: unknown) => {
    console.warn(`app components did not load: ${e instanceof Error ? e.message : String(e)}`);
  });
  // On a network that hangs the app opens without them; a view then says that it is not loaded.
  loading = Promise.race([bundle, new Promise<void>((go) => setTimeout(go, WAIT))]);
  return loading;
}
