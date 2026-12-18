// SPDX-License-Identifier: AGPL-3.0-or-later
import type { SpecModel } from '@specdesk/spec/browser';
import { describe, expect, it } from 'vitest';
import { loadComponentBundle, shareModules } from './component-bundle.js';

const model = (view: boolean) =>
  ({ components: [{ name: 'x', props: {}, data: false, view }] }) as unknown as SpecModel;

describe('component bundle loader (faz-12/04c)', () => {
  it('loads nothing until modules are shared or without views', async () => {
    await loadComponentBundle(model(true));
    expect(document.querySelector('link[href$="components.css"]')).toBeNull();
    shareModules({});
    await loadComponentBundle(model(false));
    expect(document.querySelector('link[href$="components.css"]')).toBeNull();
  });

  it('adds the stylesheet and reports a bundle that does not load', async () => {
    shareModules({});
    const warn = console.warn;
    const seen: string[] = [];
    console.warn = (m: string) => void seen.push(m);
    try {
      await loadComponentBundle(model(true), 'data:text/javascript,throw new Error("boom");//');
    } finally {
      console.warn = warn;
      delete (globalThis as { __specdesk?: unknown }).__specdesk;
    }
    expect(document.querySelector('link[rel="stylesheet"]')).not.toBeNull();
    expect(seen.join()).toMatch(/^app components did not load/);
  });
});
