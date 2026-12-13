// SPDX-License-Identifier: AGPL-3.0-or-later
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../components/button.js';
import { t } from '../i18n.js';
import type { PatchOp } from '../model/object-editor.js';
import { SourceError } from '../model/source.js';
import type { StudioDiagnostic, StudioFileText, StudioWriteResult } from '../model/studio.js';
import { useApp } from './context.js';

export interface StudioDraft {
  file: ReturnType<typeof useQuery<StudioFileText>>;
  ops: PatchOp[];
  /** Adds ops to the draft; a string is a problem shown as a notice. */
  add: (ops: PatchOp[] | string) => void;
  discard: () => void;
  /** Text after the ops (the file text when there are none). */
  text: string | undefined;
  /** Check messages of this file for `text`. */
  diagnostics: StudioDiagnostic[];
  /** Changes whenever `text` changes: key editors on it so inputs reset. */
  version: string;
  dryRun: StudioWriteResult | undefined;
  pendingCheck: boolean;
  save: () => Promise<void>;
  bar: React.JSX.Element;
}

/**
 * One studio file being edited (D-093): the file, the ops collected so far, a dry run of them
 * (new text + check messages), save with the file tag as base, and the conflict reload.
 */
export function useStudioDraft(path: string, checked: StudioDiagnostic[]): StudioDraft {
  const { source, lang } = useApp();
  const client = useQueryClient();
  const [ops, setOps] = useState<PatchOp[]>([]);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);

  const file = useQuery({
    queryKey: ['studio', 'file', path],
    queryFn: () => source.studioFile!(path),
  });
  const tag = file.data?.tag;
  const preview = useQuery({
    queryKey: ['studio', 'dry', path, tag, JSON.stringify(ops)],
    queryFn: () => source.studioPatch!(path, ops, { dryRun: true, ...(tag ? { base: tag } : {}) }),
    enabled: ops.length > 0 && tag !== undefined,
    placeholderData: (prev) => prev,
  });
  const dryRun = ops.length && preview.data ? preview.data : undefined;
  const previewError =
    ops.length && preview.isError
      ? preview.error instanceof SourceError && preview.error.status === 409
        ? t('studio.conflict', lang)
        : String(preview.error)
      : undefined;

  const add = (more: PatchOp[] | string) => {
    if (typeof more === 'string') return setNotice({ tone: 'error', text: more });
    if (!more.length) return;
    setNotice(null);
    setOps((o) => [...o, ...more]);
  };
  const save = async () => {
    setSaving(true);
    try {
      const r = await source.studioPatch!(path, ops, {
        dryRun: false,
        ...(tag ? { base: tag } : {}),
      });
      setOps([]);
      setNotice({
        tone: r.ok ? 'ok' : 'error',
        text: r.ok ? t('studio.saved', lang) : t('studio.savedErrors', lang),
      });
      await client.invalidateQueries({ queryKey: ['studio'] });
    } catch (e) {
      if (e instanceof SourceError && e.status === 409) setConflict(true);
      else setNotice({ tone: 'error', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
  };
  const reload = async () => {
    setOps([]);
    setConflict(false);
    setNotice(null);
    await client.invalidateQueries({ queryKey: ['studio'] });
  };

  const bar = (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {ops.length ? (
          <span className="text-sm text-muted">{t('studio.pending', lang, { n: ops.length })}</span>
        ) : null}
        <span className="flex-1" />
        <Button variant="ghost" disabled={!ops.length || saving} onClick={() => setOps([])}>
          {t('studio.discard', lang)}
        </Button>
        <Button
          disabled={!ops.length || conflict || preview.isFetching}
          loading={saving}
          onClick={() => void save()}
        >
          {t('action.save', lang)}
        </Button>
      </div>
      {conflict || previewError ? (
        <div role="alert" className="flex items-center gap-2 text-sm text-danger">
          <span>{conflict ? t('studio.conflict', lang) : previewError}</span>
          <Button variant="secondary" size="sm" onClick={() => void reload()}>
            {t('studio.reload', lang)}
          </Button>
        </div>
      ) : null}
      {notice ? (
        <p
          role="status"
          className={notice.tone === 'ok' ? 'text-sm text-success' : 'text-sm text-danger'}
        >
          {notice.text}
        </p>
      ) : null}
    </>
  );

  return {
    file,
    ops,
    add,
    discard: () => setOps([]),
    text: dryRun?.text ?? file.data?.text,
    diagnostics: dryRun ? dryRun.diagnostics.filter((d) => d.file === path) : checked,
    version: `${tag ?? ''}/${ops.length}`,
    dryRun,
    pendingCheck: preview.isFetching,
    save,
    bar,
  };
}
