// SPDX-License-Identifier: AGPL-3.0-or-later
/** The studio speaks words, not keys of the spec (faz-22/02), in both languages. */
import {
  ICON_NAMES,
  loadSpec,
  MEASURE_FNS,
  THEME_ACCENTS,
  THEME_DENSITIES,
  THEME_FONTS,
  THEME_NEUTRALS,
  THEME_RADII,
  THEME_SIDEBARS,
} from '@specdesk/spec';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OPS } from '../model/access-editor.js';
import { FIELD_TYPES } from '../model/object-editor.js';
import { BLOCK_KINDS, BLOCK_SETTINGS, PAGE_SETTINGS } from '../model/page-editor.js';
import { namedKeys, studioName, type NameGroup } from '../model/studio-names.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';
import { studioWatch } from './studio-draft.js';

const FILES: Record<string, string> = {
  'app.yaml': `app: shop
label: { en: Shop, tr: Dükkân }
roles: [boss, site]
currency: EUR
theme: { accent: teal, radius: small }
forms:
  ask: { object: job, role: site, label: { en: Ask us, tr: Bize sorun }, fields: [note] }
signals:
  heat: { type: int, label: { en: Heat, tr: Isı }, unit: C, every: 5s, read: [boss], write: [boss] }
`,
  'objects/job.yaml': `object: job
label: { en: Job, tr: İş }
naming: 'J-{####}'
fields:
  note: { type: text, format: email, label: { en: Note, tr: Not } }
  body: { type: longtext, label: { en: Body, tr: Gövde } }
  pieces: { type: int, label: { en: Pieces, tr: Adet } }
  weight: { type: decimal, scale: 2, label: { en: Weight, tr: Ağırlık } }
  price: { type: money, label: { en: Price, tr: Fiyat } }
  urgent: { type: bool, default: true, label: { en: Urgent, tr: Acil } }
  due: { type: date, label: { en: Due, tr: Son gün } }
  seen: { type: datetime, label: { en: Seen, tr: Görülme } }
  stage:
    type: select
    readonly: true
    label: { en: Stage, tr: Aşama }
    options:
      - { value: s1, label: { en: Open, tr: Açık } }
      - { value: s2, label: { en: Done, tr: Bitti } }
    default: s1
  grades: { type: multiselect, options: [m1, m2], label: { en: Marks, tr: İşaretler } }
  keeper: { type: link, to: user, label: { en: Keeper, tr: Sorumlu } }
  photo: { type: attachment, label: { en: Photo, tr: Foto } }
  parts:
    type: table
    label: { en: Parts, tr: Parçalar }
    fields:
      part: { type: text, label: { en: Part, tr: Parça } }
permissions: { boss: all, site: [create] }
workflow:
  field: stage
  transitions:
    finish: { from: s1, to: s2, label: { en: Finish, tr: Bitir }, notify: [{ to: $creator, title: Hi }] }
`,
  'views/job.yaml': `object: job
views:
  all: { type: list, label: { en: Everything, tr: Hepsi }, columns: [record_name, note, created_at], sort: -created_at }
  one: { type: form, label: { en: Sheet, tr: Föy }, layout: [{ section: { en: Top, tr: Üst }, fields: [note] }] }
  wall: { type: kanban, label: { en: Wall, tr: Duvar }, group_by: stage, card: [note] }
  plan: { type: calendar, label: { en: Plan, tr: Plan }, date_field: due }
  sums: { type: report, label: { en: Sums, tr: Özet }, group_by: [due:month], measures: ['sum:price'], chart: bar }
  paper: { type: print, label: { en: Paper, tr: Kâğıt }, sections: [{ label: { en: Top, tr: Üst }, fields: [note] }] }
`,
  'views/_app.yaml': `pages:
  desk:
    type: page
    label: { en: Desk, tr: Masa }
    columns: 3
    header: { subtitle: { en: Hello, tr: Merhaba }, band: true }
    blocks:
      - text: { en: Welcome, tr: Hoş geldiniz }
      - kpi: { object: job, measure: 'sum:price', date: due, period: month, better: up, label: { en: K, tr: K }, span: 2, card: true }
      - chart: { object: job, chart: donut, group: due, by: month, measure: count, label: { en: C, tr: C } }
      - list: { object: job, view: all, sort: -created_at, label: { en: L, tr: L } }
      - links: [{ label: { en: Go, tr: Git }, to: /job }]
      - timeline: { object: job, date: due, fields: [note], label: { en: T, tr: T } }
      - activity: { object: job, label: { en: A, tr: A } }
      - progress: { object: job, measure: count, goal: count, label: { en: P, tr: P } }
      - compare: { object: job, measure: count, date: due, period: week, label: { en: D, tr: D } }
      - image: { object: job, field: photo, fit: contain, height: small, label: { en: I, tr: I } }
      - gallery: { object: job, field: photo, label: { en: G, tr: G } }
      - kpi: { signal: heat, key: k, label: { en: K, tr: K }, marks: { danger: '>1' } }
      - record: { object: job, mine: true, label: { en: R, tr: R } }
      - section: { label: { en: S, tr: S }, collapsible: true, blocks: [{ text: { en: In, tr: İç } }] }
      - tabs: [{ label: { en: One, tr: Bir }, blocks: [{ text: { en: In, tr: İç } }] }]
`,
};
const loaded = loadSpec(Object.entries(FILES).map(([path, text]) => ({ path, text })));
const watch = studioWatch.ms;

beforeAll(async () => {
  studioWatch.ms = 60_000;
  await import('./studio.js');
});
afterAll(() => {
  studioWatch.ms = watch;
});
beforeEach(() => localStorage.clear());

const KEYS = new Set([
  ...namedKeys(),
  ...PAGE_SETTINGS,
  ...FIELD_TYPES,
  ...['list', 'form', 'kanban', 'calendar', 'master_detail', 'report', 'print'],
]);
/** Texts and names on the screen that are a key; code and what the YAML shows left out. */
function rawKeys(): string[] {
  const found = new Set<string>();
  const look = (s: string, where: string) => {
    const word = s.trim();
    if (KEYS.has(word) || /^(count|sum|avg|min|max|share):/.test(word) || /\((\w+)\)$/.test(word))
      if (KEYS.has(word.replace(/^.*\((\w+)\)$/, '$1').replace(/:.*/, '')))
        found.add(`${where}: ${word}`);
  };
  const root = screen.getByRole('complementary', { name: /Studio|Stüdyo/ }).parentElement!;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement!;
    if (!el.closest('code, pre, textarea, .font-mono')) look(el.textContent, el.tagName);
  }
  for (const el of root.querySelectorAll('[aria-label]'))
    for (const word of el.getAttribute('aria-label')!.split(/[\s:]+/))
      if (word.includes('_') && KEYS.has(word)) found.add(`name: ${word}`);
  return [...found].sort();
}

describe('names in the studio', () => {
  it('cover every setting, kind, type and value', () => {
    expect(
      loaded.diagnostics.map((d) => `${d.file}:${d.line} ${d.message} ${d.hint ?? ''}`),
    ).toEqual([]);
    const all: [NameGroup, readonly string[]][] = [
      ['set', [...PAGE_SETTINGS, ...Object.values(BLOCK_SETTINGS).flat()]],
      ['block', BLOCK_KINDS],
      ['type', FIELD_TYPES],
      ['op', OPS],
      ['fn', MEASURE_FNS],
      ['icon', ICON_NAMES],
      [
        'theme',
        [
          ...THEME_NEUTRALS,
          ...THEME_RADII,
          ...THEME_DENSITIES,
          ...THEME_SIDEBARS,
          ...THEME_FONTS,
          ...Object.keys(THEME_ACCENTS),
        ],
      ],
    ];
    for (const [group, keys] of all)
      for (const key of keys)
        for (const lang of ['en', 'tr'] as const)
          expect(studioName(group, key, lang), `${group}.${key}`).not.toBe(key);
  });

  const screens: [string, string[]][] = [
    ['/studio', []],
    ['/studio/object/job', []],
    ['/studio/view/job', ['all', 'one', 'wall', 'plan', 'sums', 'paper']],
    ['/studio/page/desk', []],
    ['/studio/app/settings', []],
    ['/studio/app/menu', []],
    ['/studio/app/theme', []],
    ['/studio/app/forms', []],
    ['/studio/app/signals', []],
  ];
  it.each(['en', 'tr'] as const)('leave no raw key on a screen: %s', async (lang) => {
    localStorage.setItem('specdesk.prefs', JSON.stringify({ lang, theme: 'light' }));
    for (const [path, tabs] of screens) {
      const source = fakeSource({
        model: loaded.model!,
        roles: ['boss'],
        signedIn: true,
        userLang: lang,
        studio: { ok: true, summary: 'ok', diagnostics: [] },
        studioFiles: { ...FILES },
      });
      render(<App source={source} initialPath={path} />);
      await screen.findByRole('complementary', { name: /Studio|Stüdyo/ });
      if (path !== '/studio')
        await screen.findByRole('button', { name: lang === 'tr' ? 'Kaydet' : 'Save' });
      // The settings of every field.
      if (path.includes('/object/'))
        for (const b of document.querySelectorAll<HTMLElement>('button[aria-expanded="false"]'))
          b.click();
      await waitFor(() => expect(rawKeys().join(' | '), path).toBe(''));
      for (const name of tabs) {
        const view = loaded.model!.views!.find((v) => v.name === name)!;
        await userEvent.click(
          screen.getByRole('tab', { name: new RegExp(`^${view.label[lang]!} \\(`) }),
        );
        expect(rawKeys().join(' | '), `${path} ${name}`).toBe('');
      }
      cleanup();
    }
  });
});
