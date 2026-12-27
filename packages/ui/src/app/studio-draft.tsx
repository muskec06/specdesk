// SPDX-License-Identifier: AGPL-3.0-or-later
import { cn } from '../cn.js';
import { CARD } from './studio-parts.js';
import type { SpecModel } from '@specdesk/spec/browser';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '../components/button.js';
import { Spinner } from '../components/feedback.js';
import { NativeSelect } from '../components/fields.js';
import { t } from '../i18n-studio.js';
import type { PatchOp } from '../model/object-editor.js';
import { PREVIEW_PATH, heard, type PreviewAsk, type PreviewSays } from '../model/preview.js';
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
  /** Changes with `text`, not before it: key editors on it so inputs reset. */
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

/**
 * A text box gives its edit when it loses the focus, which is in the middle of the click that takes
 * the focus away. Drawing the editor again there replaces the button under the pointer and the click
 * is lost (faz-27/03), so edits wait until the pointer is up and the click is through.
 */
function useHeldEdits(give: (ops: PatchOp[]) => void) {
  const down = useRef(false);
  const waiting = useRef<PatchOp[]>([]);
  // Something is typed that is not an edit yet: Save must already take the click.
  const [typed, setTyped] = useState(false);
  const typedIn = useRef<EventTarget | null>(null);
  const giveNow = useEffectEvent(() => {
    // The next box may have its first letters already.
    if (typedIn.current !== document.activeElement) setTyped(false);
    const more = waiting.current;
    waiting.current = [];
    if (more.length) give(more);
  });
  useLayoutEffect(() => {
    const press = () => {
      down.current = true;
    };
    // The click follows at once; what it does itself is no longer held.
    const release = () => {
      down.current = false;
      setTimeout(() => giveNow(), 0);
    };
    const clicked = () => giveNow();
    // After React has read the box; drawing before that would put its old value back.
    const type = (e: Event) => {
      const box = e.target;
      if (
        box instanceof HTMLTextAreaElement ||
        (box instanceof HTMLInputElement && box.type !== 'checkbox' && box.type !== 'radio')
      ) {
        typedIn.current = box;
        setTyped(true);
      }
    };
    const left = () => {
      if (!down.current) setTyped(false);
    };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    // Not in the capture phase: the button has had its click by then.
    window.addEventListener('click', clicked);
    window.addEventListener('input', type);
    window.addEventListener('focusout', left, true);
    return () => {
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
      window.removeEventListener('click', clicked);
      window.removeEventListener('input', type);
      window.removeEventListener('focusout', left, true);
    };
  }, []);
  /** What was typed is an edit now, or was refused. */
  const given = () => {
    if (!down.current) setTyped(false);
  };
  return { down, waiting, typed, given };
}

const nameOf = (e: Element): string =>
  e.getAttribute('aria-label') ??
  (e as Partial<HTMLInputElement>).labels?.[0]?.textContent ??
  e.textContent ??
  '';
const alike = (e: Element) =>
  [...document.querySelectorAll(e.tagName)].filter((x) => nameOf(x) === nameOf(e));

/**
 * An edit draws the editor anew (`version` is its key), and the box somebody just went to is
 * another one then. It gets the focus back, so that Tab goes on where it was (faz-27/04).
 */
function useKeptFocus(version: string, busy: boolean) {
  const at = useRef<{ tag: string; name: string; index: number } | null>(null);
  useLayoutEffect(() => {
    const note = (e: Element) => {
      at.current = { tag: e.tagName, name: nameOf(e), index: alike(e).indexOf(e) };
    };
    const into = (e: FocusEvent) => {
      if (e.target instanceof Element) note(e.target);
    };
    // Where the focus goes is known before the edit is given and the box is replaced.
    const out = (e: FocusEvent) => {
      if (e.relatedTarget instanceof Element) note(e.relatedTarget);
      else if (e.target instanceof Element && e.target.isConnected) at.current = null;
    };
    window.addEventListener('focusin', into, true);
    window.addEventListener('focusout', out, true);
    return () => {
      window.removeEventListener('focusin', into, true);
      window.removeEventListener('focusout', out, true);
    };
  }, []);
  useLayoutEffect(() => {
    const want = at.current;
    if (!want) return;
    const back = () => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const same = [...document.querySelectorAll<HTMLElement>(want.tag)].filter(
        (x) => nameOf(x) === want.name,
      );
      (same[want.index] ?? same[0])?.focus({ preventScroll: true });
    };
    back();
    const later = setTimeout(back, 0);
    return () => clearTimeout(later);
    // While the edit is checked the boxes take no focus.
  }, [version, busy]);
}

export function useStudioDraft(path: string, checked: StudioDiagnostic[]): StudioDraft {
  const { source, lang, reloadModel } = useApp();
  const client = useQueryClient();
  const [ops, showOps] = useState<PatchOp[]>([]);
  // Save takes its click before the last edit is drawn, and must not miss it.
  const latest = useRef(ops);
  const setOps = (all: PatchOp[]) => {
    latest.current = all;
    showOps(all);
  };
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

  const give = (more: PatchOp[]) => {
    setNotice(null);
    setOps([...latest.current, ...more]);
  };
  const held = useHeldEdits(give);
  const add = (more: PatchOp[] | string) => {
    held.given();
    if (typeof more === 'string') return setNotice({ tone: 'error', text: more });
    if (!more.length) return;
    held.waiting.current.push(...more);
    if (held.down.current) return;
    const all = held.waiting.current;
    held.waiting.current = [];
    give(all);
  };
  const save = async () => {
    const all = [...latest.current, ...held.waiting.current];
    held.waiting.current = [];
    if (!all.length) return;
    setOps(all);
    setSaving(true);
    try {
      const r = await source.studioPatch!(path, all, {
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
    if (!keep) discard();
    setConflict(false);
    setNotice(null);
    await client.invalidateQueries({ queryKey: ['studio'] });
  };

  const text = dryRun?.text ?? file.data?.text;
  // Boxes drawn before the new text is here would show the old one, and keep it (faz-29/01b).
  const [drawn, setDrawn] = useState({ text, n: 0 });
  // Text typed in a box is in no edit yet: until the box is left it is neither drawn anew nor closed,
  // which would lose it (faz-30/02b).
  if (drawn.text !== text && !held.typed) setDrawn({ text, n: drawn.n + 1 });
  const version = `${path}/${drawn.n}`;
  /** Also what is typed in a box and not in the text, such as an edit the server refused. */
  const discard = () => {
    setOps([]);
    setDrawn((x) => ({ ...x, n: x.n + 1 }));
  };
  const pendingCheck = preview.isFetching && !held.typed;
  useKeptFocus(version, pendingCheck);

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
        <Button variant="ghost" disabled={!ops.length || saving} onClick={discard}>
          {t('studio.discard', lang)}
        </Button>
        <Button
          variant={ops.length ? 'primary' : 'secondary'}
          disabled={!(ops.length || held.typed) || outdated || stale || preview.isFetching}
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
    discard,
    text,
    diagnostics: dryRun ? dryRun.diagnostics.filter((d) => d.file === path) : checked,
    version,
    dryRun,
    pendingCheck,
    save,
    bar,
  };
}

/** How long the studio waits after an edit before it asks for a new preview. */
export const previewDelay = { ms: 250 };

interface Wanted {
  tag: string;
  ops: PatchOp[];
  route: string;
  as: string;
}

/**
 * Preview of `route` with the draft's edits: the real screen, or its text. The server makes a
 * whole app or screen for it, so only one runs at a time and edits made meanwhile share the next
 * one (faz-19/03b, faz-22/03b).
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
  const [text, setText] = useState(!source.studioSandbox);
  const tag = d.file.data?.tag;
  const want: Wanted | undefined = tag && route ? { tag, ops: d.ops, route, as } : undefined;
  const [asked, setAsked] = useState(want);
  const about = [path, asked?.tag, JSON.stringify(asked?.ops), asked?.route, asked?.as];
  const preview = useQuery({
    queryKey: ['studio', 'preview', ...about],
    queryFn: () => source.studioPreview!(path, asked!.ops, asked!.route, asked!.as || undefined),
    enabled: Boolean(text && asked && source.studioPreview),
    // The text before the edit stays while its successor renders; another screen's does not.
    placeholderData: (prev, was) =>
      was?.queryKey[5] === asked?.route && was?.queryKey[6] === asked?.as ? prev : undefined,
  });
  const app = useQuery({
    queryKey: ['studio', 'sandbox', ...about.toSpliced(3, 1)],
    queryFn: () => source.studioSandbox!(path, asked!.ops, asked!.as || undefined),
    enabled: Boolean(!text && asked),
    staleTime: Infinity,
  });
  const key = JSON.stringify(want);
  const busy = text ? preview.isFetching : app.isFetching;
  const due = key !== JSON.stringify(asked) && !d.pendingCheck && !busy;
  useEffect(() => {
    if (!due) return;
    const timer = setTimeout(
      () => setAsked(key ? (JSON.parse(key) as Wanted) : undefined),
      previewDelay.ms,
    );
    return () => clearTimeout(timer);
  }, [due, key]);
  if (!route || !source.studioPreview) return null;
  const now = asked?.route === route && asked.as === as;
  const shown = now ? preview : undefined;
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
        {source.studioSandbox ? (
          <span
            role="group"
            aria-label={t('studio.previewAs', lang)}
            className="ml-auto flex gap-1"
          >
            {[false, true].map((x) => (
              <Button
                key={String(x)}
                size="sm"
                variant={x === text ? 'secondary' : 'ghost'}
                aria-pressed={x === text}
                onClick={() => setText(x)}
              >
                {t(x ? 'studio.previewText' : 'studio.previewScreen', lang)}
              </Button>
            ))}
          </span>
        ) : null}
      </figcaption>
      {text ? (
        <pre
          aria-label={t('studio.preview', lang)}
          className="overflow-auto rounded-sd-sm bg-surface-2 p-2 text-xs"
        >
          {shown?.data?.text ?? (shown?.isError ? String(shown.error) : '…')}
        </pre>
      ) : (
        <PreviewScreen
          key={`${route} ${as}`}
          route={route}
          answer={now ? app.data : undefined}
          start={app.dataUpdatedAt}
          problem={now && app.isError ? String(app.error) : undefined}
          onGone={() => void app.refetch({ cancelRefetch: false })}
        />
      )}
    </figure>
  );
}

/** Width at which the preview draws: a screen beside the app's menu on a laptop. */
const DRAWN = 1080;
/** Its height on the studio's page. */
const TALL = 560;
/** An app that keeps going away is not started more often than this (ms). */
const RESTART = 5000;

/** The frame with the real screen; the last picture stays while there is no newer one. */
function PreviewScreen({
  route,
  answer,
  start,
  problem,
  onGone,
}: {
  route: string;
  answer: { id: string } | { lines: string[] } | undefined;
  start: number;
  problem: string | undefined;
  onGone: () => void;
}) {
  const { lang, theme } = useApp();
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [width, setWidth] = useState(DRAWN);
  const id = answer && 'id' in answer ? answer.id : undefined;
  const lines = answer && 'lines' in answer ? answer.lines : problem ? [problem] : undefined;
  // The same app asked for twice (an edit and its undo) is one picture; one started again is not.
  const starts = useRef(new Map<string, number>());
  const lost = useRef<{ id: string; at: number }>(undefined);

  useLayoutEffect(() => {
    const hear = (e: MessageEvent) => {
      const m = heard<PreviewSays>(e, frame.current?.contentWindow);
      if (m?.type === 'specdesk:ready') setReady(true);
      if (m?.type === 'specdesk:drawn') setDrawn(true);
      if (
        m?.type === 'specdesk:gone' &&
        m.id === id &&
        !(Date.now() - (lost.current?.at ?? 0) < RESTART)
      ) {
        lost.current = { id: m.id, at: Date.now() };
        starts.current.delete(m.id);
        onGone();
      }
    };
    globalThis.addEventListener('message', hear);
    return () => globalThis.removeEventListener('message', hear);
  });
  useEffect(() => {
    if (!ready || !id) return;
    if (!starts.current.has(id)) starts.current.set(id, start);
    const ask: PreviewAsk = {
      type: 'specdesk:draw',
      id,
      start: starts.current.get(id)!,
      route,
      lang,
      theme,
    };
    frame.current?.contentWindow?.postMessage(ask, globalThis.location.origin);
  }, [ready, id, start, route, lang, theme]);
  useEffect(() => {
    if (!box.current || !globalThis.ResizeObserver) return;
    const seen = new ResizeObserver(([x]) => setWidth(x!.contentRect.width));
    seen.observe(box.current);
    return () => seen.disconnect();
  }, []);

  const scale = Math.min(1, width / DRAWN);
  return (
    <>
      {lines ? (
        <pre role="alert" className="overflow-auto text-xs whitespace-pre-wrap text-danger">
          {lines.join('\n')}
        </pre>
      ) : null}
      <div
        ref={box}
        className="relative overflow-hidden rounded-sd-sm border border-border"
        style={{ height: TALL }}
      >
        <iframe
          ref={frame}
          src={PREVIEW_PATH}
          title={t('studio.preview', lang)}
          // No new tabs, downloads, printing or leaving the frame.
          sandbox="allow-scripts allow-same-origin allow-forms"
          className="absolute top-0 left-0 origin-top-left border-0"
          style={{
            width: scale < 1 ? DRAWN : '100%',
            height: TALL / scale,
            transform: `scale(${scale})`,
          }}
        />
        {drawn || lines ? null : (
          <div className="absolute inset-0 flex items-center justify-center bg-surface">
            <Spinner label={t('state.loading', lang)} />
          </div>
        )}
      </div>
    </>
  );
}
