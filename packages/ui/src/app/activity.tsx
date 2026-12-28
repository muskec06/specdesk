// SPDX-License-Identifier: AGPL-3.0-or-later
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { lazyPage } from './lazy-page.js';
import { Button } from '../components/button.js';
import { ErrorState, Spinner } from '../components/feedback.js';
import { t } from '../i18n.js';
import { activityModels, tamperedText, type ActivityModel } from '../model/activity.js';
import { ACTIVITY_PAGE } from '../model/views.js';
import { useApp } from './context.js';
import { sayProblems } from '../model/say-error.js';

const ProposalActions = lazyPage(() => import('./proposals.js').then((m) => m.ProposalActions));

/** One event: who did what when, then field changes or the comment. */
export function ActivityItem({
  a,
  title,
  href,
  children,
}: {
  a: ActivityModel;
  /** Actions under the event (an open proposal's Approve / Reject). */
  children?: ReactNode;
  /** Record title (object activity), linked to `href`. */
  title?: string;
  href?: string;
}) {
  return (
    <li className="flex flex-col gap-0.5">
      <p>
        <span className="font-medium">{a.who}</span> {a.what}
        {title ? (
          <>
            {' · '}
            {href ? <Link to={href}>{title}</Link> : title}
          </>
        ) : null}
        <span className="text-xs text-muted"> · {a.at}</span>
      </p>
      {a.changes.length ? (
        <ul className="ml-4 list-disc text-xs text-muted">
          {a.changes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      ) : null}
      {a.body !== undefined ? (
        <blockquote className="ml-1 whitespace-pre-wrap border-l-2 border-border pl-2 text-xs">
          {a.body}
        </blockquote>
      ) : null}
      {children}
    </li>
  );
}

/**
 * The record's activity (faz-15/03b): changes, transitions, comments and assignments, newest
 * first, with older pages on demand. Replaces the history panel when the source has it.
 */
export function Activity({
  object,
  id,
  version,
}: {
  object: string;
  id: string;
  /** The record's version: a saved change reloads the activity. */
  version?: number | undefined;
}) {
  const { source, model, lang } = useApp();
  const pages = useInfiniteQuery({
    queryKey: ['activity', object, id, version],
    queryFn: ({ pageParam }) =>
      source.timeline!(object, id, {
        limit: ACTIVITY_PAGE,
        ...(pageParam ? { before: pageParam } : {}),
      }),
    initialPageParam: '',
    getNextPageParam: (last) => last.next ?? undefined,
  });
  const events = pages.data?.pages.flatMap((p) => p.data) ?? [];
  const shown = useQuery({
    queryKey: ['activity-models', object, id, lang, events.map((e) => e.id).join()],
    queryFn: () => activityModels(source, model, object, events, { lang }),
    enabled: pages.isSuccess,
  });
  const items = shown.data ?? [];
  const tampered = pages.data?.pages[0]?.tampered;
  return (
    <section className="flex flex-col gap-3 sd-card p-4" aria-label={t('activity.title', lang)}>
      <h2 className="text-sm font-semibold">{t('activity.title', lang)}</h2>
      {pages.isPending ? <Spinner size="sm" label={t('activity.title', lang)} /> : null}
      {pages.isError ? (
        <ErrorState lang={lang} lines={sayProblems(pages.error, lang, model.objects)} />
      ) : null}
      {tampered ? (
        <p role="alert" className="rounded-sd-sm border border-danger p-2 text-sm text-danger">
          {tamperedText(model, tampered, { lang })}
        </p>
      ) : null}
      {pages.isSuccess && !events.length ? (
        <p className="text-sm text-muted">{t('activity.empty', lang)}</p>
      ) : null}
      <ol className="flex flex-col gap-2 text-sm">
        {items.map((a) => (
          <ActivityItem key={a.id} a={a}>
            {a.proposal ? <ProposalActions id={a.proposal} /> : null}
          </ActivityItem>
        ))}
      </ol>
      {pages.hasNextPage ? (
        <Button
          size="sm"
          variant="ghost"
          className="self-start"
          loading={pages.isFetchingNextPage}
          onClick={() => void pages.fetchNextPage()}
        >
          {t('activity.older', lang)}
        </Button>
      ) : null}
    </section>
  );
}
