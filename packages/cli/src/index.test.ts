// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { run } from './index.js';

describe('specdesk cli', () => {
  it('prints the version', () => {
    expect(run(['--version'])).toEqual({ code: 0, out: '0.0.0' });
  });

  it('rejects unknown commands with a hint', () => {
    const r = run(['nope']);
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/^cli E_UNKNOWN_COMMAND .*\n {2}hint: /);
  });
});
