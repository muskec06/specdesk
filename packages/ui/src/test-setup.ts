// SPDX-License-Identifier: AGPL-3.0-or-later
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => cleanup());

// The first to open a screen waits until its lazy chunk is compiled: on a busy CI machine more
// than 4 s. Only a test that fails takes longer by this.
configure({ asyncUtilTimeout: 10_000 });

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
