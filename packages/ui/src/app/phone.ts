// SPDX-License-Identifier: AGPL-3.0-or-later
import { useSyncExternalStore } from 'react';

/** Below Tailwind's `sm`: the width where lists become cards (faz-18/03). */
const QUERY = '(width < 40rem)';

const media = (): MediaQueryList | undefined => globalThis.matchMedia?.(QUERY);

function subscribe(changed: () => void): () => void {
  const m = media();
  m?.addEventListener('change', changed);
  return () => m?.removeEventListener('change', changed);
}

/**
 * Whether the screen is as narrow as a phone. For screens that need other markup there; where
 * only sizes differ, use the CSS variants `max-sm:` and `touch:` instead.
 */
export function usePhone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => media()?.matches ?? false,
    () => false,
  );
}
