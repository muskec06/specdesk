// SPDX-License-Identifier: AGPL-3.0-or-later
import type { PageDef } from '@specdesk/spec/browser';
import { useQuery } from '@tanstack/react-query';
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { cn } from '../cn.js';
import { ErrorState, LoadingRows } from '../components/feedback.js';
import { Button } from '../components/button.js';
import { t } from '../i18n-more.js';
import type { MessageKey } from '../i18n.js';
import { parseMarkdown } from '../model/markdown.js';
import { loadDashboard, type News } from '../model/dashboard.js';
import type {
  BlockModel,
  DashboardModel,
  Picture,
  SectionModel,
  TabsModel,
} from '../model/dashboard-models.js';
import { chooseOpen, choosePick, OPEN, PICK, pickValue } from '../model/picks.js';
import { Chart, Trend } from './charts.js';
import { ActivityItem } from './activity.js';
import { CellText } from './cell-text.js';
import { useApp } from './context.js';
import { usePhone } from './phone.js';
import { RecordCards } from './record-cards.js';
import { CardFoot, ListFoot } from './sums.js';
import { ComponentBlock, ComponentPage } from './component-block.js';
import { Markdown } from './markdown.js';
import { PageFilters, PickLine } from './page-filters.js';
import { RecordBlock } from './record-block.js';
import { Attention } from './attention.js';
import { StatusStrip } from './status-strip.js';
import { lazyPage } from './lazy-page.js';
import { PageText, WindowPageContext } from './window-page.js';
import { sayErrorLine, sayProblems } from '../model/say-error.js';

const SignalBlock = lazyPage(() => import('./signal-block.js').then((m) => m.SignalBlock));

// Static class names so Tailwind sees them (faz-12/02): phones 1 column, tablets 2, wide N.
const GRID_MD = ['', 'md:grid-cols-1', 'md:grid-cols-2'];
const GRID_LG = ['', 'lg:grid-cols-1', 'lg:grid-cols-2', 'lg:grid-cols-3', 'lg:grid-cols-4'];
const SPAN_MD = ['', 'md:col-span-1', 'md:col-span-2'];
const SPAN_LG = ['', 'lg:col-span-1', 'lg:col-span-2', 'lg:col-span-3', 'lg:col-span-4'];
const CARD = 'sd-card p-4';

/** Chooses a part of a chart for the page (faz-30/03); none where blocks stand without a page. */
const PickContext = createContext<((pick: string, open?: string) => void) | undefined>(undefined);

/** A grid of `columns` on wide screens; each cell takes its span. */
export function Grid({ columns, blocks }: { columns: number; blocks: BlockModel[] }) {
  const { lang } = useApp();
  return (
    <div
      data-columns={columns}
      className={cn('grid grid-cols-1 gap-3', GRID_MD[Math.min(columns, 2)], GRID_LG[columns])}
    >
      {blocks.map((b, i) => (
        <div
          key={i}
          className={cn(
            'col-span-1 min-w-0',
            b.unfollowed ? 'flex flex-col gap-1 *:first:flex-1' : '*:h-full',
            SPAN_MD[b.spanMd],
            SPAN_LG[b.span],
          )}
        >
          <BlockView b={b} />
          {b.unfollowed ? (
            <p className="px-1 text-xs text-muted">
              {t('dash.unfollowed', lang, { filters: b.unfollowed.join(', ') })}
            </p>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function SectionView({ b }: { b: SectionModel }) {
  const head = (
    <>
      {b.label ? <span className="font-semibold">{b.label}</span> : null}
      {b.description ? (
        <span className="block text-sm font-normal text-muted">{b.description}</span>
      ) : null}
    </>
  );
  const grid = <Grid columns={b.columns} blocks={b.blocks} />;
  const frame = cn('flex flex-col gap-3', b.framed && CARD);
  if (b.collapsible)
    return (
      <details open={!b.collapsed} className={frame} aria-label={b.label}>
        <summary className="cursor-pointer">{head}</summary>
        {grid}
      </details>
    );
  return (
    <section aria-label={b.label} className={frame}>
      {b.label || b.description ? <h2>{head}</h2> : null}
      {grid}
    </section>
  );
}

let tabsSeq = 0;

function TabsView({ b, columns }: { b: TabsModel; columns: number }) {
  const [active, setActive] = useState(0);
  const [id] = useState(() => `sd-tabs-${++tabsSeq}`);
  const onKey = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    const next = (active + by + b.tabs.length) % b.tabs.length;
    setActive(next);
    document.getElementById(`${id}-tab-${next}`)?.focus();
  };
  return (
    <div className="flex flex-col gap-3">
      <div
        role="tablist"
        className="relative flex gap-1 overflow-x-auto border-b border-border"
        onKeyDown={onKey}
      >
        {b.tabs.map((t, i) => (
          <button
            key={i}
            id={`${id}-tab-${i}`}
            type="button"
            role="tab"
            aria-selected={i === active}
            aria-controls={`${id}-panel`}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            className={cn(
              '-mb-px shrink-0 border-b-2 px-3 py-1.5 text-sm whitespace-nowrap touch:min-h-11',
              i === active
                ? 'border-accent font-medium text-accent'
                : 'border-transparent text-muted hover:text-text',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${active}`}>
        <Grid columns={columns} blocks={b.tabs[active]!.blocks} />
      </div>
    </div>
  );
}

/** Title, subtitle, cover or accent band, and action buttons of a page (faz-12/02). */
function PageHeader({ vm }: { vm: DashboardModel }) {
  const { source } = useApp();
  // A page that opens with a heading of its own is not titled twice.
  const first = vm.blocks[0];
  if (
    !vm.subtitle &&
    !vm.cover &&
    !vm.band &&
    !vm.actions.length &&
    first?.kind === 'text' &&
    parseMarkdown(first.text)[0]?.t === 'heading'
  )
    return <h1 className="sr-only">{vm.title}</h1>;
  const title = (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <h1 className={cn('font-semibold', vm.band ? 'text-2xl' : 'text-xl')}>{vm.title}</h1>
      {vm.subtitle ? (
        <p className={cn('text-sm', !vm.band && 'text-muted')}>{vm.subtitle}</p>
      ) : null}
    </div>
  );
  const actions: ReactNode = vm.actions.length ? (
    <nav aria-label={vm.title} className="flex flex-wrap gap-2">
      {vm.actions.map((l) => (
        <ActionLink key={l.href} href={l.href} label={l.label} onBand={vm.band ?? false} />
      ))}
    </nav>
  ) : null;
  return (
    <header className="flex flex-col gap-3">
      {vm.cover && source.assetUrl ? (
        <img
          src={source.assetUrl(vm.cover)}
          alt=""
          className="h-36 w-full rounded-sd object-cover"
        />
      ) : null}
      <div
        className={cn(
          'flex flex-wrap items-center gap-3',
          vm.band && 'sd-band rounded-sd px-5 py-4',
        )}
      >
        {title}
        {actions}
      </div>
    </header>
  );
}

function ActionLink({ href, label, onBand }: { href: string; label: string; onBand: boolean }) {
  const primary = /\/new(\?|$)/.test(href);
  return (
    <Link
      to={href}
      className={cn(
        'rounded-sd border px-3 py-1.5 text-sm touch:py-3',
        onBand
          ? primary
            ? 'border-transparent bg-(--band-text) font-medium text-(--band)'
            : 'border-current/40 hover:border-current'
          : primary
            ? 'border-accent bg-accent text-accent-text'
            : 'border-border bg-surface hover:border-accent',
      )}
    >
      {label}
    </Link>
  );
}

/** ▲ +12%, ▼ -5%, or — when nothing changed (the arrow is not the only cue: the sign is). */
export function changeText(r: { change?: number; direction: 'up' | 'down' | 'flat' }): string {
  const arrow = r.direction === 'up' ? '▲' : r.direction === 'down' ? '▼' : '—';
  if (r.direction === 'flat') return r.change === undefined ? arrow : '0%';
  return r.change === undefined ? arrow : `${arrow} ${r.change > 0 ? '+' : ''}${r.change}%`;
}

/** Green and red only where the app says which way is good (`better`, D-226). */
const NEWS: Record<News, string> = {
  better: 'bg-success-soft text-success',
  worse: 'bg-danger-soft text-danger',
};

const HEIGHT = { small: 'h-32', medium: 'h-48', large: 'h-72' } as const;
const FIT = { cover: 'object-cover', contain: 'object-contain' } as const;

/** One picture of an image or gallery block (faz-12/03b); a link when it has one. */
function Figure({
  p,
  fit,
  height,
}: {
  p: Picture;
  fit: keyof typeof FIT;
  height: keyof typeof HEIGHT;
}) {
  const img = p.url ? (
    <img
      src={p.url}
      alt={p.alt}
      loading="lazy"
      className={cn('w-full rounded-sd bg-surface-2', HEIGHT[height], FIT[fit])}
    />
  ) : (
    <span className={cn('block w-full rounded-sd bg-surface-2', HEIGHT[height])} />
  );
  const body = (
    <figure className="flex flex-col gap-1">
      {img}
      {p.caption ? (
        // The image's alt text already names the record: read it once.
        <figcaption
          className="truncate text-xs text-muted"
          aria-hidden={p.caption === p.alt ? true : undefined}
        >
          {p.caption}
        </figcaption>
      ) : null}
    </figure>
  );
  return p.href ? (
    <Link to={p.href} className="block hover:opacity-90">
      {body}
    </Link>
  ) : (
    body
  );
}

/** What the amounts of a block are in, when they were converted. */
function Note({ text }: { text: string | undefined }) {
  return text ? <span className="mt-1 block text-xs text-muted">{text}</span> : null;
}

/** Into the chosen year, quarter or month, and out again (faz-31/06b): below the chart, which stays. */
function Depth({
  b,
  go,
}: {
  b: Extract<BlockModel, { kind: 'chart' }>;
  go: (pick: string, open: string) => void;
}) {
  const { lang } = useApp();
  const box = useRef<HTMLDivElement>(null);
  // The button that was pressed goes with what it did: its opposite takes the keys.
  const pressed = useRef(false);
  useLayoutEffect(() => {
    if (!pressed.current || box.current?.contains(document.activeElement)) return;
    const next = box.current?.querySelector('button');
    if (next) {
      pressed.current = false;
      next.focus();
    }
  });
  const { opened, inside } = b;
  const down = inside && b.picked ? pickValue(b.picks!, b.picked) : undefined;
  const press = (pick: string, open: string) => {
    pressed.current = true;
    go(pick, open);
  };
  return (
    <div ref={box} className="flex flex-wrap gap-2 [&:has(button)]:mt-2">
      {opened ? (
        <Button key="out" size="sm" onClick={() => press(opened.part, opened.back)}>
          {`← ${t(`open.out.${opened.unit}` as MessageKey, lang)}`}
        </Button>
      ) : null}
      {down ? (
        <Button key="in" size="sm" onClick={() => press('', down)}>
          {t(`open.in.${inside!}` as MessageKey, lang, {
            part: b.points.find((p) => p.key === b.picked)?.label ?? '',
          })}
        </Button>
      ) : null}
    </div>
  );
}

function BlockView({ b }: { b: BlockModel }) {
  const { model, lang } = useApp();
  const phone = usePhone();
  const pick = useContext(PickContext);
  const card = 'card' in b && b.card === false ? '' : CARD;
  switch (b.kind) {
    case 'text':
      return <Markdown text={b.text} />;
    case 'kpi':
      return (
        <Link to={b.href} className={cn(card, 'flex flex-col gap-1 hover:border-accent')}>
          <span className="text-sm text-muted">{b.label}</span>
          <span className="flex items-end justify-between gap-3">
            <span className="text-2xl font-semibold tabular-nums">{b.value}</span>
            {b.trend?.some((v) => v) ? <Trend values={b.trend} /> : null}
          </span>
          {b.previous !== undefined || b.about ? (
            <span className="text-xs text-muted">
              {b.change !== undefined ? (
                <span
                  className={cn(
                    'rounded-full px-1.5 py-0.5 font-medium',
                    b.news ? NEWS[b.news] : 'bg-surface-2 text-text',
                  )}
                >
                  {`${b.change > 0 ? '▲ +' : b.change < 0 ? '▼ ' : ''}${b.change}%`}
                </span>
              ) : null}
              {b.change !== undefined ? ' ' : null}
              {b.about ?? t('dash.previous', lang, { period: b.period ?? '', value: b.previous! })}
            </span>
          ) : null}
          <Note text={b.note} />
        </Link>
      );
    case 'chart':
      return (
        <section className={card} aria-label={b.label}>
          <header className="mb-2 flex items-center touch:min-h-11">
            <h2 className="flex-1 text-sm font-semibold">
              {b.label}
              {b.opened ? <span className="font-normal"> · {b.opened.text}</span> : null}
            </h2>
            {b.href ? (
              <Link
                to={b.href}
                className="sd-tap text-xs text-muted hover:text-text hover:underline"
              >
                {t('dash.open', lang)}
              </Link>
            ) : null}
          </header>
          <Chart
            c={b}
            lang={lang}
            onPick={
              pick && b.picks !== undefined
                ? (key) => pick(b.picked === key ? '' : pickValue(b.picks!, key))
                : undefined
            }
          />
          {pick ? <Depth b={b} go={pick} /> : null}
          <Note text={b.note} />
        </section>
      );
    case 'signal':
      return <SignalBlock b={b} card={card} />;
    case 'list':
      return (
        <section className={card} aria-label={b.label}>
          <header className="mb-2 flex items-center touch:min-h-11">
            <h2 className="flex-1 text-sm font-semibold">{b.label}</h2>
            <Link to={b.href} className="sd-tap text-xs text-muted hover:text-text hover:underline">
              {t('dash.open', lang)}
            </Link>
          </header>
          {b.list.rows.length && phone ? (
            <>
              <RecordCards label={b.label} columns={b.list.columns} rows={b.list.rows} />
              {b.list.totals ? (
                <div className="border-t-2 border-border">
                  <CardFoot columns={b.list.columns} totals={b.list.totals} />
                </div>
              ) : null}
            </>
          ) : b.list.rows.length ? (
            // A narrow window scrolls the table sideways instead of breaking values (faz-12/05b).
            <div className="relative overflow-x-auto">
              <table className="w-full text-sm whitespace-nowrap">
                <thead>
                  <tr className="text-left text-muted">
                    {b.list.columns.map((c) => (
                      <th
                        key={c.field}
                        className={cn('py-1 pr-3 font-medium', c.align === 'right' && 'text-right')}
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
                            'py-1 pr-3',
                            b.list.columns[i]!.align === 'right' && 'text-right tabular-nums',
                          )}
                        >
                          {i === 0 ? (
                            <Link
                              to={r.href}
                              className="font-semibold text-text hover:text-accent hover:underline"
                            >
                              <CellText cell={{ text: c.text || '—', mark: c.mark }} />
                            </Link>
                          ) : (
                            <CellText cell={c} />
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                {b.list.totals ? (
                  <ListFoot columns={b.list.columns} totals={b.list.totals} pad="py-1 pr-3" />
                ) : null}
              </table>
            </div>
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
                'rounded-sd border px-3 py-1.5 text-sm touch:py-3',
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
      return (
        <ErrorState
          lang={lang}
          title={b.label}
          lines={b.lines.map((l) => sayErrorLine(l, model, lang))}
        />
      );
    case 'timeline':
      return (
        <section className={card} aria-label={b.label}>
          <header className="mb-2 flex items-center touch:min-h-11">
            <h2 className="flex-1 text-sm font-semibold">{b.label}</h2>
            <Link to={b.href} className="sd-tap text-xs text-muted hover:text-text hover:underline">
              {t('dash.open', lang)}
            </Link>
          </header>
          {b.days.length ? (
            <ol className="flex flex-col gap-3">
              {b.days.map((d) => (
                <li key={d.day} className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-muted">{d.day}</span>
                  <ul className="flex flex-col gap-1 border-l-2 border-border pl-3">
                    {d.items.map((i) => (
                      <li key={i.href} className="text-sm">
                        <Link to={i.href}>{i.title}</Link>
                        {i.details.length ? (
                          <span className="text-muted"> · {i.details.join(' · ')}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted">{t('dash.empty', lang)}</p>
          )}
        </section>
      );
    case 'activity':
      return (
        <section className={card} aria-label={b.label}>
          <header className="mb-2 flex items-center touch:min-h-11">
            <h2 className="flex-1 text-sm font-semibold">{b.label}</h2>
            <Link to={b.href} className="sd-tap text-xs text-muted hover:text-text hover:underline">
              {t('dash.open', lang)}
            </Link>
          </header>
          {b.items.length ? (
            <ol className="flex flex-col gap-2 text-sm">
              {b.items.map((a) => (
                <ActivityItem key={a.id} a={a} title={a.title} href={a.href} />
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted">{t('dash.empty', lang)}</p>
          )}
        </section>
      );
    case 'progress':
      return (
        <Link to={b.href} className={cn(card, 'flex flex-col gap-2 hover:border-accent')}>
          <span className="text-sm text-muted">{b.label}</span>
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-2xl font-semibold whitespace-nowrap tabular-nums">{b.value}</span>
            <span className="text-sm text-muted">
              {t('dash.ofGoal', lang, { goal: b.goal, percent: b.percent })}
            </span>
          </span>
          <span
            role="progressbar"
            aria-label={b.label}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(b.percent, 100)}
            className="h-2 overflow-hidden rounded-full bg-surface-2"
          >
            <span
              className={cn(
                'block h-full rounded-full',
                b.tone === 'success'
                  ? 'bg-success'
                  : b.tone === 'accent'
                    ? 'bg-accent'
                    : 'bg-warning',
              )}
              style={{ width: `${Math.min(b.percent, 100)}%` }}
            />
          </span>
          <Note text={b.note} />
        </Link>
      );
    case 'status':
      return (
        <section className={cn(card, 'flex flex-col gap-3')} aria-label={b.label}>
          <header className="flex items-center touch:min-h-11">
            <h2 className="flex-1 text-sm font-semibold">
              {b.label} <span className="font-normal text-muted tabular-nums">{b.strip.total}</span>
            </h2>
            <Link to={b.href} className="sd-tap text-xs text-muted hover:text-text hover:underline">
              {t('dash.open', lang)}
            </Link>
          </header>
          {b.strip.parts.length ? (
            <StatusStrip strip={b.strip} />
          ) : (
            <p className="text-sm text-muted">{t('dash.empty', lang)}</p>
          )}
        </section>
      );
    case 'attention':
      return (
        <section className={cn(card, 'flex flex-col gap-2')} aria-label={b.label}>
          <h2 className="text-sm font-semibold">
            {b.label}{' '}
            <span className="font-normal text-muted tabular-nums">
              {b.total}
              {b.more ? '+' : ''}
            </span>
          </h2>
          <Attention block={b} />
        </section>
      );
    case 'compare':
      return (
        <section className={card} aria-label={b.label}>
          <h2 className="mb-2 text-sm font-semibold">
            {b.label}{' '}
            <span className="font-normal text-muted">
              {b.chosen
                ? t('dash.vsChosen', lang, { chosen: b.chosen })
                : t('dash.vsPrevious', lang, { period: b.period })}
            </span>
          </h2>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted">
                <th className="py-1 font-medium">
                  {b.groupLabel ?? <span className="sr-only">{t('dash.measure', lang)}</span>}
                </th>
                <th className="py-1 text-right font-medium">{t('dash.current', lang)}</th>
                <th className="py-1 text-right font-medium">{t('dash.previousCol', lang)}</th>
                <th className="py-1 text-right font-medium">{t('dash.change', lang)}</th>
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r) => (
                <tr key={r.label} className="border-t border-border">
                  <td className="py-1">{r.label}</td>
                  <td className="py-1 text-right font-medium tabular-nums">{r.current}</td>
                  <td className="py-1 text-right text-muted tabular-nums">{r.previous}</td>
                  <td
                    className={cn(
                      'py-1 text-right tabular-nums',
                      r.news === 'better'
                        ? 'text-success'
                        : r.news === 'worse'
                          ? 'text-danger'
                          : r.direction === 'flat' && 'text-muted',
                    )}
                  >
                    {changeText(r)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Note text={b.note} />
        </section>
      );
    case 'image':
      return (
        <section className={card} aria-label={b.label ?? t('dash.image', lang)}>
          {b.label ? <h2 className="mb-2 text-sm font-semibold">{b.label}</h2> : null}
          {b.picture ? (
            <Figure p={b.picture} fit={b.fit} height={b.height} />
          ) : (
            <p className="text-sm text-muted">{t('dash.noImage', lang)}</p>
          )}
        </section>
      );
    case 'gallery':
      return (
        <section className={card} aria-label={b.label ?? t('dash.image', lang)}>
          {b.label || b.href ? (
            <header className="mb-2 flex items-center touch:min-h-11">
              <h2 className="flex-1 text-sm font-semibold">{b.label}</h2>
              {b.href ? (
                <Link
                  to={b.href}
                  className="sd-tap text-xs text-muted hover:text-text hover:underline"
                >
                  {t('dash.open', lang)}
                </Link>
              ) : null}
            </header>
          ) : null}
          {b.pictures.length ? (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {b.pictures.map((p, i) => (
                <li key={`${i}:${p.file}`}>
                  <Figure p={p} fit={b.fit} height={b.height} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">{t('dash.noImages', lang)}</p>
          )}
        </section>
      );
    case 'record':
      return <RecordBlock b={b} card={card} />;
    case 'component':
      return <ComponentBlock b={b} card={card} />;
    case 'section':
      return <SectionView b={b} />;
    case 'tabs':
      return <TabsView b={b} columns={b.span} />;
  }
}

/** A dashboard page (`/p/<name>`, D-059): header and blocks on the page grid (faz-12/02). */
export function DashboardPage({ page }: { page: PageDef }) {
  const { model, source, me, lang } = useApp();
  const navigate = useNavigate();
  const { alone } = useContext(WindowPageContext);
  // The choices of the page's filters: a sent or saved address has them (faz-30/02a).
  const query = useLocation().search;
  const o = { lang, roles: me.roles, userId: me.user.id };
  const params = new URLSearchParams(query);
  const asked = page.filters || params.has(PICK) || params.has(OPEN) ? query : '';
  const pick = (value: string, open?: string) =>
    void navigate({
      search: open === undefined ? choosePick(query, value) : chooseOpen(query, open, value),
    });
  const q = useQuery({
    queryKey: ['page', page.name, lang, me.roles.join(','), asked],
    queryFn: () => loadDashboard(source, model, page, o, query),
    // Another choice changes the numbers in place, without an empty page in between.
    placeholderData: (before) => before,
  });
  if (q.isError)
    return (
      <ErrorState
        lang={lang}
        lines={sayProblems(q.error, lang, model)}
        onRetry={() => void q.refetch()}
      />
    );
  if (!q.data) return <LoadingRows label={t('state.loading', lang)} />;
  const filters = page.filters ? (
    <PageFilters
      page={page}
      query={query}
      shown={q.data.filters}
      onChange={(search) => void navigate({ search })}
    />
  ) : null;
  if (page.full) {
    const only = q.data.blocks[0];
    return (
      <section aria-label={q.data.title} className="flex min-h-0 flex-1 flex-col">
        <h1 className="sr-only">{q.data.title}</h1>
        {/* On a wall nobody chooses: the address does. */}
        {filters && !alone ? <div className="px-4 pt-4 md:px-6">{filters}</div> : null}
        {only?.kind === 'component' ? (
          <ComponentPage b={only} />
        ) : (
          <PageText text={t('dash.notForYou', lang)} />
        )}
      </section>
    );
  }
  return (
    <section className="flex flex-col gap-4">
      <PageHeader vm={q.data} />
      {filters}
      {q.data.picks ? <PickLine pick={q.data.pick} onClear={() => pick('', '')} /> : null}
      <div
        aria-busy={q.isPlaceholderData || undefined}
        className={cn('transition-opacity', q.isPlaceholderData && 'opacity-60')}
      >
        <PickContext value={pick}>
          <Grid columns={q.data.columns} blocks={q.data.blocks} />
        </PickContext>
      </div>
    </section>
  );
}
