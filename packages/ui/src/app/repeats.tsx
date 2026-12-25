// SPDX-License-Identifier: AGPL-3.0-or-later
/** `/<object>/_repeats` (faz-23/03): the records that come back, soonest first. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Navigate, useParams } from 'react-router';
import { Button } from '../components/button.js';
import { ErrorState, Spinner } from '../components/feedback.js';
import { t } from '../i18n-more.js';
import { label } from '../i18n.js';
import { loadRepeats } from '../model/repeats.js';
import { SourceError } from '../model/source.js';
import { useApp } from './context.js';

export function RepeatsPage() {
  const { source, model, me, lang } = useApp();
  const { object = '' } = useParams();
  const client = useQueryClient();
  const def = model.objects.find((o) => o.name === object);
  const allowed = !!def?.repeat && !!source.repeats;
  const q = useQuery({
    queryKey: ['repeats', object, lang],
    queryFn: () =>
      loadRepeats(source, model, object, { lang, roles: me.roles, userId: me.user.id }),
    enabled: allowed,
  });
  const end = useMutation({
    mutationFn: (id: string) => source.endRepeat!(object, id),
    onSuccess: () => client.invalidateQueries({ queryKey: ['repeats', object] }),
  });
  if (!allowed) return <Navigate to={def ? `/${object}` : '/'} replace />;
  const vm = q.data;
  const error = q.error ?? end.error;

  return (
    <section className="flex max-w-3xl flex-col gap-3">
      <header>
        <Link to={`/${object}`} className="sd-tap text-sm text-muted hover:text-text">
          ← {label(def.label, lang)}
        </Link>
        <h1 className="text-xl font-semibold">
          {t('repeat.title', lang, { object: label(def.label, lang) })}
        </h1>
        {vm ? <p className="text-sm text-muted">{vm.note}</p> : null}
      </header>
      {q.isPending ? <Spinner label={t('state.loading', lang)} /> : null}
      {error ? (
        <ErrorState
          lang={lang}
          lines={error instanceof SourceError ? error.lines() : [error.message]}
          onRetry={() => void q.refetch()}
        />
      ) : null}
      {vm && !vm.rows.length ? <p className="py-6 text-sm text-muted">{vm.empty}</p> : null}
      {vm?.rows.length ? (
        <ul className="sd-card divide-y divide-line">
          {vm.rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <Link
                  className="sd-tap font-medium break-words text-accent hover:underline"
                  to={`/${object}/${r.id}`}
                >
                  {r.title}
                </Link>
                <p>{r.when}</p>
                <p className="text-xs text-muted">
                  {r.how}
                  {r.lastId ? (
                    <>
                      {' · '}
                      <Link
                        className="sd-tap text-accent hover:underline"
                        to={`/${object}/${r.lastId}`}
                      >
                        {t('repeat.last', lang)}
                      </Link>
                    </>
                  ) : null}
                </p>
                {r.problem ? <p className="text-xs text-danger">{r.problem}</p> : null}
              </div>
              {vm.canEnd ? (
                <Button
                  size="sm"
                  loading={end.isPending && end.variables === r.id}
                  aria-label={t('repeat.endOne', lang, { name: r.title })}
                  onClick={() => end.mutate(r.id)}
                >
                  {t('repeat.end', lang)}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
