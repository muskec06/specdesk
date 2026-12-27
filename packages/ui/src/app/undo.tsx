// SPDX-License-Identifier: AGPL-3.0-or-later
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { Button } from '../components/button.js';
import { t } from '../i18n.js';
import { liveKeys } from '../model/live.js';
import { restoreProblems } from '../model/trash.js';
import { useApp } from './context.js';

export interface Named {
  id: string;
  name: string;
}

interface Undo {
  /** Says what was deleted and offers "Undo", on `path` (default: this screen). */
  deleted(object: string, items: Named[], path?: string): void;
  /** Brings records back and says how it went. */
  restore(object: string, items: Named[]): Promise<void>;
  /** Says what went wrong with something the person has already left behind. */
  problem(object: string, text: string, problems: string[]): void;
}

const UndoContext = createContext<Undo>({
  deleted: () => undefined,
  restore: () => Promise.resolve(),
  problem: () => undefined,
});
export const useUndo = (): Undo => useContext(UndoContext);

interface Notice {
  /** The screen it belongs to: it goes when the user leaves that. */
  path: string;
  object: string;
  text: string;
  /** Can be brought back. */
  undo?: Named[];
  /** Came back: one record to open. */
  open?: string;
  problems?: string[];
}

/** One notice at the foot of the screen about deleted and restored records (faz-21/02b). */
export function UndoProvider({ children }: { children: ReactNode }) {
  const { source, model, lang } = useApp();
  const client = useQueryClient();
  const { pathname } = useLocation();
  // Where the user is when an answer arrives, not where they were when they asked.
  const here = useRef(pathname);
  here.current = pathname;
  const [notice, setNotice] = useState<Notice>();
  const [busy, setBusy] = useState(false);
  useEffect(() => setNotice((n) => (n?.path === pathname ? n : undefined)), [pathname]);

  const undo: Undo = {
    deleted(object, items, path = pathname) {
      if (!items.length || !source.restore) return;
      const text =
        items.length === 1
          ? t('undo.deleted', lang, { name: items[0]!.name })
          : t('undo.deletedMany', lang, { n: items.length });
      setNotice({ path, object, text, undo: items });
    },
    problem(object, text, problems) {
      setNotice({ path: here.current, object, text, problems });
    },
    async restore(object, items) {
      setBusy(true);
      const problems: string[] = [];
      const back: Named[] = [];
      for (const r of items)
        try {
          await source.restore!(object, r.id);
          // Coming back made a new version: the page kept from before must not be opened again.
          client.removeQueries({ queryKey: ['form', object, r.id], type: 'inactive' });
          back.push(r);
        } catch (e) {
          const lines = restoreProblems(model.objects, e, lang);
          problems.push(...lines.map((l) => (items.length > 1 ? `${r.name} – ${l}` : l)));
        }
      setBusy(false);
      const one = back.length === 1 ? back[0]! : undefined;
      const failed = items.length - back.length;
      setNotice({
        path: here.current,
        object,
        text: [
          one
            ? t('undo.back', lang, { name: one.name })
            : back.length
              ? t('undo.backMany', lang, { n: back.length })
              : '',
          failed === 1 && items.length === 1
            ? t('undo.failed', lang, { name: items[0]!.name })
            : failed
              ? t('undo.failedMany', lang, { n: failed })
              : '',
        ]
          .filter(Boolean)
          .join(' '),
        ...(one ? { open: one.id } : {}),
        ...(failed ? { problems } : {}),
      });
      for (const r of back)
        for (const queryKey of [
          ...liveKeys({ kind: 'record', action: 'restore', object, id: r.id, by: null }),
          ['form', object, r.id],
        ])
          void client.invalidateQueries({ queryKey });
    },
  };

  return (
    <UndoContext.Provider value={undo}>
      {children}
      <div
        aria-live="polite"
        data-undo
        className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center p-4 print:hidden"
      >
        {notice?.path === pathname ? (
          <div className="pointer-events-auto flex max-w-xl flex-col gap-1 rounded-sd border border-border bg-surface py-1.5 pr-1.5 pl-4 text-sm shadow-pop">
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 pr-2 break-words">{notice.text}</p>
              {notice.undo ? (
                <Button
                  size="sm"
                  loading={busy}
                  onClick={() => void undo.restore(notice.object, notice.undo!)}
                >
                  {t('undo.undo', lang)}
                </Button>
              ) : null}
              {notice.open ? (
                <Button asChild size="sm" variant="ghost">
                  <Link to={`/${notice.object}/${notice.open}`}>{t('undo.open', lang)}</Link>
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                icon="close"
                aria-label={t('action.close', lang)}
                onClick={() => setNotice(undefined)}
              />
            </div>
            {notice.problems ? (
              <ul className="pr-2 pb-1 text-xs text-danger">
                {notice.problems.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </UndoContext.Provider>
  );
}
