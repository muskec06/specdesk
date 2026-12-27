// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';
import { studioWatch } from './studio-draft.js';

const APP = resolve(import.meta.dirname, '../../../../examples/purchasing');
const itemYaml = readFileSync(resolve(APP, 'objects/item.yaml'), 'utf8');
let model: SpecModel;
const watch = studioWatch.ms;

beforeAll(async () => {
  model = (await loadSpecDir(APP)).model!;
  studioWatch.ms = 50;
  // The studio is its own chunk: load it here, not within a find's second.
  await import('./studio.js');
});
afterAll(() => {
  studioWatch.ms = watch;
});
beforeEach(() => {
  localStorage.clear();
});

function setup(files: Record<string, string>) {
  const source = fakeSource({
    model,
    roles: ['buyer'],
    signedIn: true,
    studio: { ok: true, summary: 'ok purchasing', diagnostics: [] },
    studioFiles: files,
    studioDiagnose: (path, text) =>
      /type: nope/.test(text)
        ? [
            {
              file: path,
              line: text.split('\n').findIndex((l) => l.includes('type: nope')) + 1,
              code: 'SD003',
              message: "unknown field type 'nope'",
              hint: 'types: text, int, …',
            },
          ]
        : [],
  });
  render(<App source={source} initialPath="/studio/object/item" />);
  return source;
}

describe('studio file watch', () => {
  it('reloads a file an agent wrote when nothing is unsaved', async () => {
    const files = { 'objects/item.yaml': itemYaml };
    const source = setup(files);
    const fields = await screen.findByRole('region', { name: 'Fields' });
    source.studioExternalWrite!(
      'objects/item.yaml',
      itemYaml.replace('  active:', '  weight: { type: decimal }\n  active:'),
    );
    expect(await within(fields).findByText('weight', { selector: 'td' })).toBeTruthy();
    expect(within(fields).queryByRole('alert')).toBeNull();
  });

  it('asks when the agent writes during an edit; take theirs drops the edit', async () => {
    const files = { 'objects/item.yaml': itemYaml };
    const source = setup(files);
    const fields = await screen.findByRole('region', { name: 'Fields' });
    await userEvent.click(within(fields).getByRole('checkbox', { name: 'active Required' }));
    expect(await within(fields).findByText('1 unsaved change')).toBeTruthy();
    source.studioExternalWrite!(
      'objects/item.yaml',
      itemYaml.replace('  active:', '  weight: { type: decimal }\n  active:'),
    );
    const alert = await within(fields).findByRole('alert');
    expect(alert.textContent).toMatch(/changed on disk/);
    expect(within(fields).getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
    await userEvent.click(within(alert).getByRole('button', { name: 'Take theirs' }));
    expect(await within(fields).findByText('weight', { selector: 'td' })).toBeTruthy();
    await waitFor(() => expect(within(fields).queryByRole('alert')).toBeNull());
    expect(within(fields).queryByText('1 unsaved change')).toBeNull();
  });
});

describe('text typed in a box of the studio (faz-30/02b)', () => {
  it('stays when the file is read again before the box is left', async () => {
    const files = { 'objects/item.yaml': itemYaml };
    const source = setup(files);
    const fields = await screen.findByRole('region', { name: 'Fields' });
    const box = () => within(fields).getByRole('textbox', { name: 'item_name Label' });
    await userEvent.clear(box());
    await userEvent.type(box(), 'Item no');
    source.studioExternalWrite!(
      'objects/item.yaml',
      itemYaml.replace('  active:', '  weight: { type: decimal }\n  active:'),
    );
    expect(await within(fields).findByText('weight', { selector: 'td' })).toBeTruthy();
    expect(box()).toHaveProperty('value', 'Item no');
    await userEvent.tab();
    const save = within(fields).getByRole('button', { name: 'Save' });
    expect(await within(fields).findByText('1 unsaved change')).toBeTruthy();
    await waitFor(() => expect(save).toHaveProperty('disabled', false));
    await userEvent.click(save);
    expect(await within(fields).findByText('Saved.')).toBeTruthy();
    expect(files['objects/item.yaml']).toContain('Item no');
    expect(files['objects/item.yaml']).toContain('weight');
  });
});

describe('studio source tab', () => {
  it('checks and saves the YAML text, with located messages', async () => {
    const files = { 'objects/item.yaml': itemYaml };
    setup(files);
    await screen.findByRole('region', { name: 'Fields' });
    await userEvent.click(screen.getByRole('tab', { name: 'Source' }));
    const src = await screen.findByRole('region', { name: 'Source' });
    const area = within(src).getByRole('textbox', { name: 'YAML of objects/item.yaml' });
    expect((area as HTMLTextAreaElement).value).toBe(itemYaml);
    const bad = itemYaml.replace('  active:', '  odd: { type: nope }\n  active:');
    await userEvent.clear(area);
    await userEvent.click(area);
    await userEvent.paste(bad);
    await userEvent.click(within(src).getByRole('button', { name: 'Check' }));
    const msgs = await within(src).findByRole('list', { name: 'Check messages' });
    const line = bad.split('\n').findIndex((l) => l.includes('type: nope')) + 1;
    expect(msgs.textContent).toContain(`objects/item.yaml:${line} SD003 unknown field type 'nope'`);
    expect(files['objects/item.yaml']).toBe(itemYaml);
    await userEvent.click(within(msgs).getByRole('button'));
    expect((area as HTMLTextAreaElement).selectionStart).toBe(bad.indexOf('  odd:'));

    const good = bad.replace('type: nope', 'type: text');
    await userEvent.clear(area);
    await userEvent.click(area);
    await userEvent.paste(good);
    await userEvent.click(within(src).getByRole('button', { name: 'Save' }));
    expect(await within(src).findByText('Saved.')).toBeTruthy();
    expect(files['objects/item.yaml']).toBe(good);
    await userEvent.click(screen.getByRole('tab', { name: 'Editor' }));
    const fields = await screen.findByRole('region', { name: 'Fields' });
    expect(within(fields).getByText('odd', { selector: 'td' })).toBeTruthy();
  });

  it('asks when the file changes on disk under unsaved text', async () => {
    const files = { 'objects/item.yaml': itemYaml };
    const source = setup(files);
    await screen.findByRole('region', { name: 'Fields' });
    await userEvent.click(screen.getByRole('tab', { name: 'Source' }));
    const src = await screen.findByRole('region', { name: 'Source' });
    const area = within(src).getByRole('textbox', { name: 'YAML of objects/item.yaml' });
    await userEvent.type(area, '# mine\n');
    source.studioExternalWrite!('objects/item.yaml', `# theirs\n${itemYaml}`);
    const alert = await within(src).findByRole('alert');
    await userEvent.click(within(alert).getByRole('button', { name: 'Keep my edits' }));
    await userEvent.click(within(src).getByRole('button', { name: 'Save' }));
    expect(await within(src).findByText('Saved.')).toBeTruthy();
    expect(files['objects/item.yaml']).toMatch(/# mine\n$/);
    expect(files['objects/item.yaml']).not.toMatch(/# theirs/);
  });
});
