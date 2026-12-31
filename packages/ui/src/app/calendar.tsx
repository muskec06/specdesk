// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ObjectDef } from '@specdesk/spec/browser';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Icon } from '../components/icon.js';
import { ErrorState, Spinner } from '../components/feedback.js';
import { t } from '../i18n-more.js';
import { label } from '../i18n.js';
import {
  addDays,
  eventTime,
  hourDay,
  hourSpan,
  loadCalendarView,
  reschedule,
  type CalendarDay,
  type CalendarEvent,
  type CalendarMode,
} from '../model/calendar.js';
import { listViews } from '../model/views.js';
import { markColor } from './colors.js';
import { CalendarFeedButton } from './calendar-feed.js';
import { useApp } from './context.js';
import { FilterBar, ViewTabs } from './list.js';
import { usePhone } from './phone.js';
import { sayProblem, sayProblems } from '../model/say-error.js';

/** The filters of the address, without the month shown. */
const filterOnly = (query: string): string => {
  const p = new URLSearchParams(query);
  for (const k of [...p.keys()]) if (k.startsWith('_')) p.delete(k);
  return p.toString();
};

/** Height of an hour in rem. */
const HOUR = 3;

/** A record moved with the keyboard: its day before and where it would land. */
type Lifted = { id: string; from: string; to: string };

/**
 * Calendar of a date field (D-060): month or week (with its hours, when the field has times), records on their days (spanning with
 * an end field), drag or keyboard to move by days (Space lifts, arrows move a day or a
 * week, Space drops, Escape cancels), and a create link per day that pre-fills the date.
 */
export function CalendarPage({ def, view }: { def: ObjectDef; view: string }) {
  const { model, source, me, lang, demo, offline } = useApp();
  const object = def.name;
  const client = useQueryClient();
  const navigate = useNavigate();
  const query = useLocation().search.replace(/^\?/, '');
  const params = new URLSearchParams(query);
  const setParams = (changes: Record<string, string | null>) => {
    for (const [k, v] of Object.entries(changes)) {
      if (v === null) params.delete(k);
      else params.set(k, v);
    }
    void navigate({ search: params.toString() });
  };
  const q = useQuery({
    queryKey: ['calendar', object, view, query, lang, me.roles.join(',')],
    queryFn: () =>
      loadCalendarView(source, model, object, view, query, {
        lang,
        roles: me.roles,
        userId: me.user.id,
      }),
    placeholderData: keepPreviousData,
  });
  const vm = q.data;
  const [moved, setMoved] = useState<Record<string, string>>({});
  const [lifted, setLifted] = useState<Lifted>();
  const phone = usePhone();
  const [picked, setPicked] = useState<string>();
  const [dragging, setDragging] = useState<string>();
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState<string>();
  const refs = useRef(new Map<string, HTMLElement | null>());
  const liftedAt = lifted && `${lifted.id}@${lifted.to}`;
  useEffect(() => {
    const id = liftedAt?.split('@')[0];
    if (id) refs.current.get(id)?.focus();
  }, [liftedAt]);

  if (q.isError)
    return (
      <ErrorState
        lang={lang}
        lines={sayProblems(q.error, lang, model)}
        onRetry={() => void q.refetch()}
      />
    );
  if (!vm) return <Spinner label={t('state.loading', lang)} />;

  const events = new Map<string, CalendarEvent>();
  for (const d of vm.days) for (const e of d.events) events.set(e.id, e);
  /** Day an event is drawn on first: moved/lifted day, else its start. */
  const shownStart = (e: CalendarEvent) =>
    lifted?.id === e.id ? lifted.to : (moved[e.id] ?? e.start);
  const dayLen = (e: CalendarEvent) =>
    Math.round((Date.parse(e.end) - Date.parse(e.start)) / 86_400_000);
  const on = (date: string) =>
    [...events.values()].filter((e) => {
      const s = shownStart(e);
      return s <= date && date <= addDays(s, dayLen(e));
    });
  const fullDate = (d: string) =>
    new Intl.DateTimeFormat(lang === 'tr' ? 'tr-TR' : 'en-US', {
      timeZone: 'UTC',
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date(`${d}T00:00:00Z`));

  async function commit(id: string, to: string) {
    const e = events.get(id);
    if (!e || e.start === to) return;
    setMoved((m) => ({ ...m, [id]: to }));
    setFailure(undefined);
    try {
      await reschedule(source, vm!, e, to);
      setNotice(t('cal.moved', lang, { title: e.title, day: fullDate(to) }));
      await client.invalidateQueries({ queryKey: ['calendar', object] });
    } catch (err) {
      const msg = t('cal.returned', lang, {
        title: e.title,
        error: sayProblem(err, lang, model),
      });
      setFailure(msg);
      setNotice(msg);
    } finally {
      setMoved((m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== id)));
    }
  }

  function onEventKey(ev: KeyboardEvent, e: CalendarEvent) {
    if (lifted?.id === e.id) {
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[ev.key];
      if (step !== undefined) {
        ev.preventDefault();
        const to = addDays(lifted.to, step);
        setLifted({ ...lifted, to });
        setNotice(t('cal.lifted', lang, { title: e.title, day: fullDate(to) }));
      } else if (ev.key === ' ' || ev.key === 'Enter') {
        ev.preventDefault();
        setLifted(undefined);
        void commit(e.id, lifted.to);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        setLifted(undefined);
        setNotice(t('board.cancelled', lang));
      }
      return;
    }
    if (ev.key === ' ') {
      ev.preventDefault();
      if (vm!.readonly) return;
      setLifted({ id: e.id, from: e.start, to: e.start });
      setNotice(t('cal.lifted', lang, { title: e.title, day: fullDate(e.start) }));
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      void navigate(e.href);
    }
  }

  const weekdays = vm.days.slice(0, 7).map((d) =>
    new Intl.DateTimeFormat(lang === 'tr' ? 'tr-TR' : 'en-US', {
      timeZone: 'UTC',
      weekday: 'short',
    }).format(new Date(`${d.date}T00:00:00Z`)),
  );
  const weeks: (typeof vm.days)[] = [];
  for (let i = 0; i < vm.days.length; i += 7) weeks.push(vm.days.slice(i, i + 7));
  const movable = !vm.readonly;
  /** The day a phone lists under the month: picked, else today, else the first with records. */
  const day =
    vm.days.find((d) => d.date === picked)?.date ??
    (vm.days.find((d) => d.today) ?? vm.days.find((d) => d.inRange && on(d.date).length))?.date ??
    vm.days.find((d) => d.inRange)?.date ??
    vm.days[0]!.date;
  const row = (e: CalendarEvent) => (
    <li key={e.id}>
      <Link to={e.href} className="flex min-h-12 items-center gap-2 px-3 py-2 text-sm">
        {markColor(e) ? (
          <span
            aria-hidden
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ background: markColor(e) }}
          />
        ) : null}
        <span className="min-w-0 flex-1 break-words">{e.title}</span>
        <span className="shrink-0 text-xs text-muted">
          {[eventTime(e), e.colorLabel].filter(Boolean).join(' · ')}
        </span>
      </Link>
    </li>
  );
  const small = (
    <>
      <table className="w-full table-fixed border-collapse text-sm" aria-label={vm.label}>
        <thead>
          <tr>
            {weekdays.map((w) => (
              <th key={w} scope="col" className="py-1 text-xs font-medium text-muted">
                {w}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week[0]!.date}>
              {week.map((d) => {
                const list = on(d.date);
                return (
                  <td key={d.date} className="p-0">
                    <button
                      type="button"
                      aria-pressed={d.date === day}
                      aria-label={t('cal.day', lang, { day: fullDate(d.date), n: list.length })}
                      onClick={() => setPicked(d.date)}
                      className={cn(
                        'flex h-12 w-full flex-col items-center justify-center gap-1 rounded-sd-sm',
                        !d.inRange && 'text-muted',
                        d.today && 'font-semibold text-accent',
                        d.date === day && 'bg-accent-soft',
                      )}
                    >
                      <span>{Number(d.date.slice(8))}</span>
                      <span className="flex h-1.5 gap-0.5">
                        {list.slice(0, 3).map((e) => (
                          <span
                            key={e.id}
                            className="h-1.5 w-1.5 rounded-full bg-accent"
                            style={markColor(e) ? { background: markColor(e) } : undefined}
                          />
                        ))}
                      </span>
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <section aria-label={fullDate(day)} className="flex flex-col gap-2">
        <header className="flex min-h-11 items-center gap-2">
          <h2 className="flex-1 text-sm font-semibold">{fullDate(day)}</h2>
          {vm.newHref ? (
            <Button asChild size="sm">
              <Link to={vm.newHref(day)} aria-label={t('cal.new', lang, { day: fullDate(day) })}>
                <Icon name="plus" />
              </Link>
            </Button>
          ) : null}
        </header>
        {on(day).length ? (
          <ul className="divide-y divide-border sd-card">{on(day).map(row)}</ul>
        ) : (
          <p className="text-sm text-muted">{t('cal.none', lang)}</p>
        )}
      </section>
    </>
  );

  /** An entry to open, lift and drag; `tall` fills the hours it takes. */
  const entry = (e: CalendarEvent, date: string, tall = false) => (
    <div
      ref={(el) => {
        if (shownStart(e) === date || !refs.current.get(e.id)) refs.current.set(e.id, el);
      }}
      role="button"
      tabIndex={0}
      aria-describedby={movable ? 'cal-help' : undefined}
      aria-pressed={movable ? lifted?.id === e.id : undefined}
      draggable={movable}
      onDragStart={(ev) => {
        ev.dataTransfer?.setData('text/plain', e.id);
        setDragging(e.id);
      }}
      onDragEnd={() => setDragging(undefined)}
      onKeyDown={(ev) => onEventKey(ev, e)}
      onClick={() => void navigate(e.href)}
      className={cn(
        'cursor-pointer rounded-sd-sm border border-border px-1 text-xs',
        tall
          ? 'h-full overflow-hidden border-l-4 bg-surface-2'
          : 'flex items-center gap-1 truncate bg-surface',
        lifted?.id === e.id && 'ring-2 ring-accent',
        moved[e.id] !== undefined && 'opacity-60',
      )}
      // Its hours say when it begins: in a narrow lane the name comes first.
      style={tall ? { borderLeftColor: markColor(e) ?? 'var(--sd-accent)' } : undefined}
      title={tall ? `${eventTime(e)} ${e.title}` : undefined}
    >
      {!tall && markColor(e) ? (
        <span
          aria-hidden
          className="h-2 w-2 shrink-0 rounded-full"
          style={{ background: markColor(e) }}
        />
      ) : null}
      {!tall && e.time ? <span className="tabular-nums text-muted">{e.time}</span> : null}
      <span className={tall ? 'break-words font-medium' : 'truncate'}>{e.title}</span>
      {tall ? <span className="block tabular-nums text-muted">{eventTime(e)}</span> : null}
      {e.colorLabel ? <span className="sr-only">, {e.colorLabel}</span> : null}
    </div>
  );
  const dayHead = (d: CalendarDay) => (
    <div className="group flex items-center gap-1">
      {/* The full date for screen readers; a cell label would hide its events. */}
      <span className="sr-only">{fullDate(d.date)}</span>
      <span
        aria-hidden="true"
        className={cn('text-xs', d.today && 'rounded-full bg-accent px-1.5 text-accent-text')}
      >
        {Number(d.date.slice(8))}
      </span>
      {vm.newHref ? (
        <Link
          to={vm.newHref(d.date)}
          aria-label={t('cal.new', lang, { day: fullDate(d.date) })}
          className="ml-auto text-xs text-muted opacity-0 group-hover:opacity-100 focus:opacity-100"
        >
          +
        </Link>
      ) : null}
    </div>
  );
  const dropOn = (date: string) => ({
    onDragOver: (e: DragEvent) => {
      if (movable && dragging) e.preventDefault();
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      const id = dragging;
      setDragging(undefined);
      if (id) void commit(id, date);
    },
  });
  /** What a column of the day holds. */
  const inColumn = (key: string) => on(vm.days[0]!.date).filter((e) => e.group === key);
  const newIn = (date: string, key: string, who: string) =>
    vm.newHref ? (
      <Link
        to={vm.newHref(date, key)}
        aria-label={t('cal.newFor', lang, { day: fullDate(date), who })}
        className="block text-right text-xs text-muted hover:text-text"
      >
        +
      </Link>
    ) : null;
  /** The week with its hours: a column for each day, those at the same time side by side. */
  const hours = () => {
    const place = (d: CalendarDay, key: string, name: string, list: CalendarEvent[]) => ({
      d,
      key,
      name,
      ...hourDay(list, d.date, shownStart),
    });
    const only = vm.days[0]!;
    const days = vm.columns
      ? vm.columns.map((c) => place(only, c.key, c.label, inColumn(c.key)))
      : vm.days.map((d, i) => place(d, d.date, weekdays[i]!, on(d.date)));
    const span = hourSpan(days.flatMap((x) => x.blocks));
    const lines = Array.from({ length: span.to - span.from }, (_, i) => span.from + i);
    const rem = (minutes: number) => `${(minutes / 60) * HOUR}rem`;
    return (
      <table
        role="grid"
        aria-label={vm.label}
        className="w-full table-fixed border-collapse text-sm"
      >
        <thead>
          <tr>
            <th scope="col" className="w-12">
              <span className="sr-only">{t('cal.hour', lang)}</span>
            </th>
            {days.map(({ key, name }) => (
              <th key={key} scope="col" className="py-1 text-xs font-medium text-muted">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td />
            {days.map(({ d, key, name, allDay }) => (
              <td
                key={key}
                className="border border-border bg-surface p-1 align-top"
                {...dropOn(d.date)}
              >
                {vm.columns ? newIn(d.date, key, name) : dayHead(d)}
                {allDay.length ? (
                  <ul className="mt-1 flex flex-col gap-0.5">
                    {allDay.map((e) => (
                      <li key={e.id}>{entry(e, d.date)}</li>
                    ))}
                  </ul>
                ) : null}
              </td>
            ))}
          </tr>
          {vm.hours ? (
            <tr>
              <td className="p-0 align-top" aria-hidden="true">
                {lines.map((h) => (
                  <div
                    key={h}
                    className="pr-1 text-right text-xs tabular-nums text-muted"
                    style={{ height: `${HOUR}rem` }}
                  >
                    {String(h).padStart(2, '0')}:00
                  </div>
                ))}
              </td>
              {days.map(({ d, key, blocks }) => (
                <td
                  key={key}
                  data-date={d.date}
                  className={cn(
                    'border border-border bg-surface p-0 align-top',
                    lifted?.to === d.date && 'ring-2 ring-inset ring-accent',
                  )}
                  {...dropOn(d.date)}
                >
                  <div className="relative">
                    {lines.map((h) => (
                      <div
                        key={h}
                        aria-hidden="true"
                        className="border-b border-border"
                        style={{ height: `${HOUR}rem` }}
                      />
                    ))}
                    <ul>
                      {blocks.map((b) => (
                        <li
                          key={b.event.id}
                          className="absolute p-px"
                          style={{
                            top: rem(b.from - span.from * 60),
                            // A short one keeps a line of text.
                            height: rem(Math.max(b.to - b.from, 25)),
                            left: `${(b.lane / b.lanes) * 100}%`,
                            width: `${100 / b.lanes}%`,
                          }}
                        >
                          {entry(b.event, d.date, true)}
                        </li>
                      ))}
                    </ul>
                  </div>
                </td>
              ))}
            </tr>
          ) : null}
        </tbody>
      </table>
    );
  };

  return (
    <section className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">{label(def.label, lang)}</h1>
        <span className="text-sm text-muted">{vm.label}</span>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          {source.addCalendar && !demo && !offline ? (
            <CalendarFeedButton object={object} view={view} query={filterOnly(query)} />
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('cal.prev', lang)}
            onClick={() => setParams({ _at: vm.prev })}
          >
            <Icon name="chevron_left" />
          </Button>
          <Button size="sm" onClick={() => setParams({ _at: null })}>
            {t('cal.today', lang)}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('cal.next', lang)}
            onClick={() => setParams({ _at: vm.next })}
          >
            <Icon name="chevron_right" />
          </Button>
          {(['month', 'week', ...(vm.groupBy ? ['day'] : [])] as CalendarMode[]).map((m) => (
            <Button
              key={m}
              size="sm"
              variant={vm.mode === m ? 'secondary' : 'ghost'}
              aria-pressed={vm.mode === m}
              onClick={() => setParams({ _mode: m === 'month' ? null : m, _at: vm.anchor })}
            >
              {t(m === 'month' ? 'cal.month' : m === 'week' ? 'cal.week' : 'cal.dayOf', lang)}
            </Button>
          ))}
        </div>
      </header>
      <ViewTabs tabs={listViews(model, object, lang)} />
      <FilterBar
        def={def}
        view={view}
        query={query}
        onChange={(next) => void navigate({ search: next })}
      />
      {vm.columns ? null : vm.readonly ? (
        <p className="text-sm text-muted">{t('cal.readonly', lang)}</p>
      ) : (
        <p id="cal-help" className="sr-only">
          {t('cal.help', lang)}
        </p>
      )}
      {failure ? (
        <p role="alert" className="text-sm text-danger">
          {failure}
        </p>
      ) : null}
      <p role="status" aria-live="polite" className="sr-only">
        {notice}
      </p>
      {phone ? (
        vm.columns ? (
          vm.columns.map((c) => (
            <section key={c.key} aria-label={c.label} className="flex flex-col gap-1">
              <header className="flex min-h-11 items-center gap-2">
                <h2 className="flex-1 text-sm font-semibold">{c.label}</h2>
                {vm.newHref ? (
                  <Button asChild size="sm">
                    <Link
                      to={vm.newHref(vm.days[0]!.date, c.key)}
                      aria-label={t('cal.newFor', lang, {
                        day: fullDate(vm.days[0]!.date),
                        who: c.label,
                      })}
                    >
                      <Icon name="plus" />
                    </Link>
                  </Button>
                ) : null}
              </header>
              {inColumn(c.key).length ? (
                <ul className="divide-y divide-border sd-card">{inColumn(c.key).map(row)}</ul>
              ) : (
                <p className="text-sm text-muted">{t('cal.free', lang)}</p>
              )}
            </section>
          ))
        ) : (
          small
        )
      ) : vm.hours || vm.columns ? (
        hours()
      ) : (
        <table
          role="grid"
          aria-label={vm.label}
          className="w-full table-fixed border-collapse text-sm"
        >
          <thead>
            <tr>
              {weekdays.map((w) => (
                <th key={w} scope="col" className="py-1 text-xs font-medium text-muted">
                  {w}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week[0]!.date}>
                {week.map((d) => (
                  <td
                    key={d.date}
                    data-date={d.date}
                    className={cn(
                      'h-24 border border-border p-1 align-top',
                      d.inRange ? 'bg-surface' : 'bg-surface-2 text-muted',
                      lifted?.to === d.date && 'ring-2 ring-inset ring-accent',
                    )}
                    {...dropOn(d.date)}
                  >
                    {dayHead(d)}
                    <ul className="mt-1 flex flex-col gap-0.5">
                      {on(d.date).map((e) => (
                        <li key={e.id}>{entry(e, d.date)}</li>
                      ))}
                    </ul>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
