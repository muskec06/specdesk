// SPDX-License-Identifier: AGPL-3.0-or-later
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../components/button.js';
import { Spinner } from '../components/feedback.js';
import { t } from '../i18n.js';
import { SourceError } from '../model/source.js';
import type { StudioDiagnostic } from '../model/studio.js';
import { useApp } from './context.js';
import { useDiskTag } from './studio-draft.js';

/**
 * YAML source of one spec file (Phase 7/08): a plain text area, a check of the unsaved text
 * with located messages, and save with the file tag; writes by others are noticed (D-101).
 */
export function SourceEditor({ path, checked }: { path: string; checked: StudioDiagnostic[] }) {
  const { source, lang } = useApp();
  const client = useQueryClient();
  const area = useRef<HTMLTextAreaElement>(null);
  const file = useQuery({
    queryKey: ['studio', 'file', path],
    queryFn: () => source.studioFile!(path),
  });
  const [text, setText] = useState<string | undefined>();
  const [base, setBase] = useState<string | undefined>();
  const [diagnostics, setDiagnostics] = useState<StudioDiagnostic[] | undefined>();
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const diskTag = useDiskTag(path);

  const loaded = file.data;
  const dirty = text !== undefined && loaded !== undefined && text !== loaded.text;
  // Take the file text when it loads or changes and nothing is typed over it.
  useEffect(() => {
    if (loaded && (!dirty || base === undefined)) {
      setText(loaded.text);
      setBase(loaded.tag);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded?.tag]);
  const { refetch } = file;
  useEffect(() => {
    if (diskTag && loaded && diskTag !== loaded.tag) void refetch();
  }, [diskTag, loaded, refetch]);
  const outdated = conflict || (dirty && loaded !== undefined && base !== loaded.tag);

  if (file.isPending || text === undefined) return <Spinner label={t('state.loading', lang)} />;
  if (file.isError) return <p className="text-sm text-danger">{String(file.error)}</p>;

  const write = async (dryRun: boolean) => {
    setBusy(true);
    setNotice(null);
    try {
      const r = await source.studioWrite!(path, text, {
        dryRun,
        ...(base ? { base } : {}),
      });
      setDiagnostics(r.diagnostics.filter((d) => d.file === path));
      if (dryRun)
        setNotice({
          ok: r.ok,
          text: r.ok ? t('studio.checkOk', lang) : t('studio.checkFailed', lang),
        });
      else {
        setBase(r.tag);
        setNotice({
          ok: r.ok,
          text: r.ok ? t('studio.saved', lang) : t('studio.savedErrors', lang),
        });
        await client.invalidateQueries({ queryKey: ['studio'] });
      }
    } catch (e) {
      if (e instanceof SourceError && e.status === 409) setConflict(true);
      else setNotice({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };
  const resolve = (keep: boolean) => {
    setConflict(false);
    setBase(loaded!.tag);
    if (!keep) {
      setText(loaded!.text);
      setDiagnostics(undefined);
    }
  };
  const goto = (line: number) => {
    const el = area.current;
    if (!el) return;
    const lines = text.split('\n');
    const start = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
    el.focus();
    el.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
  };
  const shown = diagnostics ?? checked;

  return (
    <section aria-label={t('studio.source', lang)} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {dirty ? <span className="text-sm text-muted">{t('studio.unsavedText', lang)}</span> : null}
        <span className="flex-1" />
        <Button
          variant="ghost"
          disabled={!dirty || busy}
          onClick={() => {
            setText(loaded!.text);
            setDiagnostics(undefined);
          }}
        >
          {t('studio.discard', lang)}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => void write(true)}>
          {t('studio.checkText', lang)}
        </Button>
        <Button disabled={!dirty || outdated} loading={busy} onClick={() => void write(false)}>
          {t('action.save', lang)}
        </Button>
      </div>
      {outdated ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-danger">
          <span>{t('studio.conflict', lang)}</span>
          <Button variant="secondary" size="sm" onClick={() => resolve(true)}>
            {t('studio.keepMine', lang)}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => resolve(false)}>
            {t('studio.takeTheirs', lang)}
          </Button>
        </div>
      ) : null}
      {notice ? (
        <p role="status" className={notice.ok ? 'text-sm text-success' : 'text-sm text-danger'}>
          {notice.text}
        </p>
      ) : null}
      <textarea
        ref={area}
        aria-label={t('studio.yaml', lang, { path })}
        value={text}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        rows={Math.min(40, Math.max(12, text.split('\n').length + 1))}
        className="w-full rounded-sd-sm border border-border bg-surface p-2 font-mono text-xs"
      />
      {shown.length ? (
        <ul aria-label={t('studio.messages', lang)} className="flex flex-col gap-1 text-sm">
          {shown.map((d, i) => (
            <li key={i}>
              <button
                type="button"
                className="text-left hover:underline"
                onClick={() => goto(d.line)}
              >
                <span className="font-mono">
                  {d.file}:{d.line} {d.code}
                </span>{' '}
                {d.message} <span className="text-muted">{d.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
