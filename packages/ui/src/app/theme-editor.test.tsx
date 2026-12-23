// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { accentProblem, loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { themeOf, themeOps } from '../model/theme-editor.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const APP = resolve(import.meta.dirname, '../../../../examples/purchasing');
const appYaml = readFileSync(resolve(APP, 'app.yaml'), 'utf8');
let model: SpecModel;

beforeAll(async () => {
  // Its own chunk: load it here, not within a find's second.
  await import('./studio.js');
  model = (await loadSpecDir(APP)).model!;
});
beforeEach(() => {
  localStorage.clear();
});

describe('theme editor model', () => {
  it('reads the theme and turns edits into ops', () => {
    const theme = themeOf(appYaml);
    expect(theme).toEqual({
      accent: 'teal',
      neutral: 'slate',
      radius: 'large',
      logo: 'assets/logo.svg',
      logo_dark: 'assets/logo-dark.svg',
      icon: 'assets/icon.png',
    });
    expect(themeOf('app: x\n')).toEqual({});
    expect(themeOps(theme, 'accent', 'red')).toEqual([{ at: 'theme.accent', set: 'red' }]);
    expect(themeOps(theme, 'accent', 'teal')).toEqual([]);
    expect(themeOps(theme, 'radius', '')).toEqual([{ at: 'theme.radius', remove: true }]);
    expect(themeOps({}, 'font', 'serif')).toEqual([{ at: 'theme', set: { font: 'serif' } }]);
    expect(themeOps({ font: 'serif' }, 'font', '')).toEqual([{ at: 'theme', remove: true }]);
  });
});

describe('theme editor screen', () => {
  it('previews a change, saves it and reports a low-contrast accent', async () => {
    const files = { 'app.yaml': appYaml };
    const source = fakeSource({
      model,
      roles: ['buyer'],
      signedIn: true,
      studio: { ok: true, summary: 'ok purchasing', diagnostics: [] },
      studioFiles: files,
      // The real loader's theme check, on app.yaml alone.
      studioDiagnose: (path, text) => {
        const p = accentProblem(themeOf(text).accent ?? 'blue');
        return p ? [{ file: path, line: 3, code: 'TH002', message: 'low', hint: p.step }] : [];
      },
    });
    render(<App source={source} initialPath="/studio/app/theme" />);
    const region = await screen.findByRole('region', { name: 'Theme' });
    const preview = within(region).getByRole('group', { name: 'Theme preview' });
    const light = () =>
      (preview.querySelector('[data-preview="light"]') as HTMLElement).style.getPropertyValue(
        '--sd-accent',
      );
    expect(light()).toBe('#007685');

    await userEvent.selectOptions(within(region).getByRole('combobox', { name: 'Accent' }), 'red');
    await waitFor(() => expect(light()).toBe('#c92a2a'));
    await waitFor(() =>
      expect(within(region).getByRole('button', { name: 'Save' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
    await userEvent.click(within(region).getByRole('button', { name: 'Save' }));
    expect(await within(region).findByText('Saved.')).toBeTruthy();
    expect(themeOf(files['app.yaml']).accent).toBe('red');

    const hex = within(region).getByRole('textbox', { name: 'Accent color (#rrggbb)' });
    await userEvent.type(hex, '#f2c94c');
    await userEvent.tab();
    expect(await within(region).findByText(/TH002/)).toBeTruthy();
  });
});
