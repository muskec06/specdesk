// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { LANGS, MESSAGES, label, t } from './i18n.js';

describe('i18n', () => {
  it('has every message in every language', () => {
    const keys = Object.keys(MESSAGES.en).sort();
    for (const lang of LANGS) {
      expect(Object.keys(MESSAGES[lang]).sort()).toEqual(keys);
      for (const k of keys) expect(MESSAGES[lang][k as keyof typeof MESSAGES.en]).not.toBe('');
    }
  });

  it('fills placeholders and picks spec labels by language', () => {
    expect(t('list.count', 'en', { shown: 50, total: 1200 })).toBe('50 of 1200');
    expect(t('list.count', 'tr', { shown: 1 })).toBe('1 / {total}');
    expect(t('board.cards', 'en', { n: 1 })).toBe('1 card');
    expect(t('board.cards', 'en', { n: 0 })).toBe('0 cards');
    expect(t('board.cards', 'tr', { n: 1 })).toBe('1 kart');
    expect(label({ en: 'Order', tr: 'Sipariş' }, 'tr')).toBe('Sipariş');
    expect(label({ en: 'Order' }, 'tr')).toBe('Order');
    expect(label({ de: 'Bestellung' }, 'tr')).toBe('Bestellung');
  });
});
