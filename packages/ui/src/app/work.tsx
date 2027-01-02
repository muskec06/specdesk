// SPDX-License-Identifier: AGPL-3.0-or-later
/** `/_work` (faz-17/03): the user's open assignments and the proposals they may decide. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/button.js';
import { Dialog } from '../components/overlays.js';
import { Badge, ErrorState, Spinner } from '../components/feedback.js';
import { t } from '../i18n-more.js';
import { loadWork, type ApprovalButton, type ApprovalItem, type WorkItem } from '../model/work.js';
import { Away } from './away.js';
import { useApp } from './context.js';
import { ProposalActions, ProposalCard } from './proposals.js';
import { WatchList } from './watches.js';
import { sayProblems } from '../model/say-error.js';

const keyOf = (b: ApprovalButton) => `${b.recordId}/${b.name}${b.behalf ? `/${b.behalf}` : ''}`;

export function WorkPage() {
  const { source, model, lang } = useApp();
  const client = useQueryClient();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string[]>();
  const [asked, setAsked] = useState<{ item: ApprovalItem; button: ApprovalButton }>();
  const q = useQuery({
    queryKey: ['work', 'page', lang],
    queryFn: () => loadWork(source, model, { lang }),
  });
  const done = async (a: WorkItem) => {
    setBusy(a.id);
    setError(undefined);
    try {
      await source.updateAssignment!(a.object, a.recordId, a.id, { done: true });
    } catch (e) {
      setError(sayProblems(e, lang, model));
    } finally {
      setBusy(undefined);
      for (const key of [
        ['work'],
        ['list', a.object],
        ['assignments', a.object, a.recordId],
        ['activity', a.object, a.recordId],
      ])
        void client.invalidateQueries({ queryKey: key });
    }
  };
  /** The record is as it was listed, or the server says so. */
  const run = async (b: ApprovalButton) => {
    setBusy(keyOf(b));
    setError(undefined);
    try {
      await source.transition(
        b.object,
        b.recordId,
        b.name,
        b.version,
        ...(b.behalf ? [b.behalf] : []),
      );
    } catch (e) {
      setError(sayProblems(e, lang, model));
    } finally {
      setAsked(undefined);
      // The buttons rest until the list is the new one: what ran is not offered again.
      await client.invalidateQueries({ queryKey: ['work'] });
      setBusy(undefined);
      for (const key of [
        ['list', b.object],
        ['form', b.object, b.recordId],
        ['history', b.object, b.recordId],
      ])
        void client.invalidateQueries({ queryKey: key });
    }
  };
  const vm = q.data;
  return (
    <section className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-xl font-semibold">{t('work.title', lang)}</h1>
      {q.isPending ? <Spinner label={t('state.loading', lang)} /> : null}
      {q.isError ? <ErrorState lang={lang} lines={sayProblems(q.error, lang, model)} /> : null}
      {error ? <ErrorState lang={lang} lines={error} /> : null}
      {vm &&
      !vm.assignments.length &&
      !vm.proposals.length &&
      !vm.approvals.length &&
      !vm.watches.length ? (
        <p className="text-sm text-muted">{vm.empty}</p>
      ) : null}
      {vm?.approvals.length ? (
        <section aria-labelledby="work-approvals" className="flex flex-col gap-2">
          <h2 id="work-approvals" className="text-base font-semibold">
            {t('work.approvals', lang)}
          </h2>
          <ul className="divide-y divide-border sd-card">
            {vm.approvals.map((a) => (
              <li key={a.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-pad text-sm">
                <div className="min-w-0 flex-1 basis-60">
                  <Link to={a.href} className="font-medium break-words">
                    {a.title}
                  </Link>
                  {a.facts.length ? (
                    <dl className="mt-0.5 flex flex-wrap gap-x-4 text-xs">
                      {a.facts.map((f) => (
                        <div key={f.label} className="flex gap-1">
                          <dt className="text-muted">{f.label}</dt>
                          <dd className="tabular-nums">{f.text}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </div>
                {a.buttons.length ? (
                  <div className="flex flex-wrap gap-2">
                    {a.buttons.map((b) => (
                      <Button
                        key={keyOf(b)}
                        size="sm"
                        variant={b.main ? 'primary' : 'secondary'}
                        loading={busy === keyOf(b)}
                        disabled={busy !== undefined && busy !== keyOf(b)}
                        aria-label={`${b.label}: ${a.title}`}
                        onClick={() => (b.ends ? setAsked({ item: a, button: b }) : void run(b))}
                      >
                        {b.label}
                      </Button>
                    ))}
                  </div>
                ) : (
                  <span className="text-xs text-muted">{a.what}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {vm?.watches.length ? (
        <section aria-labelledby="work-watches" className="flex flex-col gap-2">
          <h2 id="work-watches" className="text-base font-semibold">
            {t('watch.title', lang)}
          </h2>
          <WatchList items={vm.watches} links />
        </section>
      ) : null}
      {vm?.assignments.length ? (
        <section aria-labelledby="work-assignments" className="flex flex-col gap-2">
          <h2 id="work-assignments" className="flex items-center gap-2 text-base font-semibold">
            {t('assign.mine', lang)}
            {vm.overdue ? (
              <Badge tone="danger">{t('work.overdue', lang, { n: vm.overdue })}</Badge>
            ) : null}
          </h2>
          <ul className="divide-y divide-border sd-card">
            {vm.assignments.map((a) => (
              <li key={a.id} className="flex items-center gap-3 p-pad text-sm">
                <div className="min-w-0 flex-1">
                  <Link to={a.href} className="break-words">
                    {a.title}
                  </Link>
                  {a.due ? (
                    <p className={`text-xs ${a.overdue ? 'text-danger' : 'text-muted'}`}>
                      {t('assign.dueOn', lang, { date: a.due })}
                      {a.overdue ? ` · ${t('assign.overdue', lang)}` : ''}
                    </p>
                  ) : null}
                </div>
                {source.updateAssignment ? (
                  <Button
                    size="sm"
                    loading={busy === a.id}
                    aria-label={`${t('assign.markDone', lang)}: ${a.title}`}
                    onClick={() => void done(a)}
                  >
                    {t('assign.markDone', lang)}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {vm?.proposals.length ? (
        <section aria-labelledby="work-proposals" className="flex flex-col gap-2">
          <h2 id="work-proposals" className="text-base font-semibold">
            {t('work.proposals', lang)}
          </h2>
          <ol className="flex flex-col gap-3">
            {vm.proposals.map((p) => (
              <ProposalCard key={p.id} p={p}>
                <ProposalActions id={p.id} />
              </ProposalCard>
            ))}
          </ol>
        </section>
      ) : null}
      <Dialog
        open={asked !== undefined}
        onOpenChange={(open) => {
          if (!open) setAsked(undefined);
        }}
        title={t('form.transitionTitle', lang, { name: asked?.button.label ?? '' })}
        description={asked?.item.title ?? ''}
        footer={
          <>
            <Button onClick={() => setAsked(undefined)}>{t('action.cancel', lang)}</Button>
            <Button
              variant="primary"
              loading={busy !== undefined}
              onClick={() => asked && void run(asked.button)}
            >
              {asked?.button.label}
            </Button>
          </>
        }
      />
      {vm && source.standIn ? <Away away={vm.away} standing={vm.standing} /> : null}
      {vm?.more ? <p className="text-xs text-muted">{t('work.more', lang)}</p> : null}
    </section>
  );
}
