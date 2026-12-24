// SPDX-License-Identifier: AGPL-3.0-or-later
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it } from 'vitest';
import { ErrorState } from './feedback.js';

it('says a missing rate as a sentence with a way to add it (faz-23/02b)', () => {
  const lines = [
    'quote.currency DA016 no rate for USD on 2026-11-30 (Q-1); rates are in exchange_rate',
  ];
  render(
    <MemoryRouter>
      <ErrorState lang="tr" title="Toplam" lines={lines} />
    </MemoryRouter>,
  );
  const box = screen.getByRole('alert');
  expect(box.textContent).toContain('USD için 30 Kas 2026 günü ya da öncesinden kur yok; Q-1');
  expect(box.textContent).not.toContain('DA016');
  expect(screen.getByRole('link', { name: 'Kuru ekle' }).getAttribute('href')).toBe(
    '/exchange_rate/new?currency=USD&date=2026-11-30',
  );
});
