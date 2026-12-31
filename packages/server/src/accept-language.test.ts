// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest';
import { acceptedLang } from './accept-language.js';

it('takes the language of the app the browser wants most', () => {
  const of = (h: string | undefined, known = ['en', 'tr']) => acceptedLang(h, known);
  expect(of('tr-TR,tr;q=0.9,en;q=0.8')).toBe('tr');
  expect(of('de, en;q=0.3, TR;q=0.7')).toBe('tr');
  expect(of('tr;q=0, en;q=0.1')).toBe('en');
  expect(of('tr', ['en'])).toBeUndefined();
  expect(of('*')).toBeUndefined();
  expect(of('tr;q=x')).toBeUndefined();
  expect(of(undefined)).toBeUndefined();
});
