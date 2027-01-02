// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The page's side of the service worker (faz-18/04): starts it, looks for a new version now and
 * then, and tells the shell when one is ready. Nothing is swapped under the user: the new
 * version takes over when they reload, or when the last tab is closed.
 */
import { useSyncExternalStore } from 'react';

const WORKER = '/sw.js';
const LOOK_EVERY = 60 * 60_000;

let registration: ServiceWorkerRegistration | undefined;
let ready = false;
const listeners = new Set<() => void>();

function found(): void {
  ready = true;
  for (const l of listeners) l();
}

/** Starts the worker. A browser without one (plain http, private mode) works as before. */
export async function startWorker(
  sw: ServiceWorkerContainer | undefined = globalThis.navigator?.serviceWorker,
): Promise<void> {
  if (!sw) return;
  try {
    const reg = await sw.register(WORKER, { updateViaCache: 'none' });
    registration = reg;
    // Without a controller this is the first visit: nothing was replaced.
    if (reg.waiting && sw.controller) found();
    reg.addEventListener('updatefound', () => {
      const next = reg.installing;
      next?.addEventListener('statechange', () => {
        if (next.state === 'installed' && sw.controller) found();
      });
    });
    let last = Date.now();
    const look = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < LOOK_EVERY) return;
      last = Date.now();
      // Offline, or an upgrade under way: the next look finds it.
      reg.update().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', look);
    setInterval(look, LOOK_EVERY);
  } catch (e) {
    console.warn(`offline start is off: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Looks for a new version at once: the server came back, maybe as another one. */
export function lookNow(): void {
  registration?.update().catch(() => undefined);
}

/** Lets the waiting version take over and loads the page from it. */
export async function reloadToUpdate(
  sw: ServiceWorkerContainer | undefined = globalThis.navigator?.serviceWorker,
  reload: () => void = () => globalThis.location.reload(),
): Promise<void> {
  const waiting = registration?.waiting;
  if (sw && waiting) {
    await new Promise<void>((done) => {
      sw.addEventListener('controllerchange', () => done(), { once: true });
      setTimeout(done, 3000);
      waiting.postMessage('activate');
    });
  }
  reload();
}

/** Whether a new version is ready to load. */
export function useUpdateReady(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => ready,
    () => false,
  );
}
