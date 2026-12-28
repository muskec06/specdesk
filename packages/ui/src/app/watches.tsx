// SPDX-License-Identifier: AGPL-3.0-or-later
/** Numbers past their limit: since when, and silencing one for a time (faz-31/07b, D-311). */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/button.js';
import { Badge, ErrorState } from '../components/feedback.js';
import { DropdownMenu } from '../components/overlays.js';
import { t } from '../i18n-more.js';
import { sayProblems } from '../model/say-error.js';
import { watchModels, type WatchModel } from '../model/watch-texts.js';
import { useApp } from './context.js';

const TIMES = [
  ['watch.hours', 4],
  ['watch.day', 24],
  ['watch.week', 168],
  ['watch.month', 720],
] as const;
/** A first look may find a hundred. */
const FIRST = 8;

/** One report's list, on its own screen. */
export function ReportWatches({ object, view }: { object: string; view: string }) {
  const { source, model, lang } = useApp();
  const q = useQuery({
    queryKey: ['watches', object, view, lang],
    queryFn: async () => watchModels(source, model, await source.watches!(object, view), { lang }),
  });
  const open = q.data?.filter((w) => w.open) ?? [];
  const over = q.data?.filter((w) => !w.open) ?? [];
  if (!open.length && !over.length) return null;
  return (
    <section aria-labelledby="report-watches" className="flex max-w-3xl flex-col gap-2">
      {/* A long one starts closed: the report is what people came for. */}
      <details open={open.length > 0 && open.length < 4}>
        <summary className="cursor-pointer text-sm touch:py-3">
          <h2 id="report-watches" className="inline font-semibold">
            {t('watch.title', lang)} ({open.length})
          </h2>
        </summary>
        {open.length ? <WatchList items={open} /> : null}
      </details>
      {over.length ? (
        <details>
          <summary className="cursor-pointer text-xs text-muted touch:py-3.5">
            {t('watch.over', lang)} ({over.length})
          </summary>
          <WatchList items={over} />
        </details>
      ) : null}
    </section>
  );
}

/** `links`: each leads to its report. */
export function WatchList({ items, links }: { items: WatchModel[]; links?: boolean }) {
  const { source, model, lang } = useApp();
  const client = useQueryClient();
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string[]>();
  const silence = async (w: WatchModel, hours: number | null) => {
    setBusy(w.id);
    setError(undefined);
    try {
      await source.silenceWatch!(w.id, hours);
    } catch (e) {
      setError(sayProblems(e, lang, model.objects));
    } finally {
      setBusy(undefined);
      for (const key of ['work', 'watches']) void client.invalidateQueries({ queryKey: [key] });
    }
  };
  return (
    <>
      {error ? <ErrorState lang={lang} lines={error} /> : null}
      <ul className="divide-y divide-border sd-card">
        {(all ? items : items.slice(0, FIRST)).map((w) => (
          <li key={w.id} className="flex items-center gap-3 p-pad text-sm">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {w.open ? <Badge tone={w.tone}>{t(`mark.${w.tone}`, lang)}</Badge> : null}
                {links ? (
                  <Link to={w.href} className="min-w-0 break-words">
                    {w.title}
                  </Link>
                ) : (
                  <span className="min-w-0 break-words">{w.name}</span>
                )}
                <span className="tabular-nums">{w.value}</span>
              </p>
              <p className="text-xs text-muted" aria-live="polite">
                {w.when}
                {w.silenced ? ` · ${w.silenced}` : ''}
              </p>
            </div>
            {w.open && w.told && source.silenceWatch ? (
              <DropdownMenu
                trigger={
                  <Button
                    size="sm"
                    variant="secondary"
                    // Not `loading`: a disabled button would lose the focus of the menu.
                    aria-busy={busy === w.id}
                    aria-label={`${t('watch.silence', lang)}: ${w.title}`}
                  >
                    {t('watch.silence', lang)}
                  </Button>
                }
                items={[
                  ...TIMES.map(([key, hours]) => ({
                    label: t(key, lang),
                    onSelect: () => void silence(w, hours),
                  })),
                  ...(w.silenced
                    ? [{ label: t('watch.again', lang), onSelect: () => void silence(w, null) }]
                    : []),
                ]}
              />
            ) : null}
          </li>
        ))}
      </ul>
      {!all && items.length > FIRST ? (
        <Button size="sm" variant="ghost" className="self-start" onClick={() => setAll(true)}>
          {t('watch.all', lang, { n: items.length })}
        </Button>
      ) : null}
    </>
  );
}
