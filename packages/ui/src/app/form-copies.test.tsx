// SPDX-License-Identifier: AGPL-3.0-or-later
/** A copy that follows (D-284) changes with the link while the form is open, and nobody types it. */
import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { loadSpec } from '@specdesk/spec';
import { expect, it } from 'vitest';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const { model, diagnostics } = loadSpec([
  { path: 'app.yaml', text: 'app: fc\ncurrency: EUR\nroles: [office]\n' },
  {
    path: 'objects/course.yaml',
    text: 'object: course\ntitle_field: name\nfields: { name: text, price: money }\npermissions: { office: all }\n',
  },
  {
    path: 'objects/booking.yaml',
    text: `object: booking
fields:
  course: { type: link, to: course }
  course_name: { type: text, fetch: course.name, live: true }
  price: { type: money, fetch: course.price }
  yoga: { type: bool, computed: course_name = 'Yoga' }
permissions: { office: all }
`,
  },
]);

it('follows the link, and only the link', async () => {
  expect(diagnostics).toEqual([]);
  const source = fakeSource({
    model: model!,
    roles: ['office'],
    signedIn: true,
    records: {
      course: [
        { id: 'c1', record_name: 'c1', version: 1, name: 'Yoga', price: '10.00' },
        { id: 'c2', record_name: 'c2', version: 1, name: 'Chess', price: '20.00' },
      ],
      booking: [],
    },
  });
  render(<App source={source} initialPath="/booking/new" />);
  await screen.findByRole('heading', { name: 'New Booking' });
  const text = (id: string) => document.getElementById(id)?.textContent;
  const pick = async (name: string) => {
    const box = screen.getByRole('combobox', { name: 'Course' });
    await userEvent.click(box);
    await userEvent.click(await screen.findByRole('option', { name: new RegExp(name) }));
  };
  expect(screen.queryByRole('textbox', { name: 'Course name' })).toBeNull();
  const shows = (name: string, yoga: string) =>
    waitFor(() => {
      expect(text('f-course_name')).toBe(name);
      expect(text('f-yoga')).toBe(yoga);
    });
  await pick('Yoga');
  await shows('Yoga', 'Yes');
  // Without a link there is nothing to say; the plain copy stays.
  await userEvent.click(screen.getByRole('button', { name: 'Clear Yoga' }));
  await waitFor(() => {
    expect(text('f-course_name')).not.toBe('Yoga');
  });
  await pick('Chess');
  await shows('Chess', 'No');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => {
    // The plain copy kept the first price; the followed one is not sent.
    expect(source.writes).toEqual(['insert booking {"course":"c2","price":"10.00"}']);
  });
});
