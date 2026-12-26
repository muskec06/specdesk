// SPDX-License-Identifier: AGPL-3.0-or-later
import { act, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { lazyPage, partsComing } from './lazy-page.js';

const Hello = ({ name }: { name: string }) => <p>Hello {name}</p>;

it('shows a ring until the part is there, and is known to be waited for', async () => {
  let come!: () => void;
  const Page = lazyPage<{ name: string }>(() => new Promise((done) => (come = () => done(Hello))));
  render(<Page name="Ada" />);
  expect(screen.getByRole('status')).toBeTruthy();
  expect(partsComing()).toBe(true);
  await act(async () => come());
  expect(await screen.findByText('Hello Ada')).toBeTruthy();
  expect(partsComing()).toBe(false);
});

it('draws a part fetched ahead at once, and fetches it one time', async () => {
  const load = vi.fn(() => Promise.resolve(Hello));
  const Page = lazyPage<{ name: string }>(load);
  await Promise.all([Page.ahead(), Page.ahead()]);
  render(<Page name="Ada" />);
  expect(screen.getByText('Hello Ada')).toBeTruthy();
  expect(load).toHaveBeenCalledTimes(1);
});

it('asks again for a part that did not come ahead of time', async () => {
  const load = vi.fn(() => Promise.resolve(Hello));
  load.mockRejectedValueOnce(new Error('no network'));
  const Page = lazyPage<{ name: string }>(load);
  await Page.ahead();
  render(<Page name="Ada" />);
  expect(await screen.findByText('Hello Ada')).toBeTruthy();
});

it('leaves the place empty where a ring would only be noise', () => {
  const Page = lazyPage(() => new Promise<() => null>(() => undefined), 'nothing');
  const { container } = render(<Page />);
  expect(container.textContent).toBe('');
  expect(screen.queryByRole('status')).toBeNull();
});
