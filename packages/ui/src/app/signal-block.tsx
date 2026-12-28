// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What a signal is now (D-322): a number, bars or a line. It is drawn anew at most once a second,
 * and not at all while it says the same. No live region: a screen reader reads it when it is asked
 * to, not with every change.
 */
import { MARK_SIGNS } from '@specdesk/spec/browser';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { cn } from '../cn.js';
import { formatValue } from '../model/format.js';
import { LOCALES, t } from '../i18n.js';
import { t as more } from '../i18n-more.js';
import {
  keep,
  oldLine,
  readings,
  signalChart,
  watchOf,
  type Reading,
  type SignalModel,
} from '../model/signal-values.js';
import type { KeptValue } from '../model/signals.js';
import { Chart, H, ONE_SERIES, PAD, useWidth } from './charts.js';
import { useApp } from './context.js';
import { Marked } from './marked.js';
import { useZone } from './zone.js';

const EVERY = 1000;
/** Without a stream it is asked for. */
const ASK_EVERY = 10_000;
/** Points of a line. */
const POINTS = 300;

/** What the block says at this moment; the same object until that changes. */
function useReadings(b: SignalModel): Reading[] {
  const { signals: feed, source, lang } = useApp();
  // The page is loaded again with other changes: what is watched stays the same then.
  const what = JSON.stringify(watchOf(b));
  const now = useRef(b);
  now.current = b;
  const asked = useRef<KeptValue[]>(undefined);

  const read = (): Reading[] => {
    const m = now.current;
    const name = m.def.name;
    const mine = asked.current ?? m.first;
    const older = (key: string) => mine.find((v) => v.key === key);
    const get = (key: string): KeptValue | undefined => {
      const told = feed?.get(name, key);
      // The stream knows: without a value there is none, or it is not for this reader any more.
      if (feed?.follows(name, key)) return told;
      const had = older(key);
      return !told || (had && had.at > told.at) ? had : told;
    };
    const all = () => (feed?.follows(name) ? feed.all(name) : mine);
    return readings(m, get, all, Date.now(), lang);
  };
  const [rows, setRows] = useState(read);

  useEffect(() => {
    asked.current = undefined;
    let last = 0;
    const draw = () => {
      last = Date.now();
      setRows((before) => {
        const next = read();
        return JSON.stringify(next) === JSON.stringify(before) ? before : next;
      });
    };
    const watch = watchOf(now.current);
    const offWatch = watch.length ? feed?.watch(watch) : undefined;
    const offNews = feed?.on(() => {
      if (Date.now() - last >= EVERY) draw();
    });
    // Values grow old by themselves; and what came within the second is drawn now.
    const tick = setInterval(() => {
      if (Date.now() - last >= EVERY - 50) draw();
    }, EVERY);
    const ask = setInterval(() => {
      const name = now.current.def.name;
      if (!watch.length || !source.signals) return;
      if (watch.every((w) => feed?.follows(name, w.key))) return;
      source
        .signals(watch)
        .then((got) => (asked.current = got.map((v) => keep(v, Date.now()))))
        // They grow old, which says enough.
        .catch(() => undefined);
    }, ASK_EVERY);
    draw();
    return () => {
      offWatch?.();
      offNews?.();
      clearInterval(tick);
      clearInterval(ask);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `read` looks at the block of now
  }, [what, feed, source, lang]);
  return rows;
}

function NumberTile({ b, card }: { b: SignalModel; card: string }) {
  const { lang } = useApp();
  const [r] = useReadings(b);
  const body = (
    <>
      <span className="text-sm text-muted">{b.label}</span>
      <span className={cn('text-2xl font-semibold tabular-nums', r?.old && 'text-muted')}>
        {r ? (
          <Marked mark={r.tone && !r.old ? { tone: r.tone } : undefined} start>
            {r.text}
          </Marked>
        ) : (
          '—'
        )}
      </span>
      {/* Its line is there from the start: nothing moves when a value grows old. */}
      <span className="min-h-4 text-xs text-muted">{r ? r.old : t('dash.empty', lang)}</span>
    </>
  );
  const look = cn(card, 'flex flex-col gap-1');
  return r?.href ? (
    <Link to={r.href} className={cn(look, 'hover:border-accent')}>
      {body}
    </Link>
  ) : (
    <div className={look}>{body}</div>
  );
}

function SignalBars({ b, card }: { b: SignalModel; card: string }) {
  const { lang } = useApp();
  const rows = useReadings(b);
  const old = oldLine(rows, lang);
  return (
    <section className={card} aria-label={b.label}>
      <h2 className="mb-2 text-sm font-semibold">{b.label}</h2>
      <Chart c={signalChart(b, rows, lang)} lang={lang} />
      <p className="min-h-4 truncate text-xs text-muted" title={old}>
        {old}
      </p>
      {b.left ? (
        <p className="text-xs text-muted">{more('signal.left', lang, { n: b.left })}</p>
      ) : null}
    </section>
  );
}

interface Point {
  at: number;
  value: number;
}

/** The values since the page was opened, by their time. */
function SignalLine({ b, card }: { b: SignalModel; card: string }) {
  const { lang } = useApp();
  const timeZone = useZone() ?? 'UTC';
  const [r] = useReadings(b);
  const [ref, w] = useWidth();
  const [points, setPoints] = useState<Point[]>([]);
  const at = r?.at === undefined ? undefined : Date.parse(r.at);
  const value = typeof r?.value === 'number' ? r.value : undefined;
  useEffect(() => {
    if (at === undefined || value === undefined) return;
    setPoints((p) => (p.length && p.at(-1)!.at >= at ? p : [...p, { at, value }].slice(-POINTS)));
  }, [at, value]);

  const say = (v: number) =>
    [formatValue({ ...LINE, type: b.def.type }, v, { lang }), b.def.unit].filter(Boolean).join(' ');
  const clock = (ms: number) =>
    new Intl.DateTimeFormat(LOCALES[lang], { timeStyle: 'medium', timeZone }).format(ms);
  const low = Math.min(...points.map((p) => p.value));
  const high = Math.max(...points.map((p) => p.value));
  const [from, to] = [points[0]?.at ?? 0, points.at(-1)?.at ?? 0];
  const base = H - PAD.bottom;
  // Room for the lowest and highest beside the line.
  const left = PAD.left + (points.length ? Math.max(say(low).length, say(high).length) * 6 + 8 : 0);
  const x = (p: Point) =>
    to === from ? w / 2 : left + ((w - left - PAD.right - 6) * (p.at - from)) / (to - from);
  // What does not change runs through the middle.
  const y = (v: number) =>
    high === low
      ? (base + PAD.top) / 2
      : base - 8 - ((base - PAD.top - 16) * (v - low)) / (high - low);
  const end = points.at(-1);
  return (
    <section className={card} aria-label={b.label}>
      <header className="mb-1 flex items-baseline gap-3">
        <h2 className="flex-1 text-sm font-semibold">{b.label}</h2>
        <span className="text-right">
          <span className={cn('font-semibold tabular-nums', r?.old && 'text-muted')}>
            {r?.tone && !r.old ? `${MARK_SIGNS[r.tone]} ` : null}
            {r?.text ?? '—'}
          </span>
          <span className="block min-h-4 text-xs text-muted">{r?.old}</span>
        </span>
      </header>
      <div ref={ref}>
        <svg
          viewBox={`0 0 ${w} ${H}`}
          height={H}
          className="block w-full"
          role="img"
          aria-label={
            end
              ? more('signal.points', lang, { n: points.length, low: say(low), high: say(high) })
              : more('signal.none', lang)
          }
        >
          <line x1={PAD.left} x2={w - PAD.right} y1={base} y2={base} className="stroke-border" />
          {end ? (
            <g opacity={r?.old ? 0.5 : 1}>
              <polyline
                points={points.map((p) => `${x(p)},${y(p.value)}`).join(' ')}
                fill="none"
                stroke={ONE_SERIES}
                strokeWidth={2}
                strokeLinejoin="round"
              />
              <circle
                cx={x(end)}
                cy={y(end.value)}
                r={4}
                fill={ONE_SERIES}
                className="stroke-surface"
                strokeWidth={2}
              />
            </g>
          ) : null}
          {end && high !== low ? (
            <g className="fill-muted text-[10px] tabular-nums">
              <text x={PAD.left} y={PAD.top + 11}>
                {say(high)}
              </text>
              <text x={PAD.left} y={base - 5}>
                {say(low)}
              </text>
            </g>
          ) : null}
          {end ? (
            <g className="fill-muted text-[10px] tabular-nums">
              <text x={left} y={H - 10}>
                {to === from ? null : clock(from)}
              </text>
              <text x={w - PAD.right} y={H - 10} textAnchor="end">
                {clock(to)}
              </text>
            </g>
          ) : null}
        </svg>
      </div>
      <p className="text-xs text-muted">{more('signal.since', lang)}</p>
    </section>
  );
}

const LINE = {
  name: 'value',
  label: { en: 'Value' },
  required: false,
  readonly: true,
  hidden: false,
  unique: false,
  index: false,
};

export function SignalBlock({ b, card }: { b: SignalModel; card: string }) {
  // Another key is another line.
  const id = JSON.stringify(watchOf(b));
  if (b.show === 'number') return <NumberTile key={id} b={b} card={card} />;
  if (b.show === 'line') return <SignalLine key={id} b={b} card={card} />;
  return <SignalBars key={id} b={b} card={card} />;
}
