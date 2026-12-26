// SPDX-License-Identifier: AGPL-3.0-or-later
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button, IconButton } from './button.js';
import { Badge, EmptyState, ErrorState, Spinner } from './feedback.js';
import { Checkbox, Input, Textarea } from './fields.js';
import { Select } from './select.js';
import { Dialog, DropdownMenu } from './overlays.js';

describe('Button', () => {
  it('clicks by mouse and keyboard, and is a plain button by default', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);
    const b = screen.getByRole('button', { name: 'Save' });
    expect(b.getAttribute('type')).toBe('button');
    await userEvent.click(b);
    b.focus();
    await userEvent.keyboard('{Enter}');
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('is disabled and busy while loading', async () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Save
      </Button>,
    );
    const b = screen.getByRole('button', { name: 'Save' });
    expect(b).toHaveProperty('disabled', true);
    expect(b.getAttribute('aria-busy')).toBe('true');
    await userEvent.click(b);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('renders a link with button styles via asChild', () => {
    render(
      <Button asChild variant="primary">
        <a href="/x">Go</a>
      </Button>,
    );
    const a = screen.getByRole('link', { name: 'Go' });
    expect(a.className).toContain('bg-accent');
  });

  it('gives icon buttons an accessible name', () => {
    render(<IconButton aria-label="Delete row" icon="×" />);
    expect(screen.getByRole('button', { name: 'Delete row' })).toBeTruthy();
  });
});

describe('fields', () => {
  it('marks invalid inputs for assistive technology', async () => {
    render(
      <>
        <label htmlFor="code">Code</label>
        <Input id="code" invalid defaultValue="" />
        <Textarea aria-label="Notes" />
      </>,
    );
    const input = screen.getByLabelText('Code');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    await userEvent.type(input, 'B-10');
    expect((input as HTMLInputElement).value).toBe('B-10');
    expect(screen.getByRole('textbox', { name: 'Notes' }).getAttribute('aria-invalid')).toBeNull();
  });

  it('picks a select option with the keyboard', async () => {
    function Pick() {
      const [v, setV] = useState('pcs');
      return (
        <>
          <Select
            aria-label="Unit"
            value={v}
            onValueChange={setV}
            options={[
              { value: 'pcs', label: 'Pieces' },
              { value: 'kg', label: 'Kilogram' },
            ]}
          />
          <output>{v}</output>
        </>
      );
    }
    render(<Pick />);
    const trigger = screen.getByRole('combobox', { name: 'Unit' });
    expect(trigger.textContent).toContain('Pieces');
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(await screen.findByRole('option', { name: 'Kilogram' }));
    expect(screen.getByRole('status').textContent).toBe('kg');
  });

  it('toggles a checkbox with space', async () => {
    const onChange = vi.fn();
    render(<Checkbox aria-label="Active" onCheckedChange={onChange} />);
    const box = screen.getByRole('checkbox', { name: 'Active' });
    box.focus();
    await userEvent.keyboard(' ');
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

describe('overlays', () => {
  it('opens a dialog with a title and closes it with Escape', async () => {
    function D() {
      const [open, setOpen] = useState(true);
      return (
        <Dialog
          open={open}
          onOpenChange={setOpen}
          title="Delete record?"
          footer={<Button>OK</Button>}
        >
          This cannot be undone.
        </Dialog>
      );
    }
    render(<D />);
    expect(screen.getByRole('dialog', { name: 'Delete record?' })).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('runs a menu item', async () => {
    const onSelect = vi.fn();
    render(
      <DropdownMenu
        trigger={<Button>More</Button>}
        items={[{ label: 'Delete', onSelect, danger: true }]}
      />,
    );
    screen.getByRole('button', { name: 'More' }).focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    expect(onSelect).toHaveBeenCalled();
  });
});

describe('feedback', () => {
  it('labels spinners and translates states', () => {
    render(
      <>
        <Spinner />
        <EmptyState lang="tr" />
        <Badge tone="success">Approved</Badge>
      </>,
    );
    expect(screen.getByRole('status', { name: 'Loading…' })).toBeTruthy();
    expect(screen.getByText('Henüz kayıt yok')).toBeTruthy();
    expect(screen.getByText('Approved').className).toContain('text-success');
  });

  it('lists error lines and offers a retry', async () => {
    const onRetry = vi.fn();
    render(
      <ErrorState lines={["item.item_code DV001 'item_code' is required"]} onRetry={onRetry} />,
    );
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('DV001');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });
});
