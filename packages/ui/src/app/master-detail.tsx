// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ObjectDef } from '@specdesk/spec/browser';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { KeyboardEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { cn } from '../cn.js';
import { ErrorState, Spinner } from '../components/feedback.js';
import { t } from '../i18n-more.js';
import { label } from '../i18n.js';
import { listViews } from '../model/views.js';
import { loadListView } from '../model/list-view.js';
import { useApp } from './context.js';
import { FormPage } from './form.js';
import { FilterBar, ViewTabs } from './list.js';
import { sayProblems } from '../model/say-error.js';

/**
 * Master-detail view (D-058): the view's list on the left, the selected record's form on
 * the right (`/<object>/views/<name>/<id>`). Arrow keys in the list move the selection and
 * the form follows; unsaved edits still ask before they are left.
 */
export function MasterDetailPage({
  def,
  view,
  id,
}: {
  def: ObjectDef;
  view: string;
  id: string | undefined;
}) {
  const { model, source, me, lang } = useApp();
  const object = def.name;
  const navigate = useNavigate();
  const search = useLocation().search;
  const query = search.replace(/^\?/, '');
  const q = useQuery({
    queryKey: ['list', object, view, query, lang, me.roles.join(',')],
    queryFn: () =>
      loadListView(
        source,
        model,
        object,
        query,
        { lang, roles: me.roles, userId: me.user.id },
        view,
      ),
    placeholderData: keepPreviousData,
  });
  const vm = q.data;
  const base = `/${object}/views/${view}`;
  const open = (rowId: string, replace = false) =>
    void navigate(`${base}/${rowId}${search}`, { replace });

  const rows = vm?.rows ?? [];
  const at = rows.findIndex((r) => r.id === id);
  function onKey(e: KeyboardEvent) {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (step) {
      e.preventDefault();
      const next = rows[at < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, at + step))];
      if (next && next.id !== id) open(next.id, true);
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const next = e.key === 'Home' ? rows[0] : rows[rows.length - 1];
      if (next) open(next.id, true);
    }
  }

  let list;
  if (q.isError)
    list = (
      <ErrorState
        lang={lang}
        lines={sayProblems(q.error, lang, model)}
        onRetry={() => void q.refetch()}
      />
    );
  else if (!vm) list = <Spinner label={t('state.loading', lang)} />;
  else
    list = (
      <ul
        role="listbox"
        tabIndex={0}
        aria-label={label(def.label, lang)}
        aria-activedescendant={at >= 0 ? `md-${rows[at]!.id}` : undefined}
        onKeyDown={onKey}
        className="flex max-h-[70vh] flex-col overflow-y-auto sd-card focus-visible:outline-2 focus-visible:outline-focus"
      >
        {rows.map((r) => (
          <li
            key={r.id}
            id={`md-${r.id}`}
            role="option"
            aria-selected={r.id === id}
            onClick={() => open(r.id)}
            className={cn(
              'flex min-h-11 cursor-pointer flex-col justify-center border-b border-border px-pad py-1.5 text-sm last:border-b-0',
              r.id === id ? 'bg-accent-soft' : 'hover:bg-surface-2',
            )}
          >
            <span className="font-medium">{r.cells[0]?.text || '—'}</span>
            {r.cells.length > 1 ? (
              <span className="truncate text-xs text-muted">
                {r.cells
                  .slice(1)
                  .map((c) => c.text)
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    );

  return (
    <section className="flex flex-col gap-3">
      <header className="flex items-center gap-2">
        <h1 className="text-xl font-semibold">{label(def.label, lang)}</h1>
        {vm ? <span className="text-sm text-muted">{vm.total}</span> : null}
      </header>
      <ViewTabs tabs={listViews(model, object, lang)} />
      <FilterBar
        def={def}
        view={view}
        query={query}
        onChange={(next) => void navigate({ search: next })}
      />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(14rem,1fr)_2fr]">
        {/* A phone shows the list or the record, not one under the other. */}
        <div className={cn(id && 'max-md:hidden')}>{list}</div>
        <div>
          {id ? (
            <FormPage key={id} def={def} id={id} back={`${base}${search}`} />
          ) : (
            <p className="p-8 text-center text-sm text-muted max-md:hidden">
              {t('detail.pick', lang)}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
