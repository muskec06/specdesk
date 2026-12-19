// SPDX-License-Identifier: AGPL-3.0-or-later
import { HookError } from '@specdesk/core';
import { describe, expect, it } from 'vitest';
import { toHttp } from './errors.js';

describe('error bodies (faz-14/03a)', () => {
  it('keeps a failing hook’s own message out of the response', () => {
    const e = new HookError(
      'checkCode',
      'item',
      'before_save',
      new Error('relation "secret_table" does not exist\n    at /srv/app/hooks/item.ts:3'),
    );
    expect(toHttp(e)).toEqual({
      status: 500,
      errors: [
        {
          target: 'item',
          code: 'AP501',
          message: 'hook checkCode (item before_save) failed',
          hint: expect.any(String),
        },
      ],
    });
  });

  it('answers unknown errors with a fixed message', () => {
    expect(toHttp(new Error('ECONNREFUSED 10.0.0.5:5432')).errors[0]).toMatchObject({
      code: 'AP500',
      message: 'internal error',
    });
  });
});
