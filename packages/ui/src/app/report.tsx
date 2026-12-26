// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Report screen (D-109): the grouped table computed by the server, first-level groups
 * collapsible with subtotals, the chart above, runtime filters, drill down and CSV export.
 */
import type { ObjectDef } from '@specdesk/spec/browser';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { DropdownMenu } from '../components/overlays.js';
import { EmptyState, ErrorState, Spinner } from '../components/feedback.js';
import { label } from '../i18n.js';
import { t } from '../i18n-more.js';
import { loadReportView, reportCsv, type ReportViewModel } from '../model/report.js';
import { listViews } from '../model/views.js';
import { Chart } from './charts.js';
import { useApp } from './context.js';
import { ReportMailButton } from './report-mail.js';
import { FilterBar, ViewTabs } from './list.js';
import { sayProblems } from '../model/say-error.js';

export function ReportPage({ def, view }: { def: ObjectDef; view: string }) {
  const { model, source, me, lang } = useApp();
  const object = def.name;
  const navigate = useNavigate();
  const query = useLocation().search.replace(/^\?/, '');
  const q = useQuery({
    queryKey: ['report', object, view, query, lang, me.roles.join(',')],
    queryFn: () =>
      loadReportView(source, model, object, view, query, {
        lang,
        roles: me.roles,
        userId: me.user.id,
      }),
    placeholderData: keepPreviousData,
  });
  const vm = q.data;
  let body;
  if (q.isError)
    body = (
      <ErrorState
        lang={lang}
        lines={sayProblems(q.error, lang, model.objects)}
        onRetry={() => void q.refetch()}
      />
    );
  else if (!vm) body = <Spinner label={t('state.loading', lang)} />;
  else if (!vm.rows.length) body = <EmptyState title={t('dash.empty', lang)} />;
  else
    body = (
      <>
        {vm.chartModel ? (
          <div className="sd-card p-4">
            <Chart c={vm.chartModel} lang={lang} />
          </div>
        ) : null}
        <ReportTable vm={vm} />
        {vm.note ? <p className="text-sm text-muted">{vm.note}</p> : null}
        {vm.truncated ? (
          <p role="status" className="text-sm text-warning">
            {t('report.truncated', lang, { n: vm.rows.length })}
          </p>
        ) : null}
      </>
    );

  return (
    <section className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">{label(def.label, lang)}</h1>
        {vm ? <span className="text-sm text-muted">{vm.title}</span> : null}
        <div className="ml-auto flex gap-2">
          {me.mail && source.saveReportMail ? (
            <ReportMailButton object={object} view={view} query={query} />
          ) : null}
          {vm?.rows.length ? (
            <DropdownMenu
              trigger={
                <Button size="sm" variant="secondary" icon="download">
                  {t('list.export', lang)}
                </Button>
              }
              items={[
                ...(source.reportUrl
                  ? [
                      {
                        label: t('export.xlsx', lang),
                        href: source.reportUrl(object, view, query, lang),
                      },
                    ]
                  : []),
                {
                  label: t('export.csv', lang),
                  href: `data:text/csv;charset=utf-8,${encodeURIComponent(reportCsv(vm))}`,
                  download: `${object}-${view}.csv`,
                },
              ]}
            />
          ) : null}
        </div>
      </header>
      <ViewTabs tabs={listViews(model, object, lang)} />
      <FilterBar def={def} query={query} onChange={(next) => void navigate({ search: next })} />
      {body}
    </section>
  );
}

function ReportTable({ vm }: { vm: ReportViewModel }) {
  const { lang } = useApp();
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const num = (i: number) => vm.columns[i]?.align === 'right';
  const cellClass = (i: number) =>
    cn(
      'px-3 py-1.5 whitespace-nowrap touch:py-3',
      num(i) ? 'text-right tabular-nums' : 'text-left',
    );
  const measures = vm.columns.length - vm.groups;
  const row = (i: number, lead: number) => {
    const r = vm.rows[i]!;
    return (
      <tr key={i} className="border-t border-border">
        {r.cells.map((c, j) =>
          j < lead ? (
            <td key={j} className={cellClass(j)} />
          ) : j === vm.groups - 1 && r.href ? (
            <td key={j} className={cellClass(j)}>
              <Link
                to={r.href}
                className="sd-tap text-accent hover:underline"
                aria-label={t('report.records', lang, {
                  group: r.cells.slice(0, vm.groups).join(' · '),
                })}
              >
                {c}
              </Link>
            </td>
          ) : (
            <td key={j} className={cellClass(j)}>
              {c}
            </td>
          ),
        )}
      </tr>
    );
  };
  const id = (k: string | null) => k ?? '\u0000';
  return (
    <div className="relative overflow-x-auto sd-card">
      <table className="w-full text-sm" aria-label={vm.title}>
        <thead className="bg-surface-2 text-xs text-muted">
          <tr>
            {vm.columns.map((c, i) => (
              <th key={c.field} scope="col" className={cn(cellClass(i), 'font-medium')}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {vm.sections
            ? vm.sections.flatMap((s) => {
                const open = !closed.has(id(s.key));
                const toggle = () =>
                  setClosed((prev) => {
                    const next = new Set(prev);
                    if (open) next.add(id(s.key));
                    else next.delete(id(s.key));
                    return next;
                  });
                return [
                  <tr key={`s-${id(s.key)}`} className="border-t border-border bg-surface-2/50">
                    <th
                      scope="rowgroup"
                      className="px-3 py-1.5 text-left font-medium whitespace-nowrap"
                    >
                      <button
                        type="button"
                        className="mr-1 inline-block w-4 text-muted touch:-my-3 touch:-ml-3 touch:h-11 touch:w-11"
                        aria-expanded={open}
                        aria-label={t(open ? 'report.collapse' : 'report.expand', lang, {
                          group: s.label,
                        })}
                        onClick={toggle}
                      >
                        {open ? '▾' : '▸'}
                      </button>
                      {s.href ? (
                        <Link to={s.href} className="sd-tap hover:underline">
                          {s.label}
                        </Link>
                      ) : (
                        s.label
                      )}
                    </th>
                    <td colSpan={vm.groups - 1} />
                    {s.subtotal.map((c, m) => (
                      <td key={m} className={cn(cellClass(vm.groups + m), 'font-medium')}>
                        {c}
                      </td>
                    ))}
                  </tr>,
                  ...(open ? s.rows.map((i) => row(i, 1)) : []),
                ];
              })
            : vm.rows.map((_, i) => row(i, 0))}
        </tbody>
        {vm.totals ? (
          <tfoot>
            <tr className="border-t-2 border-border font-semibold">
              {vm.groups ? (
                <th
                  scope="row"
                  colSpan={vm.groups}
                  className="px-3 py-1.5 text-left whitespace-nowrap"
                >
                  {vm.totalLabel}
                </th>
              ) : null}
              {vm.totals.slice(0, measures).map((c, m) => (
                <td key={m} className={cellClass(vm.groups + m)}>
                  {c}
                </td>
              ))}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}
