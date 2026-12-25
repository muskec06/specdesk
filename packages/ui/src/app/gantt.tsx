// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ObjectDef } from '@specdesk/spec/browser';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { ErrorState, Spinner } from '../components/feedback.js';
import { Icon } from '../components/icon.js';
import { t } from '../i18n-more.js';
import { label, type Lang } from '../i18n.js';
import { daysBetween } from '../model/calendar.js';
import {
  DAY_PX,
  GANTT_SCALES,
  ganttColumns,
  loadGanttView,
  movedBar,
  saveBar,
  type GanttBar,
  type GanttPart,
  type GanttViewModel,
} from '../model/gantt.js';
import { SourceError } from '../model/source.js';
import { listViews } from '../model/views.js';
import { markColor } from './charts.js';
import { useApp } from './context.js';
import { FilterBar, ViewTabs } from './list.js';
import { usePhone } from './phone.js';

/** Width of the column with the names. */
const NAMES = 208;
/** This near to an edge a bar pulls the line along. */
const EDGE = 48;
/** A finger that stays this long on a bar takes it; one that moves before scrolls. */
const HOLD = 400;
/** Room for a finger at the end of a bar. */
const FINGER = 24;

const errorText = (e: unknown): string => {
  const i = e instanceof SourceError ? e.issues[0] : undefined;
  return i ? `${i.code} ${i.message}` : e instanceof Error ? e.message : String(e);
};
const dayText = (d: string, lang: Lang) =>
  new Intl.DateTimeFormat(lang === 'tr' ? 'tr-TR' : 'en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(`${d}T00:00:00Z`));

type Days = { start: string; end: string };

/** What a row asks of the page; the same object as long as the page lives. */
interface Actions {
  open(href: string): void;
  save(bar: GanttBar, to: Days): void;
  say(text: string): void;
  focus(id: string): void;
}

/** One record: its name and its bar. Only the row that is drawn renders again. */
const Row = memo(function Row({
  bar,
  vm,
  saving,
  tabbable,
  lang,
  act,
}: {
  bar: GanttBar;
  vm: GanttViewModel;
  /** Where it is being saved to. */
  saving: Days | undefined;
  tabbable: boolean;
  lang: Lang;
  act: Actions;
}) {
  const px = DAY_PX[vm.scale];
  /** Days a part is away from where it was. */
  const [drag, setDrag] = useState<{ part: GanttPart; days: number }>();
  /** The pointer while it holds the bar: where it began and is, and the line under it. */
  const grab = useRef<{ box: HTMLElement; x: number; now: number; scroll: number; frame: number }>(
    undefined,
  );
  const hold = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number }>(undefined);
  const el = useRef<HTMLDivElement>(null);
  const [lifted, setLifted] = useState<Days>();
  /** A click follows the end of a drag; it does not open the record. */
  const dragged = useRef(false);
  const at: Days = drag?.days ? movedBar(bar, drag.part, drag.days) : (lifted ?? saving ?? bar);
  const movable = vm.moves.bar || vm.moves.end;

  /** The days between where the pointer began and where it is, on the line as it lies now. */
  const follow = () => {
    const g = grab.current;
    if (!g) return;
    const days = Math.round((g.now - g.x + g.box.scrollLeft - g.scroll) / px);
    if (days) dragged.current = true;
    setDrag((d) => (d && d.days !== days ? { ...d, days } : d));
  };
  const pull = () => {
    const g = grab.current;
    if (!g) return;
    const { left, right, width } = g.box.getBoundingClientRect();
    const past = Math.max(0, g.now - (right - EDGE)) - Math.max(0, left + NAMES + EDGE - g.now);
    if (width && past) {
      g.box.scrollLeft += Math.sign(past) * Math.min(16, Math.ceil(Math.abs(past) / 4));
      follow();
    }
    g.frame = requestAnimationFrame(pull);
  };
  const take = (part: GanttPart, x: number, pointer: number) => {
    const box = el.current?.closest<HTMLElement>('[data-gantt]');
    if (!box) return;
    el.current!.setPointerCapture?.(pointer);
    grab.current = { box, x, now: x, scroll: box.scrollLeft, frame: requestAnimationFrame(pull) };
    setDrag({ part, days: 0 });
  };
  const release = () => {
    clearTimeout(hold.current?.timer);
    hold.current = undefined;
    if (grab.current) cancelAnimationFrame(grab.current.frame);
    grab.current = undefined;
    setDrag(undefined);
  };
  useEffect(
    () => () => {
      clearTimeout(hold.current?.timer);
      if (grab.current) cancelAnimationFrame(grab.current.frame);
      grab.current = undefined;
    },
    [],
  );
  // The browser scrolls with a finger unless the touch itself is stopped.
  useLayoutEffect(() => {
    const node = el.current;
    const stay = (e: TouchEvent) => {
      if (grab.current) e.preventDefault();
    };
    node?.addEventListener('touchmove', stay, { passive: false });
    return () => node?.removeEventListener('touchmove', stay);
  });

  const down = (e: PointerEvent<HTMLElement>) => {
    dragged.current = false;
    if (e.button !== 0 || lifted || saving) return;
    const { clientX: x, clientY: y, pointerId } = e;
    if (e.pointerType === 'touch') {
      const { left, right } = e.currentTarget.getBoundingClientRect();
      const wide = right - left >= 3 * FINGER;
      const end = wide && right - x < FINGER && vm.moves.end && bar.end < vm.to;
      const start = wide && x - left < FINGER && vm.moves.start && bar.start >= vm.from;
      const part = end ? 'end' : start ? 'start' : 'bar';
      if (!vm.moves[part]) return;
      const timer = setTimeout(() => {
        hold.current = undefined;
        // The finger goes up at the end; that is no tap on the record.
        dragged.current = true;
        navigator.vibrate?.(15);
        take(part, x, pointerId);
      }, HOLD);
      hold.current = { timer, x, y };
      return;
    }
    const part = ((e.target as HTMLElement).dataset['part'] ?? 'bar') as GanttPart;
    if (vm.moves[part]) take(part, x, pointerId);
  };
  const move = (e: PointerEvent) => {
    const h = hold.current;
    if (h && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 8) release();
    if (!grab.current) return;
    grab.current.now = e.clientX;
    follow();
  };
  const up = () => {
    release();
    if (drag?.days) act.save(bar, movedBar(bar, drag.part, drag.days));
  };
  const key = (e: KeyboardEvent<HTMLElement>) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (drag && e.key === 'Escape') release();
    else if (lifted && step) {
      const part = e.shiftKey ? 'end' : 'bar';
      if (vm.moves[part]) {
        const next = movedBar(lifted, part, step);
        setLifted(next);
        act.say(
          t('gantt.lifted', lang, {
            title: bar.title,
            from: dayText(next.start, lang),
            to: dayText(next.end, lang),
          }),
        );
      }
    } else if (lifted && (e.key === ' ' || e.key === 'Enter')) {
      setLifted(undefined);
      act.save(bar, lifted);
    } else if (lifted && e.key === 'Escape') {
      setLifted(undefined);
      act.say(t('board.cancelled', lang));
    } else if (!lifted && e.key === ' ' && movable && !saving) setLifted({ ...bar });
    else if (!lifted && e.key === 'Enter') act.open(bar.href);
    else if (!lifted && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const all = [
        ...e.currentTarget.closest('[data-gantt]')!.querySelectorAll<HTMLElement>('[data-bar]'),
      ];
      all[all.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
    } else return;
    e.preventDefault();
  };

  const width = daysBetween(vm.from, vm.to);
  const from = Math.max(0, daysBetween(vm.from, at.start));
  const to = Math.min(width, daysBetween(vm.from, at.end) + 1);
  const color = markColor(bar) ?? 'var(--sd-accent)';
  const days = `${dayText(at.start, lang)} – ${bar.endValue || at.end > at.start ? dayText(at.end, lang) : t('gantt.noEnd', lang)}`;
  const handle = 'absolute inset-y-0 z-10 w-1.5 cursor-ew-resize';
  return (
    <li className="group flex h-9 items-stretch border-t border-line">
      <Link
        to={bar.href}
        tabIndex={-1}
        className="sticky left-0 z-10 flex shrink-0 items-center border-r border-line bg-surface px-3 text-sm group-hover:bg-surface-2"
        style={{ width: NAMES }}
      >
        <span className="truncate">{bar.title}</span>
      </Link>
      <div className="relative flex-1">
        {to > from ? (
          <div
            ref={el}
            data-bar={bar.id}
            role="button"
            tabIndex={tabbable ? 0 : -1}
            aria-label={[bar.title, days, bar.colorLabel].filter(Boolean).join(', ')}
            aria-describedby={movable ? 'gantt-help' : undefined}
            aria-pressed={movable ? !!lifted : undefined}
            title={[bar.title, days, bar.colorLabel].filter(Boolean).join('\n')}
            className={cn(
              'absolute inset-y-1.5 flex items-center overflow-clip rounded-sd-sm border text-xs whitespace-nowrap select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-focus',
              vm.moves.bar ? 'cursor-grab' : 'cursor-pointer',
              drag && 'cursor-grabbing',
              (!!drag?.days || !!lifted) && 'z-10 ring-2 ring-accent',
              saving && 'opacity-60',
              !bar.endValue && 'border-dashed',
            )}
            style={{
              left: from * px,
              width: (to - from) * px,
              borderColor: color,
              background: `color-mix(in srgb, ${color} 22%, var(--sd-surface))`,
              // Clear of the names when the bar is scrolled to.
              scrollMarginLeft: NAMES + 16,
            }}
            onFocus={() => act.focus(bar.id)}
            onBlur={() => setLifted(undefined)}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={release}
            // A long touch is the start of a move, not a menu.
            onContextMenu={(e) => {
              if (hold.current || grab.current) e.preventDefault();
            }}
            onKeyDown={key}
            onClick={() => {
              if (!dragged.current) act.open(bar.href);
              dragged.current = false;
            }}
          >
            {vm.moves.start && bar.start >= vm.from ? (
              <span data-part="start" className={cn(handle, 'left-0')} />
            ) : null}
            <span className="sticky truncate px-2" style={{ left: NAMES }}>
              {bar.colorLabel}
            </span>
            {vm.moves.end && bar.end < vm.to ? (
              <span data-part="end" className={cn(handle, 'right-0')} />
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
});

/** The time line itself: names stay at the left, the days at the top. */
function Line({
  vm,
  saving,
  lang,
  act,
  focused,
}: {
  vm: GanttViewModel;
  saving: Record<string, Days>;
  lang: Lang;
  act: Actions;
  focused: string | undefined;
}) {
  const box = useRef<HTMLDivElement>(null);
  const px = DAY_PX[vm.scale];
  const { bands, columns } = useMemo(() => ganttColumns(vm, lang), [vm, lang]);
  const all = vm.groups.flatMap((g) => g.bars);
  const first = all.some((b) => b.id === focused) ? focused : all[0]?.id;
  const today = daysBetween(vm.from, vm.today);
  // The day asked for stands a little right of the names.
  const { from, anchor } = vm;
  useLayoutEffect(() => {
    if (box.current) box.current.scrollLeft = daysBetween(from, anchor) * px - 160;
  }, [from, anchor, px]);
  const cells = (list: typeof columns, className: string) => (
    <div className="flex">
      {list.map((c) => (
        <span
          key={c.day}
          className={cn('shrink-0 overflow-clip border-l border-line', className)}
          style={{ width: c.days * px }}
        >
          {/* A month of which a few days show has no room for its name. */}
          {c.days * px >= 24 ? (
            <span className="sticky px-1" style={{ left: NAMES }}>
              {c.label}
            </span>
          ) : null}
        </span>
      ))}
    </div>
  );
  return (
    <div
      ref={box}
      data-gantt
      className="relative max-h-[calc(100dvh-16rem)] min-h-64 overflow-auto sd-card"
    >
      <div className="relative" style={{ width: NAMES + daysBetween(vm.from, vm.to) * px }}>
        <div
          aria-hidden
          className="sticky top-0 z-20 flex border-b border-line bg-surface-2 text-xs text-muted"
        >
          <span
            className="sticky left-0 z-10 shrink-0 border-r border-line bg-surface-2"
            style={{ width: NAMES }}
          />
          <div>
            {cells(bands, 'h-6 pt-1 font-medium whitespace-nowrap')}
            {cells(columns, 'h-6 pt-0.5 whitespace-nowrap')}
          </div>
        </div>
        <div className="relative">
          <div aria-hidden className="absolute inset-y-0 flex" style={{ left: NAMES }}>
            {columns.map((c) => (
              <span
                key={c.day}
                className={cn('shrink-0 border-l border-line', c.rest && 'bg-surface-2')}
                style={{ width: c.days * px }}
              />
            ))}
            {vm.today >= vm.from && vm.today < vm.to ? (
              <span
                data-today
                className="absolute inset-y-0 w-0.5 bg-danger"
                style={{ left: (today + 0.5) * px }}
              />
            ) : null}
          </div>
          {vm.groups.map((g, i) => (
            <section key={g.label ?? i} aria-label={g.label ?? vm.title}>
              {g.label === undefined ? null : (
                <h2 className="relative flex h-8 items-center border-t border-line bg-surface-2 text-xs font-semibold">
                  <span className="sticky left-0 truncate px-3">
                    {g.label} <span className="font-normal text-muted">{g.bars.length}</span>
                  </span>
                </h2>
              )}
              <ul className="relative">
                {g.bars.map((b) => (
                  <Row
                    key={b.id}
                    bar={b}
                    vm={vm}
                    saving={saving[b.id]}
                    tabbable={b.id === first}
                    lang={lang}
                    act={act}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

/** A phone lists the records in the order of their start. */
function Starts({ vm, lang }: { vm: GanttViewModel; lang: Lang }) {
  const all = vm.groups
    .flatMap((g) => g.bars.map((bar) => ({ bar, group: g.label })))
    .sort((a, b) => a.bar.start.localeCompare(b.bar.start));
  return (
    <ul className="divide-y divide-border sd-card">
      {all.map(({ bar, group }) => (
        <li key={bar.id}>
          <Link to={bar.href} className="flex min-h-12 items-center gap-3 px-3 py-2 text-sm">
            <span
              aria-hidden
              className="h-2 w-2 shrink-0 rounded-full bg-accent"
              style={markColor(bar) ? { background: markColor(bar) } : undefined}
            />
            <span className="min-w-0 flex-1">
              <span className="block break-words">{bar.title}</span>
              <span className="block text-xs text-muted">
                {[
                  `${dayText(bar.start, lang)} – ${bar.endValue ? dayText(bar.end, lang) : t('gantt.noEnd', lang)}`,
                  group,
                  bar.colorLabel,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * A time line (faz-22/05): bars move by whole days with the mouse, and their ends with the
 * handles, by touch after a long press, or with the keyboard (Space lifts, arrows, Shift for the end). A move is a normal
 * save: the server checks it, and a refused bar goes back.
 */
export function GanttPage({ def, view }: { def: ObjectDef; view: string }) {
  const { model, source, me, lang } = useApp();
  const object = def.name;
  const client = useQueryClient();
  const navigate = useNavigate();
  const phone = usePhone();
  const query = useLocation().search.replace(/^\?/, '');
  const setParams = (changes: Record<string, string | null>) => {
    const params = new URLSearchParams(query);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null) params.delete(k);
      else params.set(k, v);
    }
    void navigate({ search: params.toString() });
  };
  const q = useQuery({
    // Under `calendar`: the same changes make it stale.
    queryKey: ['calendar', object, view, query, lang, me.roles.join(',')],
    queryFn: () =>
      loadGanttView(source, model, object, view, query, {
        lang,
        roles: me.roles,
        userId: me.user.id,
      }),
    placeholderData: keepPreviousData,
  });
  const vm = q.data;
  const [saving, setSaving] = useState<Record<string, Days>>({});
  const [focused, setFocused] = useState<string>();
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState<string>();

  const save = async (bar: GanttBar, to: Days) => {
    if (to.start === bar.start && to.end === bar.end) return;
    setSaving((s) => ({ ...s, [bar.id]: { start: to.start, end: to.end } }));
    setFailure(undefined);
    try {
      await saveBar(source, vm!, bar, to, model);
      const days = { from: dayText(to.start, lang), to: dayText(to.end, lang) };
      setNotice(t('gantt.saved', lang, { title: bar.title, ...days }));
      await client.invalidateQueries({ queryKey: ['calendar', object] });
    } catch (e) {
      const text = t('cal.returned', lang, { title: bar.title, error: errorText(e) });
      setFailure(text);
      setNotice(text);
    } finally {
      setSaving((s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== bar.id)));
    }
  };
  const latest = useRef({ save, navigate });
  useLayoutEffect(() => {
    latest.current = { save, navigate };
  });
  const [act] = useState<Actions>(() => ({
    open: (href) => void latest.current.navigate(href),
    save: (bar, to) => void latest.current.save(bar, to),
    say: setNotice,
    focus: setFocused,
  }));

  if (q.isError)
    return (
      <ErrorState
        lang={lang}
        lines={q.error instanceof SourceError ? q.error.lines() : [String(q.error)]}
        onRetry={() => void q.refetch()}
      />
    );
  if (!vm) return <Spinner label={t('state.loading', lang)} />;

  return (
    <section className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">{label(def.label, lang)}</h1>
        <span className="text-sm text-muted">{vm.label}</span>
        <div className="ml-auto flex flex-wrap items-center gap-1">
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
          {/* A phone has no line to scale. */}
          {(phone ? [] : GANTT_SCALES).map((s) => (
            <Button
              key={s}
              size="sm"
              variant={vm.scale === s ? 'secondary' : 'ghost'}
              aria-pressed={vm.scale === s}
              onClick={() => setParams({ _scale: s === 'week' ? null : s, _at: vm.anchor })}
            >
              {t(`gantt.${s}`, lang)}
            </Button>
          ))}
        </div>
      </header>
      <ViewTabs tabs={listViews(model, object, lang)} />
      <FilterBar def={def} query={query} onChange={(next) => void navigate({ search: next })} />
      {vm.moves.bar || vm.moves.end ? (
        <>
          <p id="gantt-help" className="sr-only">
            {t('gantt.help', lang)}
          </p>
          {phone ? null : (
            <p className="hidden text-sm text-muted touch:block">{t('gantt.touch', lang)}</p>
          )}
        </>
      ) : (
        <p className="text-sm text-muted">{t('cal.readonly', lang)}</p>
      )}
      {vm.shown < vm.total ? (
        <p className="text-sm text-muted">
          {t('gantt.cut', lang, { shown: vm.shown, total: vm.total })}
        </p>
      ) : null}
      {failure ? (
        <p role="alert" className="text-sm text-danger">
          {failure}
        </p>
      ) : null}
      <p role="status" aria-live="polite" className="sr-only">
        {notice}
      </p>
      {!vm.shown ? (
        <p className="sd-card p-6 text-center text-sm text-muted">{t('gantt.none', lang)}</p>
      ) : phone ? (
        <Starts vm={vm} lang={lang} />
      ) : (
        <Line vm={vm} saving={saving} lang={lang} act={act} focused={focused} />
      )}
    </section>
  );
}
