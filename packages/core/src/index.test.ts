// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { SUPPORTED_SPEC_VERSION } from './index.js';

describe('@specdesk/core', () => {
  it('supports the current spec version', () => {
    expect(SUPPORTED_SPEC_VERSION).toBe(0);
  });
});
