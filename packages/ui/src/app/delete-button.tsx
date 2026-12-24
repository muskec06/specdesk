// SPDX-License-Identifier: AGPL-3.0-or-later
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../components/button.js';
import { Dialog } from '../components/overlays.js';
import { t } from '../i18n-studio.js';
import { SourceError } from '../model/source.js';
import { useApp } from './context.js';

/** Deletes a thing of the spec after a question, then goes back to the studio's start. */
export function DeleteButton({
  name,
  hint,
  onDelete,
}: {
  name: string;
  /** What goes with it. */
  hint: string;
  onDelete: () => Promise<unknown>;
}) {
  const { lang, reloadModel } = useApp();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async () => {
    setBusy(true);
    setError('');
    try {
      await onDelete();
      void navigate('/studio');
      await reloadModel();
      await client.invalidateQueries({ queryKey: ['studio'] });
    } catch (e) {
      setError(e instanceof SourceError ? (e.issues[0]?.message ?? e.message) : String(e));
      setBusy(false);
    }
  };
  const title = t('studio.deleteName', lang, { name });
  return (
    <>
      <Button
        variant="danger-quiet"
        size="sm"
        onClick={() => {
          setError('');
          setOpen(true);
        }}
      >
        {title}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={title}
        description={hint}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t('action.cancel', lang)}
            </Button>
            <Button variant="danger" loading={busy} onClick={() => void run()}>
              {t('action.delete', lang)}
            </Button>
          </>
        }
      >
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </Dialog>
    </>
  );
}
