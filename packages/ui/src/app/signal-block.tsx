// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What a signal is now (D-322): a number, bars or a line. It is drawn anew at most once a second,
 * and not at all while it says the same. No live region: a screen reader reads it when it is asked
 * to, not with every change.
 */
import { MARK_SIGNS } from '@specdesk/spec/browser';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { cn } from '../cn.js';
import { LOCALES, t } from '../i18n.js';
import { t as more } from '../i18n-more.js';
import {
  oldLine,
  readings,
  signalChart,
  valueText,
  watchOf,
  type Reading,
  type SignalModel,
} from '../model/signal-values.js';
import { Chart, H, ONE_SERIES, PAD, useWidth } from './charts.js';
import { useApp } from './context.js';
import { useKept } from './follow-signals.js';
import { Marked } from './marked.js';
import { useKeySilence } from './silence.js';
import { useZone } from './zone.js';

/** Points of a line. */
const POINTS = 300;

/** What the block says at this moment; the same object until that changes. */
function useReadings(b: SignalModel): Reading[] {
  const { lang } = useApp();
  const name = b.def.name;
  return useKept(watchOf(b), b.first, (known, now) =>
    readings(
      b,
      (key) => known.get(name, key),
      () => known.all(name),
      now,
      lang,
    ),
  );
}

function NumberTile({ b, card }: { b: SignalModel; card: string }) {
  const { lang } = useApp();
  const [r] = useReadings(b);
  const silence = useKeySilence(b, b.keys?.map((k) => k.key) ?? []);
  const body = (
    <>
      {silence.menu ? (
        <span className="flex items-start gap-2 text-sm text-muted">
          <span className="min-w-0 flex-1">{b.label}</span>
          {silence.menu}
        </span>
      ) : (
        <span className="text-sm text-muted">{b.label}</span>
      )}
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
      {silence.words}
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
  const c = signalChart(b, rows, lang);
  const silence = useKeySilence(
    b,
    rows.map((r) => r.key),
  );
  return (
    <section className={card} aria-label={b.label}>
      <header className="mb-2 flex items-start gap-2">
        <h2 className="min-w-0 flex-1 text-sm font-semibold">{b.label}</h2>
        {silence.menu}
      </header>
      <Chart c={c} lang={lang} />
      <p className="min-h-4 truncate text-xs text-muted" title={old}>
        {old}
      </p>
      {c.note ? <p className="text-xs text-muted">{c.note}</p> : null}
      {b.left ? (
        <p className="text-xs text-muted">{more('signal.left', lang, { n: b.left })}</p>
      ) : null}
      {silence.words}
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
  const silence = useKeySilence(b, b.keys?.map((k) => k.key) ?? []);
  const [points, setPoints] = useState<Point[]>([]);
  const at = r?.at === undefined ? undefined : Date.parse(r.at);
  const value = typeof r?.value === 'number' ? r.value : undefined;
  useEffect(() => {
    if (at === undefined || value === undefined) return;
    setPoints((p) => (p.length && p.at(-1)!.at >= at ? p : [...p, { at, value }].slice(-POINTS)));
  }, [at, value]);

  const say = (v: number) => valueText(b.def, v, lang);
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
        {silence.menu}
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
      {silence.words}
    </section>
  );
}

export function SignalBlock({ b, card }: { b: SignalModel; card: string }) {
  // Another key is another line.
  const id = JSON.stringify(watchOf(b));
  if (b.show === 'number') return <NumberTile key={id} b={b} card={card} />;
  if (b.show === 'line') return <SignalLine key={id} b={b} card={card} />;
  return <SignalBars key={id} b={b} card={card} />;
}
