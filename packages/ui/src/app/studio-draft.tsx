// SPDX-License-Identifier: AGPL-3.0-or-later
import { cn } from '../cn.js';
import { CARD } from './studio-parts.js';
import type { SpecModel } from '@specdesk/spec/browser';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Button } from '../components/button.js';
import { NativeSelect } from '../components/fields.js';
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
/** How often the studio asks for the file tags to notice writes by agents or git (D-101). */
export const studioWatch = { ms: 3000 };

/** Tag of `path` on disk, polled; undefined until known or when the file is gone. */
export function useDiskTag(path: string): string | undefined {
  const { source } = useApp();
  const files = useQuery({
    queryKey: ['studio', 'files'],
    queryFn: () => source.studioFiles!(),
    enabled: Boolean(source.studioFiles),
    refetchInterval: studioWatch.ms,
  });
  return files.data?.find((f) => f.path === path)?.tag;
}

/** The roles of the saved spec, also those the running app gets with the next apply. */
export function useSpecRoles(): string[] {
  const { source, model } = useApp();
  const q = useQuery({
    queryKey: ['studio', 'check'],
    queryFn: () => source.studioCheck!(),
    enabled: Boolean(source.studioCheck),
  });
  return q.data?.roles ?? model.app.roles;
}

/**
 * What the editors choose from: the spec as saved, with objects and fields the running app gets
 * with the next apply (faz-21/05). While the files do not load, the last one that did.
 */
export function useSpecModel(): SpecModel {
  const { source, model, me } = useApp();
  const client = useQueryClient();
  const queryKey = ['studio', 'model'];
  const q = useQuery({
    queryKey,
    queryFn: async () =>
      (await source.studioModel!()) ?? client.getQueryData<SpecModel | null>(queryKey) ?? null,
    enabled: Boolean(me.studio && source.studioModel),
  });
  return q.data ?? model;
}

export function useStudioDraft(path: string, checked: StudioDiagnostic[]): StudioDraft {
  const { source, lang, reloadModel } = useApp();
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
  const diskTag = useDiskTag(path);
  // Written elsewhere (agent, git, another tab): reload, or ask when there are unsaved edits.
  const changed = diskTag !== undefined && tag !== undefined && diskTag !== tag && !saving;
  const { refetch } = file;
  useEffect(() => {
    if (changed && !ops.length) void refetch();
  }, [changed, ops.length, refetch]);
  const outdated = conflict || (changed && ops.length > 0);
  const preview = useQuery({
    queryKey: ['studio', 'dry', path, tag, JSON.stringify(ops)],
    queryFn: () => source.studioPatch!(path, ops, { dryRun: true, ...(tag ? { base: tag } : {}) }),
    enabled: ops.length > 0 && tag !== undefined,
    placeholderData: (prev) => prev,
  });
  const dryRun = ops.length && preview.data ? preview.data : undefined;
  const stale = preview.error instanceof SourceError && preview.error.status === 409;
  const previewError = ops.length && preview.isError && !stale ? String(preview.error) : undefined;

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
      // The server may serve the new views now (no migration due): load the model again
      // before saying "saved", so the notice means the app shows the change.
      await reloadModel();
      setNotice({
        tone: r.ok ? 'ok' : 'error',
        text: r.ok ? t('studio.saved', lang) : t('studio.savedErrors', lang),
      });
    } catch (e) {
      if (e instanceof SourceError && e.status === 409) setConflict(true);
      else setNotice({ tone: 'error', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
  };
  /** Takes the file on disk; `keep` re-applies the unsaved edits on top of it. */
  const reload = async (keep: boolean) => {
    if (!keep) setOps([]);
    setConflict(false);
    setNotice(null);
    await client.invalidateQueries({ queryKey: ['studio'] });
  };

  const bar = (
    <div className="sticky top-2 z-10 flex flex-col gap-2 sd-card px-4 py-2">
      <div className="flex flex-wrap items-center gap-2">
        {ops.length || !notice ? (
          <span className="text-sm text-muted">
            {ops.length
              ? t('studio.pending', lang, { n: ops.length })
              : t('studio.nothingPending', lang)}
          </span>
        ) : null}
        {notice ? (
          <p
            role="status"
            className={notice.tone === 'ok' ? 'text-sm text-success' : 'text-sm text-danger'}
          >
            {notice.text}
          </p>
        ) : null}
        <span className="flex-1" />
        <Button variant="ghost" disabled={!ops.length || saving} onClick={() => setOps([])}>
          {t('studio.discard', lang)}
        </Button>
        <Button
          variant={ops.length ? 'primary' : 'secondary'}
          disabled={!ops.length || outdated || stale || preview.isFetching}
          loading={saving}
          onClick={() => void save()}
        >
          {t('action.save', lang)}
        </Button>
      </div>
      {outdated || (stale && ops.length) ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-danger">
          <span>{t('studio.conflict', lang)}</span>
          <Button variant="secondary" size="sm" onClick={() => void reload(true)}>
            {t('studio.keepMine', lang)}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void reload(false)}>
            {t('studio.takeTheirs', lang)}
          </Button>
        </div>
      ) : previewError ? (
        <p role="alert" className="text-sm text-danger">
          {previewError}
        </p>
      ) : null}
    </div>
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

/** How long the studio waits after an edit before it asks for a new preview. */
export const previewDelay = { ms: 250 };

/**
 * Text preview of `route` with the draft's edits. A preview renders the whole screen on the
 * server, so only one runs at a time and edits made meanwhile share the next one (faz-19/03b).
 */
export function StudioPreview({
  path,
  d,
  route,
}: {
  path: string;
  d: StudioDraft;
  route: string | undefined;
}) {
  const { source, lang } = useApp();
  const roles = useSpecRoles();
  const [as, setAs] = useState('');
  const tag = d.file.data?.tag;
  const want = tag && route ? { tag, ops: d.ops, route, as } : undefined;
  const [asked, setAsked] = useState(want);
  const preview = useQuery({
    queryKey: [
      'studio',
      'preview',
      path,
      asked?.tag,
      JSON.stringify(asked?.ops),
      asked?.route,
      asked?.as,
    ],
    queryFn: () => source.studioPreview!(path, asked!.ops, asked!.route, asked!.as || undefined),
    enabled: Boolean(asked && source.studioPreview),
    // The text before the edit stays while its successor renders; another screen's does not.
    placeholderData: (prev, was) =>
      was?.queryKey[5] === asked?.route && was?.queryKey[6] === asked?.as ? prev : undefined,
  });
  const key = JSON.stringify(want);
  const due = key !== JSON.stringify(asked) && !d.pendingCheck && !preview.isFetching;
  useEffect(() => {
    if (!due) return;
    const timer = setTimeout(
      () => setAsked(key ? (JSON.parse(key) as typeof want) : undefined),
      previewDelay.ms,
    );
    return () => clearTimeout(timer);
  }, [due, key]);
  if (!route || !source.studioPreview) return null;
  const shown = asked?.route === route && asked.as === as ? preview : undefined;
  return (
    <figure className={cn(CARD, 'flex flex-col gap-3')}>
      <figcaption className="flex flex-wrap items-center gap-2 text-sm font-medium">
        {t('studio.preview', lang)} <code className="text-muted">{route}</code>
        <NativeSelect
          aria-label={t('studio.viewAs', lang)}
          value={as}
          onChange={(e) => setAs(e.target.value)}
          className="w-auto min-w-48 font-normal"
        >
          <option value="">{t('studio.viewAsAll', lang)}</option>
          {roles.map((r) => (
            <option key={r} value={r}>
              {t('studio.viewAsRole', lang, { role: r })}
            </option>
          ))}
        </NativeSelect>
      </figcaption>
      <pre
        aria-label={t('studio.preview', lang)}
        className="overflow-auto rounded-sd-sm bg-surface-2 p-2 text-xs"
      >
        {shown?.data?.text ?? (shown?.isError ? String(shown.error) : '…')}
      </pre>
    </figure>
  );
}
