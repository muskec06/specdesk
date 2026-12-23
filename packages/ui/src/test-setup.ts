// SPDX-License-Identifier: AGPL-3.0-or-later
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => cleanup());

// A busy machine can take over the default second to load a screen's lazy chunk.
configure({ asyncUtilTimeout: 4000 });

// jsdom lacks these; Radix uses them for pointer and scroll handling.
// (Files marked `@vitest-environment node` have no DOM at all.)
if (typeof Element !== 'undefined') {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto['hasPointerCapture'] ??= () => false;
  proto['releasePointerCapture'] ??= () => undefined;
  proto['scrollIntoView'] ??= () => undefined;
  globalThis.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
}
