// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { linkAllowed } from '../model/dashboard.js';
import { markdownLines, parseInline, parseMarkdown } from '../model/markdown.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

let model: SpecModel;

beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});

beforeEach(() => {
  localStorage.clear();
});

function source(roles: string[]) {
  return fakeSource({
    model,
    roles,
    signedIn: true,
    records: {
      purchase_order: [],
      purchase_request: [
        { id: 'r1', record_name: 'PR-1', version: 1, subject: 'Gloves', status: 'submitted' },
      ],
      supplier: [],
    },
  });
}

it('titles a page once when its text starts with a heading', async () => {
  render(<App source={source(['buyer'])} initialPath="/" />);
  expect(await screen.findByRole('heading', { name: 'Purchasing', level: 2 })).toBeTruthy();
  expect(screen.getByRole('heading', { level: 1 }).className).toBe('sr-only');
});

describe('markdown subset', () => {
  it('parses headings, paragraphs, lists and inline marks', () => {
    expect(parseMarkdown('# Hi\nsome **bold**\ntext\n\n- a\n- [b](/x)')).toEqual([
      { t: 'heading', level: 1, inline: [{ t: 'text', text: 'Hi' }] },
      {
        t: 'para',
        inline: [
          { t: 'text', text: 'some ' },
          { t: 'strong', text: 'bold' },
          { t: 'text', text: ' text' },
        ],
      },
      {
        t: 'list',
        items: [[{ t: 'text', text: 'a' }], [{ t: 'link', text: 'b', href: '/x' }]],
      },
    ]);
  });

  it('keeps HTML literal and drops unsafe link targets', () => {
    expect(
      parseInline('<b>x</b> [a](javascript:void) [c](//evil) [d](https://ok.example)'),
    ).toEqual([
      { t: 'text', text: '<b>x</b> a c ' },
      { t: 'link', text: 'd', href: 'https://ok.example' },
    ]);
  });

  it('renders as plain text lines', () => {
    expect(markdownLines('## Sub\n*it* `c`\n- [x](/p/home)')).toEqual([
      '=== Sub',
      'it c',
      '- x (/p/home)',
    ]);
  });
});

describe('custom page', () => {
  it('is the start screen when the app has a home page', async () => {
    render(<App source={source(['requester'])} initialPath="/" />);
    expect(await screen.findByRole('heading', { name: 'Home', level: 1 })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Purchasing' })).toBeTruthy();
    expect(screen.getByText('request').tagName).toBe('STRONG');
    expect(screen.getByRole('link', { name: 'approvals' }).getAttribute('href')).toBe(
      '/purchase_request?status=submitted',
    );
    const nav = screen.getByRole('navigation', { name: 'Shortcuts' });
    const urgent = within(nav).getByRole('link', { name: 'Urgent request' });
    expect(urgent.className).toContain('bg-accent');
    await userEvent.click(urgent);
    expect(await screen.findByRole('heading', { name: 'New Purchase Request' })).toBeTruthy();
    expect((screen.getByLabelText('Reason') as HTMLTextAreaElement).value).toBe('Urgent');
  });

  it('hides links the user cannot follow', async () => {
    expect(linkAllowed(model, '/purchase_request/new?reason=x', ['approver'])).toBe(false);
    expect(linkAllowed(model, '/purchase_request?status=submitted', ['approver'])).toBe(true);
    expect(linkAllowed(model, '/nope', ['approver'])).toBe(false);
    render(<App source={source(['approver'])} initialPath="/p/home" />);
    const nav = await screen.findByRole('navigation', { name: 'Shortcuts' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Overview']);
  });

  it('lists pages in the command palette', async () => {
    render(<App source={source(['buyer'])} initialPath="/purchase_order" />);
    await screen.findByRole('heading', { name: 'Purchase Order' });
    await userEvent.keyboard('{Control>}k{/Control}');
    await userEvent.type(await screen.findByRole('combobox'), 'overview');
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { name: 'Overview', level: 1 })).toBeTruthy();
  });
});
