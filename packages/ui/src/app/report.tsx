// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Report screen (D-109): the grouped table computed by the server, first-level groups
 * collapsible with subtotals, the chart above, runtime filters, drill down and CSV export.
 */
import { MARK_SIGNS, type ObjectDef } from '@specdesk/spec/browser';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { DropdownMenu } from '../components/overlays.js';
import { EmptyState, ErrorState, Spinner } from '../components/feedback.js';
import { label, type Lang } from '../i18n.js';
import { t } from '../i18n-more.js';
import {
  loadReportView,
  reportCsv,
  type ReportCrossModel,
  type ReportMark,
  type ReportViewModel,
} from '../model/report.js';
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
        {vm.cross ? <CrossTable vm={vm} cross={vm.cross} /> : <ReportTable vm={vm} />}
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

const MARKED = {
  danger: 'bg-danger-soft text-danger',
  warning: 'bg-warning-soft text-warning',
  success: 'bg-success-soft text-success',
};

/** A number with what it means (D-298): a sign, a word for who hears it, and a bar below. */
function Marked({
  mark,
  lang,
  children,
}: {
  mark: ReportMark | undefined;
  lang: Lang;
  children: ReactNode;
}) {
  if (!mark) return children;
  const { tone, bar } = mark;
  return (
    <>
      {tone ? (
        <span
          className={cn(
            '-mr-1.5 rounded-sd-sm px-1.5 py-0.5 font-medium [print-color-adjust:exact]',
            MARKED[tone],
          )}
        >
          <span aria-hidden="true">{MARK_SIGNS[tone]} </span>
          <span className="sr-only">{t(`mark.${tone}`, lang)}: </span>
          {children}
        </span>
      ) : (
        children
      )}
      {bar ? (
        <span aria-hidden="true" className="mt-1 block h-1">
          <span
            className="ml-auto block h-1 rounded-full bg-accent [print-color-adjust:exact]"
            style={{ width: `${Math.max(2, Math.round(bar * 100))}%` }}
          />
        </span>
      ) : null}
    </>
  );
}

/** One group across (D-295): the first column stays in view, a cell leads to its records. */
function CrossTable({ vm, cross }: { vm: ReportViewModel; cross: ReportCrossModel }) {
  const { lang } = useApp();
  const per = cross.measures.length;
  const many = per > 1;
  const PAD = 'px-3 py-1.5 touch:py-3';
  const CELL = `${PAD} whitespace-nowrap`;
  // Small print: more room, so that a head is as high as a thumb.
  const HEAD = 'px-3 py-1.5 whitespace-nowrap font-medium touch:py-4';
  const NUM = cn(CELL, 'text-right tabular-nums');
  // Long names give way on a phone, so that a month fits beside them.
  const FIRST =
    'sticky left-0 z-10 max-w-32 min-w-28 whitespace-normal break-words border-r border-border sm:max-w-72';
  const lead = vm.columns.slice(0, vm.groups);
  /** The start of a head's columns, and the total, stand apart. */
  const edge = (j: number) => {
    const h = cross.heads[Math.floor(j / per)]!;
    return cn(
      (many || h.total) && j % per === 0 && 'border-l border-border',
      h.total && 'font-semibold',
    );
  };
  const link = (to: string, name: string, text: string) => (
    <Link
      to={to}
      aria-label={t('report.records', lang, { group: name })}
      className="sd-tap hover:text-accent hover:underline"
    >
      {text}
    </Link>
  );
  return (
    <div className="relative overflow-x-auto sd-card">
      <table className="w-full text-sm" aria-label={vm.title}>
        <thead className="text-xs text-muted">
          <tr className="bg-surface-2">
            {lead.map((c, i) => (
              <th
                key={c.field}
                scope="col"
                rowSpan={many ? 2 : 1}
                className={cn('text-left font-medium', i ? CELL : cn(PAD, FIRST, 'bg-surface-2'))}
              >
                {c.label}
              </th>
            ))}
            {cross.heads.map((h, i) => (
              <th
                key={i}
                scope={many ? 'colgroup' : 'col'}
                colSpan={per}
                className={cn(HEAD, many ? 'text-left' : 'text-right', edge(i * per))}
              >
                {h.href ? link(h.href, `${cross.label}: ${h.label}`, h.label) : h.label}
              </th>
            ))}
          </tr>
          {many ? (
            <tr className="bg-surface-2">
              {vm.columns.slice(vm.groups).map((c, j) => (
                <th key={c.field} scope="col" className={cn(NUM, 'font-medium', edge(j))}>
                  {cross.measures[j % per]}
                </th>
              ))}
            </tr>
          ) : null}
        </thead>
        <tbody>
          {vm.rows.map((r, i) => {
            const name = r.cells.slice(0, vm.groups).join(' · ');
            return (
              <tr key={i} className="border-t border-border">
                {r.cells.slice(0, vm.groups).map((c, j) => (
                  <th
                    key={j}
                    scope="row"
                    className={cn('text-left font-normal', j ? CELL : cn(PAD, FIRST, 'bg-surface'))}
                  >
                    {j === vm.groups - 1 && r.href ? link(r.href, name, c) : c}
                  </th>
                ))}
                {r.cells.slice(vm.groups).map((c, j) => {
                  const at = Math.floor(j / per);
                  const mark = r.marks?.[j];
                  const to = j % per === 0 ? r.hrefs?.[at] : undefined;
                  return (
                    <td key={j} className={cn(NUM, edge(j))}>
                      <Marked mark={mark} lang={lang}>
                        {to
                          ? link(
                              to,
                              `${name} · ${cross.heads[at]!.label}: ${mark?.tone ? `${t(`mark.${mark.tone}`, lang)}: ` : ''}${c}`,
                              c,
                            )
                          : c}
                      </Marked>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
        {vm.totals ? (
          <tfoot>
            <tr className="border-t-2 border-border font-semibold">
              <th scope="row" className={cn(PAD, 'text-left', FIRST, 'bg-surface')}>
                {vm.totalLabel}
              </th>
              {vm.groups > 1 ? <td colSpan={vm.groups - 1} /> : null}
              {vm.totals.map((c, j) => (
                <td key={j} className={cn(NUM, edge(j))}>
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
              <Marked mark={r.marks?.[j - vm.groups]} lang={lang}>
                {c}
              </Marked>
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
