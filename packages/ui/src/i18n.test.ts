// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { MORE_MESSAGES, t } from './i18n-more.js';
import { LANGS, MESSAGES, label } from './i18n.js';
import { STUDIO_MESSAGES, t as studioText } from './i18n-studio.js';

describe('i18n', () => {
  it('has every message in every language', () => {
    for (const all of [MESSAGES, MORE_MESSAGES, STUDIO_MESSAGES] as Record<
      string,
      Record<string, string>
    >[]) {
      const keys = Object.keys(all['en']!).sort();
      for (const lang of LANGS) {
        expect(Object.keys(all[lang]!).sort()).toEqual(keys);
        for (const k of keys) expect(all[lang]![k]).not.toBe('');
      }
    }
    const own = new Set(Object.keys(MESSAGES.en));
    expect(Object.keys(MORE_MESSAGES.en).filter((k) => own.has(k))).toEqual([]);
    // The app does not carry the studio's texts; the studio knows both.
    expect(Object.keys(MESSAGES.en).filter((k) => k.startsWith('studio.'))).toEqual([]);
    expect(studioText('studio.errors', 'en', { n: 2 })).toBe('2 problems');
    expect(studioText('action.save', 'tr')).toBe('Kaydet');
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
