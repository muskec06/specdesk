// SPDX-License-Identifier: AGPL-3.0-or-later
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, NavLink, useParams } from 'react-router';
import { cn } from '../cn.js';
import { ErrorState, Spinner } from '../components/feedback.js';
import { t } from '../i18n.js';
import { studioModel, type StudioKind } from '../model/studio.js';
import { useApp } from './context.js';
import { ObjectEditor } from './object-editor.js';

const KINDS: StudioKind[] = ['object', 'view', 'page'];

/** Studio shell (D-091): objects, views and pages of the spec, and the check results. */
export function StudioPage() {
  const { source, model, me, lang } = useApp();
  const { kind, name } = useParams();
  const q = useQuery({
    queryKey: ['studio', 'check'],
    queryFn: () => source.studioCheck!(),
    enabled: Boolean(me.studio && source.studioCheck),
  });
  if (!me.studio || !source.studioCheck) return <Navigate to="/" replace />;
  if (q.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (q.isError)
    return (
      <ErrorState
        lang={lang}
        lines={[q.error instanceof Error ? q.error.message : String(q.error)]}
        onRetry={() => void q.refetch()}
      />
    );
  const vm = studioModel(model, q.data, lang, kind && name ? { kind, name } : undefined);

  return (
    <div className="flex flex-col gap-4 md:flex-row">
      <aside className="flex w-full flex-col gap-3 md:w-60" aria-label={t('studio.title', lang)}>
        <h1 className="text-xl font-semibold">{t('studio.title', lang)}</h1>
        {KINDS.map((k) => {
          const of = vm.items.filter((i) => i.kind === k);
          if (!of.length) return null;
          return (
            <div key={k} role="group" aria-label={t(`studio.${k}`, lang)} className="flex flex-col">
              <p className="px-2 text-xs font-medium tracking-wide text-muted uppercase">
                {t(`studio.${k}`, lang)}
              </p>
              {of.map((i) => (
                <NavLink
                  key={i.route}
                  to={i.route}
                  className={({ isActive }) =>
                    cn(
                      'flex justify-between rounded-sd-sm px-2 py-1 text-sm',
                      isActive ? 'bg-accent-soft text-accent' : 'hover:bg-surface-2',
                    )
                  }
                >
                  <span>{i.label}</span>
                  {i.errors ? (
                    <span
                      className="text-danger"
                      aria-label={t('studio.errors', lang, { n: i.errors })}
                    >
                      {i.errors}
                    </span>
                  ) : null}
                </NavLink>
              ))}
            </div>
          );
        })}
      </aside>
      <div className="flex flex-1 flex-col gap-4">
        <section className="rounded-sd-md border border-border p-4">
          {vm.selected ? (
            <>
              <h2 className="text-lg font-semibold">{vm.selected.label}</h2>
              <p className="text-sm text-muted">
                {t('studio.file', lang)}: <code>{vm.selected.file}</code>
              </p>
              {vm.selected.kind === 'object' && source.studioFile && source.studioPatch ? (
                <ObjectEditor
                  key={vm.selected.file}
                  path={vm.selected.file}
                  checked={q.data.diagnostics.filter((d) => d.file === vm.selected!.file)}
                />
              ) : (
                <p className="mt-2 text-sm">{t('studio.soon', lang)}</p>
              )}
            </>
          ) : (
            <p className="text-sm text-muted">{t('studio.pick', lang)}</p>
          )}
        </section>
        <section aria-label={t('studio.check', lang)} className="flex flex-col gap-2">
          <h2 className="font-semibold">
            {t('studio.check', lang)}:{' '}
            <span className={vm.ok && !vm.groups.length ? 'text-success' : 'text-danger'}>
              {vm.groups.length
                ? t('studio.errors', lang, {
                    n: vm.groups.reduce((n, g) => n + g.diagnostics.length, 0),
                  })
                : t('studio.ok', lang)}
            </span>
          </h2>
          {vm.groups.map((g) => (
            <div key={g.file} className="flex flex-col gap-1">
              <p className="text-sm font-medium">
                {g.item ? <Link to={g.item.route}>{g.file}</Link> : g.file}
              </p>
              <ul className="flex flex-col gap-1 pl-3 text-sm">
                {g.diagnostics.map((d, i) => (
                  <li key={i}>
                    <span className="font-mono">
                      {d.line} {d.code}
                    </span>{' '}
                    {d.message}
                    <span className="block text-muted">{d.hint}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
