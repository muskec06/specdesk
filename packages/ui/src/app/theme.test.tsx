// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const load = async (app: string) =>
  (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples', app))).model!;

/** The value of a token as the page computes it (the theme <style> over the defaults). */
const token = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

afterEach(() => cleanup());

describe('app theme (faz-12/01)', () => {
  it('renders two example apps with their own tokens', async () => {
    const seen: Record<string, string>[] = [];
    for (const [app, name] of [
      ['purchasing', 'Purchasing'],
      ['inventory', 'Inventory'],
    ] as const) {
      const model: SpecModel = await load(app);
      render(<App source={fakeSource({ model, roles: ['buyer'], signedIn: true })} />);
      await screen.findAllByText(name);
      seen.push({
        accent: token('--sd-accent'),
        bg: token('--sd-bg'),
        radius: token('--sd-radius'),
        row: token('--sd-row'),
      });
      cleanup();
    }
    expect(seen).toEqual([
      { accent: '#007685', bg: '#f6f7f9', radius: '12px', row: '' },
      { accent: '#bf3e05', bg: '#f8f7f5', radius: '4px', row: '32px' },
    ]);
  });

  it('brands the login page and shows the square icon before the logo', async () => {
    const model = await load('purchasing');
    const source = {
      ...fakeSource({ model, roles: ['buyer'] }),
      assetUrl: (p: string) => `/x/${p}`,
    };
    const { container } = render(<App source={source} />);
    // Beside the form and, on a phone, above it: the style sheet shows one of the two.
    expect(await screen.findAllByText('Purchasing')).toHaveLength(2);
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/x/assets/icon.png');
    expect(token('--sd-accent')).toBe('#007685');
  });
});
