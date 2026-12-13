// SPDX-License-Identifier: AGPL-3.0-or-later
import type { PageDef } from '@specdesk/spec/browser';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { cn } from '../cn.js';
import { ErrorState, Spinner } from '../components/feedback.js';
import { t } from '../i18n.js';
import { loadDashboard, type BlockModel } from '../model/dashboard.js';
import { SourceError } from '../model/source.js';
import { Chart } from './charts.js';
import { useApp } from './context.js';
import { Markdown } from './markdown.js';

const SPAN = ['', 'md:col-span-1', 'md:col-span-2', 'md:col-span-3', 'md:col-span-4'];

function BlockView({ b }: { b: BlockModel }) {
  const { lang } = useApp();
  const card = 'rounded-sd border border-border bg-surface p-pad';
  switch (b.kind) {
    case 'text':
      return <Markdown text={b.text} />;
    case 'kpi':
      return (
        <Link to={b.href} className={cn(card, 'flex flex-col gap-1 hover:border-accent')}>
          <span className="text-sm text-muted">{b.label}</span>
          <span className="text-2xl font-semibold tabular-nums">{b.value}</span>
          {b.previous !== undefined ? (
            <span className="text-xs text-muted">
              {b.change !== undefined ? (
                <span className="font-medium text-text">
                  {`${b.change > 0 ? '▲ +' : b.change < 0 ? '▼ ' : ''}${b.change}% `}
                </span>
              ) : null}
              {t('dash.previous', lang, { period: b.period ?? '', value: b.previous })}
            </span>
          ) : null}
        </Link>
      );
    case 'chart':
      return (
        <section className={card} aria-label={b.label}>
          <h2 className="mb-2 text-sm font-semibold">{b.label}</h2>
          <Chart c={b} lang={lang} />
        </section>
      );
    case 'list':
      return (
        <section className={card} aria-label={b.label}>
          <header className="mb-2 flex items-center">
            <h2 className="flex-1 text-sm font-semibold">{b.label}</h2>
            <Link to={b.href} className="text-xs text-muted underline">
              {t('dash.open', lang)}
            </Link>
          </header>
          {b.list.rows.length ? (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted">
                  {b.list.columns.map((c) => (
                    <th
                      key={c.field}
                      className={cn('py-1 font-medium', c.align === 'right' && 'text-right')}
                    >
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.list.rows.map((r) => (
                  <tr key={r.id} className="border-t border-border">
                    {r.cells.map((c, i) => (
                      <td
                        key={b.list.columns[i]!.field}
                        className={cn(
                          'py-1',
                          b.list.columns[i]!.align === 'right' && 'text-right tabular-nums',
                        )}
                      >
                        {i === 0 ? <Link to={r.href}>{c.text || '—'}</Link> : c.text}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-muted">{t('dash.empty', lang)}</p>
          )}
        </section>
      );
    case 'links':
      return (
        <nav aria-label={t('dash.links', lang)} className="flex flex-wrap gap-2">
          {b.links.map((l) => (
            <Link
              key={l.href}
              to={l.href}
              className={cn(
                'rounded-sd border px-3 py-1.5 text-sm',
                /\/new(\?|$)/.test(l.href)
                  ? 'border-accent bg-accent text-accent-text'
                  : 'border-border hover:border-accent',
              )}
            >
              {l.label}
            </Link>
          ))}
        </nav>
      );
    case 'error':
      return <ErrorState lang={lang} title={b.label} lines={b.lines} />;
  }
}

/** A dashboard page (`/p/<name>`, D-059): blocks on a 4-column grid. */
export function DashboardPage({ page }: { page: PageDef }) {
  const { model, source, me, lang } = useApp();
  const q = useQuery({
    queryKey: ['page', page.name, lang, me.roles.join(',')],
    queryFn: () =>
      loadDashboard(source, model, page, { lang, roles: me.roles, userId: me.user.id }),
  });
  if (q.isError)
    return (
      <ErrorState
        lang={lang}
        lines={q.error instanceof SourceError ? q.error.lines() : [String(q.error)]}
        onRetry={() => void q.refetch()}
      />
    );
  if (!q.data) return <Spinner label={t('state.loading', lang)} />;
  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-xl font-semibold">{q.data.title}</h1>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        {q.data.blocks.map((b, i) => (
          <div key={i} className={SPAN[b.width] ?? SPAN[4]}>
            <BlockView b={b} />
          </div>
        ))}
      </div>
    </section>
  );
}
