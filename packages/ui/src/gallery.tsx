// SPDX-License-Identifier: AGPL-3.0-or-later
// Component gallery: the Vite entry until the app shell exists (faz-3/04).
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import { Button } from './components/button.js';
import { Badge, EmptyState, ErrorState, Spinner } from './components/feedback.js';
import { Checkbox, Input, Textarea } from './components/fields.js';
import { Select } from './components/select.js';
import { Dialog } from './components/overlays.js';

function Gallery() {
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(false);
  return (
    <div data-theme={dark ? 'dark' : 'light'} className="min-h-screen bg-bg p-8 text-text">
      <div className="mx-auto flex max-w-2xl flex-col gap-6">
        <div className="flex flex-wrap gap-2">
          <Button variant="primary">Primary</Button>
          <Button>Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger" onClick={() => setOpen(true)}>
            Delete
          </Button>
          <Button loading>Saving</Button>
          <Button onClick={() => setDark(!dark)}>Theme</Button>
        </div>
        <Input placeholder="Item code" />
        <Input invalid defaultValue="bad value" aria-label="Invalid" />
        <Textarea placeholder="Notes" />
        <Select
          aria-label="Unit"
          placeholder="Choose…"
          options={[
            { value: 'pcs', label: 'Pieces' },
            { value: 'kg', label: 'Kilogram' },
          ]}
        />
        <label className="flex items-center gap-2 text-sm">
          <Checkbox /> Active
        </label>
        <div className="flex gap-2">
          <Badge>Draft</Badge>
          <Badge tone="accent">Submitted</Badge>
          <Badge tone="success">Approved</Badge>
          <Badge tone="danger">Rejected</Badge>
          <Spinner />
        </div>
        <EmptyState action={<Button variant="primary">New</Button>} />
        <ErrorState lines={["item.item_code DV001 'item_code' is required"]} onRetry={() => {}} />
        <Dialog
          open={open}
          onOpenChange={setOpen}
          title="Delete record?"
          footer={<Button onClick={() => setOpen(false)}>Cancel</Button>}
        >
          This cannot be undone.
        </Dialog>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Gallery />
  </StrictMode>,
);
