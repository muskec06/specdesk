// SPDX-License-Identifier: AGPL-3.0-or-later
/** `/<object>/_deleted` (faz-21/02b): deleted records, for who may delete them. */
import { can, searchFields } from '@specdesk/spec/browser';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { Button } from '../components/button.js';
import { ErrorState, Spinner } from '../components/feedback.js';
import { label, t } from '../i18n.js';
import { pageQuery } from '../model/filters.js';
import { SourceError } from '../model/source.js';
import { loadDeleted, type DeletedRow } from '../model/trash.js';
import { useApp } from './context.js';
import { SearchBox } from './list.js';
import { useUndo } from './undo.js';

export function TrashPage() {
  const { source, model, me, lang } = useApp();
  const { object = '' } = useParams();
  const { restore } = useUndo();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string>();
  const query = useLocation().search.replace(/^\?/, '');
  const def = model.objects.find((o) => o.name === object);
  const allowed = !!def && !!source.deleted && can(def, me.roles, 'delete');
  const q = useQuery({
    // Under the object's lists, so whatever refreshes those refreshes this too.
    queryKey: ['list', object, '_deleted', query, lang],
    queryFn: () =>
      loadDeleted(source, model, object, query, { lang, roles: me.roles, userId: me.user.id }),
    placeholderData: keepPreviousData,
    enabled: allowed,
  });
  if (!def || !allowed) return <Navigate to={def ? `/${object}` : '/'} replace />;
  const vm = q.data;
  const go = (next: string) => void navigate({ search: next ? `?${next}` : '' });
  const bring = async (r: DeletedRow) => {
    setBusy(r.id);
    await restore(object, [{ id: r.id, name: r.title }]);
    setBusy(undefined);
  };
  const to = vm ? vm.offset + vm.rows.length : 0;
  const range = vm && { from: vm.offset + 1, to, total: vm.total };

  return (
    <section className="flex max-w-3xl flex-col gap-3">
      <header>
        <Link to={`/${object}`} className="sd-tap text-sm text-muted hover:text-text">
          ← {label(def.label, lang)}
        </Link>
        <h1 className="text-xl font-semibold">
          {t('trash.title', lang, { object: label(def.label, lang) })}
        </h1>
        {vm ? <p className="text-sm text-muted">{vm.keep}</p> : null}
      </header>
      {searchFields(def).length ? <SearchBox query={query} onChange={go} /> : null}
      {q.isPending ? <Spinner label={t('state.loading', lang)} /> : null}
      {q.isError ? (
        <ErrorState
          lang={lang}
          lines={q.error instanceof SourceError ? q.error.lines() : [q.error.message]}
          onRetry={() => void q.refetch()}
        />
      ) : null}
      {vm && !vm.rows.length ? <p className="py-6 text-sm text-muted">{vm.empty}</p> : null}
      {vm?.rows.length ? (
        <ul className="divide-y divide-line sd-card">
          {vm.rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium break-words">{r.title}</p>
                {r.facts.length ? <p className="break-words">{r.facts.join(' · ')}</p> : null}
                <p className="text-xs text-muted">{r.gone}</p>
              </div>
              <Button
                size="sm"
                loading={busy === r.id}
                aria-label={t('trash.restoreOne', lang, { name: r.title })}
                onClick={() => void bring(r)}
              >
                {t('trash.restore', lang)}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {vm && range && vm.total > vm.limit ? (
        <nav
          aria-label={t('list.range', lang, range)}
          className="flex items-center justify-end gap-2 text-sm text-muted"
        >
          <span>{t('list.range', lang, range)}</span>
          <Button
            size="sm"
            variant="ghost"
            icon="chevron_left"
            aria-label={t('list.prev', lang)}
            disabled={vm.offset === 0}
            onClick={() => go(pageQuery(query, Math.max(0, vm.offset - vm.limit)))}
          />
          <Button
            size="sm"
            variant="ghost"
            icon="chevron_right"
            aria-label={t('list.next', lang)}
            disabled={to >= vm.total}
            onClick={() => go(pageQuery(query, vm.offset + vm.limit))}
          />
        </nav>
      ) : null}
    </section>
  );
}
