// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { SPEC_VERSION } from './index.js';

describe('@specdesk/spec', () => {
  it('exposes the spec language version', () => {
    expect(SPEC_VERSION).toBe(0);
  });
});
