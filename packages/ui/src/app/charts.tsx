// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { cn } from '../cn.js';
import { lazyPage } from './lazy-page.js';
import { t, type Lang } from '../i18n.js';
import type { ChartModel, ChartPoint } from '../model/dashboard.js';
import type { StateTone } from '../model/workflow.js';

const LyingBars = lazyPage(() => import('./lying-bars.js').then((m) => m.LyingBars));
const StackChart = lazyPage(() => import('./stack-chart.js').then((m) => m.StackChart));

/** Categorical series colors in fixed order (tokens.css `--sd-chart-N`); never cycled. */
export const SERIES = 8;
/** Chart color of option or series `i`; boards and calendars mark records with it too. */
export const seriesColor = (i: number) => `var(--sd-chart-${(i % SERIES) + 1})`;

/** Color of a record's mark: what the value means, else its place among the options (D-203). */
export const markColor = (m: { tone?: StateTone; color?: number }): string | undefined =>
  m.tone
    ? `var(--sd-${m.tone === 'neutral' ? 'muted' : m.tone})`
    : m.color === undefined
      ? undefined
      : seriesColor(m.color);
/** One series says nothing by its color: it wears the app's accent. */
export const ONE_SERIES = 'var(--sd-accent)';
/** The year before stands back; its dashes say so without color. */
const YEAR_BEFORE = 'var(--sd-muted)';

/** Default width before the box is measured (and in jsdom); charts draw at real pixels. */
const W = 320;
export const H = 180;
export const PAD = { top: 18, right: 8, bottom: 28, left: 8 };

/** A hovered mark: where the tooltip points and what it says. */
export interface Tip {
  x: number;
  y: number;
  text: string;
}
type OnTip = (tip: Tip | null) => void;

/** How the parts of a chart are chosen (faz-30/03): by pointer, or with arrows and Enter. */
interface Parts {
  /** Props of a part that takes the pointer and the keys; none where nothing can be chosen. */
  button: (i: number) => object;
  /** Props of a part for the pointer only. */
  pointer: (i: number) => object;
  /** Another part is chosen. */
  pale: (p: ChartPoint) => boolean;
}
export const PALE = 0.3;

/** The others together have no value either, but are not the records without one. */
export const isPicked = (c: ChartModel, p: ChartPoint) => c.picked === p.key && !p.rest;
export const idOf = (p: ChartPoint) => (p.rest ? 'rest' : `=${p.key ?? ''}`);

export function useParts(c: ChartModel, onPick: ((key: string | null) => void) | undefined): Parts {
  const chosen = c.picked === undefined ? -1 : c.points.findIndex((p) => isPicked(c, p));
  // One stop for the Tab key; arrows go from part to part.
  const [at, setAt] = useState<number>();
  const stop = Math.min(at ?? Math.max(chosen, 0), c.points.length - 1);
  const pale = (p: ChartPoint) => c.picked !== undefined && !isPicked(c, p);
  if (!onPick) return { button: () => ({}), pointer: () => ({}), pale };
  const pick = (i: number) => {
    setAt(i);
    onPick(c.points[i]!.key);
  };
  const pointer = (i: number) => ({
    onClick: () => pick(i),
    style: { cursor: 'pointer' },
  });
  const button = (i: number) => {
    const p = c.points[i]!;
    if (p.rest) return {};
    return {
      ...pointer(i),
      'data-part': i,
      role: 'button',
      tabIndex: i === stop ? 0 : -1,
      'aria-pressed': i === chosen,
      'aria-label': says(p, c.lines),
      onKeyDown: (e: KeyboardEvent<Element>) => {
        const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (e.key === 'Enter' || e.key === ' ') pick(i);
        else if (by) {
          const all = [
            ...(e.currentTarget.closest('figure')?.querySelectorAll<HTMLElement>('[data-part]') ??
              []),
          ];
          const next = all[(i + by + all.length) % all.length];
          setAt(Number(next?.dataset['part'] ?? i));
          next?.focus();
        } else return;
        e.preventDefault();
      },
    };
  };
  return { button, pointer, pale };
}
/** Where the keys are, on a part drawn in SVG. */
export const FOCUS = 'outline-none focus-visible:stroke-accent focus-visible:stroke-2';

/** Width of the chart's box in CSS pixels, so 10px text stays 10px at every size (faz-12/05c). */
export function useWidth(): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(W);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => {
      const x = Math.round(e!.contentRect.width);
      if (x > 0) setW(x);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** At most `chars` characters, with an ellipsis. */
export const fit = (s: string, chars: number) =>
  s.length > chars ? `${s.slice(0, Math.max(1, chars - 1))}…` : s;

/** Which line is which. */
function Lines({ names }: { names: [string, string] }) {
  return (
    <p className="mt-1 flex flex-wrap gap-x-4 text-xs">
      {names.map((name, i) => (
        <span key={name} className="flex items-center gap-1.5">
          <svg width="18" height="4" aria-hidden="true">
            <line
              x1="0"
              x2="18"
              y1="2"
              y2="2"
              strokeWidth="2"
              stroke={i ? YEAR_BEFORE : ONE_SERIES}
              strokeDasharray={i ? '5 4' : undefined}
            />
          </svg>
          {name}
        </span>
      ))}
    </p>
  );
}

const signed = (n: number | undefined) => (n === undefined ? '' : `${n > 0 ? '+' : ''}${n}%`);

/** What a point says: its value, and with a year before that one and the change. */
const says = (p: ChartPoint, lines?: [string, string]) =>
  [
    `${p.label}${p.later ? '' : `: ${p.text}`}`,
    p.before && lines ? `${lines[1]}: ${p.before.text}` : '',
    signed(p.before?.change),
    p.detail,
  ]
    .filter(Boolean)
    .join(' · ');

/** The chart's numbers as a table: always available, so nothing depends on color or hover. */
export function DataTable({
  c,
  lang,
  onPick,
}: {
  c: ChartModel;
  lang: Lang;
  /** Rows choose too: the bars of a small screen are thinner than a thumb. */
  onPick?: ((key: string | null) => void) | undefined;
}) {
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer text-muted touch:py-3.5">{t('chart.table', lang)}</summary>
      <table className="mt-1 w-full">
        <thead>
          <tr className="text-left text-muted">
            <th className="font-medium">{c.groupLabel}</th>
            <th className="text-right font-medium">{c.lines?.[0] ?? c.measureLabel}</th>
            {c.lines ? (
              <>
                <th className="text-right font-medium">{c.lines[1]}</th>
                <th className="text-right font-medium">{t('dash.change', lang)}</th>
              </>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {c.points.map((p) => (
            <tr key={idOf(p)}>
              <td>
                {onPick && !p.rest ? (
                  <button
                    type="button"
                    data-row-part=""
                    aria-pressed={isPicked(c, p)}
                    onClick={() => onPick(p.key)}
                    className={cn(
                      'w-full text-left hover:underline touch:min-h-11',
                      isPicked(c, p) && 'font-semibold',
                    )}
                  >
                    {p.label}
                  </button>
                ) : (
                  p.label
                )}
              </td>
              <td className="text-right tabular-nums">{p.text}</td>
              {c.lines ? (
                <>
                  <td className="text-right text-muted tabular-nums">{p.before?.text}</td>
                  <td className="text-right tabular-nums">{signed(p.before?.change)}</td>
                </>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** Bars from a shared baseline, one hue (one series); values above when they fit. */
function Bars({ c, w, onTip, parts }: { c: ChartModel; w: number; onTip: OnTip; parts: Parts }) {
  const max = Math.max(...c.points.map((p) => p.value), 0) || 1;
  const n = c.points.length;
  const slot = (w - PAD.left - PAD.right) / n;
  const bw = Math.max(4, Math.min(72, slot > 40 ? slot * 0.6 : slot - 2));
  const base = H - PAD.bottom;
  // Labels where they fit: about 6px per character at 10px; otherwise every k-th label.
  const chars = Math.floor(slot / 6);
  const every = chars >= 4 ? 1 : Math.ceil(24 / slot);
  // Long amounts would touch in narrow slots: then only the first highest bar has its value.
  const roomy = Math.max(...c.points.map((p) => p.text.length)) <= chars;
  const top = c.points.findIndex((p) => p.value === max);
  return (
    <>
      <line x1={PAD.left} x2={w - PAD.right} y1={base} y2={base} className="stroke-border" />
      {c.points.map((p, i) => {
        const h = ((base - PAD.top) * p.value) / max;
        const x = PAD.left + i * slot + (slot - bw) / 2;
        return (
          <g key={p.key ?? ''}>
            {/* Hit target: the whole slot, taller than the bar. */}
            <rect
              x={PAD.left + i * slot}
              y={PAD.top}
              width={slot}
              height={base - PAD.top}
              fill="transparent"
              className={FOCUS}
              {...parts.button(i)}
              onPointerEnter={() =>
                onTip({ x: x + bw / 2, y: base - h, text: `${p.label}: ${p.text}` })
              }
            />
            <path
              d={roundTop(x, base - h, bw, h)}
              fill={ONE_SERIES}
              opacity={parts.pale(p) ? PALE : 1}
              pointerEvents="none"
            />
            {slot >= 28 && h > 0 && (roomy || i === top) ? (
              <text
                x={x + bw / 2}
                y={base - h - 4}
                textAnchor="middle"
                className="fill-text text-[10px] tabular-nums"
                pointerEvents="none"
              >
                {p.text}
              </text>
            ) : null}
            {i % every === 0 ? (
              <text
                x={x + bw / 2}
                y={H - 10}
                textAnchor="middle"
                className="fill-muted text-[10px]"
                pointerEvents="none"
              >
                {fit(p.axis ?? p.label, Math.max(4, chars * every))}
              </text>
            ) : null}
          </g>
        );
      })}
    </>
  );
}

/** A bar with 4px rounded data end, square at the baseline. */
export function roundTop(x: number, y: number, w: number, h: number): string {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** One 2px line with markers; first and last points labelled (D-059); a crosshair on hover. */
function Line({ c, w, onTip, parts }: { c: ChartModel; w: number; onTip: OnTip; parts: Parts }) {
  const [at, setAt] = useState<number>();
  const max = Math.max(...c.points.flatMap((p) => [p.value, p.before?.value ?? 0]), 0) || 1;
  const n = c.points.length;
  /** Points that have begun; the line ends there, the one of the year before goes on. */
  const met = c.points.filter((p) => !p.later).length;
  const base = H - PAD.bottom;
  const step = n === 1 ? w : (w - PAD.left - PAD.right - 24) / (n - 1);
  const x = (i: number) => (n === 1 ? w / 2 : PAD.left + 12 + i * step);
  const y = (v: number) => base - ((base - PAD.top - 12) * v) / max;
  const pts = c.points
    .slice(0, met)
    .map((p, i) => `${x(i)},${y(p.value)}`)
    .join(' ');
  const name = (p: ChartPoint) => (c.lines ? p.axis : undefined) ?? p.label;
  // The two ends always have their text, the points between them when all fit side by side.
  const wide = Math.max(...c.points.map((p) => Math.max(name(p).length, p.text.length))) * 6 + 8;
  // Beside a second line only the last value has room of its own.
  const all = n > 2 && step >= wide && !c.lines;
  const names =
    all || (!!c.lines && step >= Math.max(...c.points.map((p) => name(p).length)) * 6 + 8);
  const chars = Math.floor(Math.min(w / 2, 120) / 6);
  const anchor = (i: number) =>
    n > 1 && i === 0 ? 'start' : n > 1 && i === n - 1 ? 'end' : 'middle';
  return (
    <g onPointerLeave={() => setAt(undefined)}>
      <line x1={PAD.left} x2={w - PAD.right} y1={base} y2={base} className="stroke-border" />
      {met > 1 ? (
        <polygon
          points={`${x(0)},${base} ${pts} ${x(met - 1)},${base}`}
          fill={ONE_SERIES}
          opacity={0.1}
          pointerEvents="none"
        />
      ) : null}
      {at !== undefined ? (
        <line
          x1={x(at)}
          x2={x(at)}
          y1={PAD.top}
          y2={base}
          className="stroke-muted"
          strokeDasharray="3 3"
          pointerEvents="none"
        />
      ) : null}
      {c.lines ? (
        <polyline
          points={c.points.map((p, i) => `${x(i)},${y(p.before?.value ?? 0)}`).join(' ')}
          fill="none"
          stroke={YEAR_BEFORE}
          strokeWidth={2}
          strokeDasharray="5 4"
          strokeLinejoin="round"
          pointerEvents="none"
        />
      ) : null}
      <polyline
        points={pts}
        fill="none"
        stroke={ONE_SERIES}
        strokeWidth={2}
        opacity={c.picked === undefined ? 1 : PALE}
        strokeLinejoin="round"
        pointerEvents="none"
      />
      {c.points.map((p, i) => (
        <g key={p.key ?? ''}>
          {/* Hit target: the column around the point, full height. */}
          <rect
            x={n === 1 ? 0 : x(i) - step / 2}
            y={PAD.top}
            width={n === 1 ? w : step}
            height={base - PAD.top}
            fill="transparent"
            className={FOCUS}
            {...parts.button(i)}
            onPointerEnter={() => {
              setAt(i);
              onTip({
                x: x(i),
                y: y(p.later ? (p.before?.value ?? 0) : p.value),
                text: says(p, c.lines),
              });
            }}
          />
          {c.lines && (n === 1 || at === i) ? (
            <circle
              cx={x(i)}
              cy={y(p.before?.value ?? 0)}
              r={4}
              fill={YEAR_BEFORE}
              className="stroke-surface"
              strokeWidth={2}
              pointerEvents="none"
            />
          ) : null}
          {p.later ? null : (
            <circle
              cx={x(i)}
              cy={y(p.value)}
              r={at === i || c.picked === p.key ? 5 : 4}
              fill={ONE_SERIES}
              opacity={parts.pale(p) ? PALE : 1}
              className="stroke-surface"
              strokeWidth={2}
              pointerEvents="none"
            />
          )}
          {names || i === 0 || i === n - 1 || i === met - 1 ? (
            <g pointerEvents="none">
              <text x={x(i)} y={H - 10} textAnchor={anchor(i)} className="fill-muted text-[10px]">
                {names || i === 0 || i === n - 1 ? fit(name(p), chars) : null}
              </text>
              <text
                x={x(i)}
                y={y(p.value) - 8}
                textAnchor={anchor(i)}
                className="fill-text text-[10px] tabular-nums"
              >
                {all || i === met - 1 || (!c.lines && (i === 0 || i === n - 1)) ? p.text : null}
              </text>
            </g>
          ) : null}
        </g>
      ))}
    </g>
  );
}

/**
 * Colors of a donut's parts: what the values mean when all have a tone (the second value of the
 * same tone is lighter), else the categorical order.
 */
export function partColors(points: { tone?: StateTone; nth?: number }[]): string[] {
  if (!points.every((p) => p.tone)) return points.map((_, i) => seriesColor(i));
  const seen = new Map<StateTone, number>();
  return points.map((p) => {
    const n = p.nth ?? seen.get(p.tone!) ?? 0;
    seen.set(p.tone!, n + 1);
    const base = markColor(p)!;
    return n
      ? `color-mix(in oklab, ${base} ${Math.max(20, 80 - n * 30)}%, var(--sd-surface))`
      : base;
  });
}

/** Side of the donut's square. */
const RING = 152;
/** The same in a narrow card, so the names still fit beside it. */
const RING_SMALL = 112;

/** Donut of up to 8 groups; what they add up to stands in the middle. */
function Donut({
  c,
  size,
  onTip,
  parts,
}: {
  c: ChartModel;
  size: number;
  onTip: OnTip;
  parts: Parts;
}) {
  const total = c.points.reduce((a, p) => a + p.value, 0) || 1;
  const thick = size / 8;
  const r = size / 2 - thick;
  const len = 2 * Math.PI * r;
  const mid = size / 2;
  const shown = c.points.slice(0, SERIES);
  const colors = partColors(shown);
  let at = 0;
  return (
    <>
      <g transform={`translate(${mid},${mid}) rotate(-90)`}>
        {shown.map((p, i) => {
          const part = (len * p.value) / total;
          const angle = ((at + part / 2) / len) * 2 * Math.PI;
          const gap = shown.length > 1 ? 2 : 0;
          const seg = (
            <circle
              key={p.key ?? ''}
              r={r}
              fill="none"
              stroke={colors[i]}
              strokeWidth={thick}
              strokeDasharray={`${Math.max(0, part - gap)} ${len}`}
              strokeDashoffset={-at}
              opacity={parts.pale(p) ? PALE : 1}
              {...parts.pointer(i)}
              onPointerEnter={() =>
                onTip({
                  x: mid + r * Math.sin(angle),
                  y: mid - r * Math.cos(angle),
                  text: `${p.label}: ${p.text}`,
                })
              }
            />
          );
          at += part;
          return seg;
        })}
      </g>
      {c.total ? (
        <text
          x={mid}
          y={mid}
          textAnchor="middle"
          dominantBaseline="central"
          className="fill-text font-semibold tabular-nums"
          // As large as the hole takes: a digit is some 0.6 of the size wide.
          fontSize={Math.min(c.total.length > 5 ? 12 : 20, (0.55 * size) / (0.6 * c.total.length))}
        >
          {c.total}
        </text>
      ) : null}
    </>
  );
}

/** The donut's groups by name: beside it, or below it in a narrow card; names are never cut. */
function Legend({ c, parts }: { c: ChartModel; parts?: Parts | undefined }) {
  const shown = c.points.slice(0, SERIES);
  const colors = partColors(shown);
  return (
    <ul
      aria-hidden={parts ? undefined : true}
      className={cn(
        'flex max-w-72 min-w-32 flex-1 flex-col text-xs',
        parts ? 'gap-0.5' : 'gap-1.5',
      )}
    >
      {shown.map((p, i) => {
        const row = (
          <>
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
              style={{ background: colors[i], opacity: parts?.pale(p) ? PALE : 1 }}
            />
            <span className="min-w-0 flex-1 break-words">{p.label}</span>
            {parts ? ' ' : null}
            <span className="font-medium tabular-nums">{p.text}</span>
          </>
        );
        return (
          <li key={p.key ?? ''} className={parts ? undefined : 'flex items-baseline gap-1.5'}>
            {parts ? (
              <button
                type="button"
                {...parts.button(i)}
                // What is written on it is its name.
                aria-label={undefined}
                className={cn(
                  '-mx-1.5 flex w-[calc(100%+0.75rem)] items-baseline gap-1.5 rounded-sd-sm px-1.5 py-0.5 text-left hover:bg-surface-2 touch:min-h-11 touch:items-center',
                  c.picked === p.key && 'bg-accent-soft font-semibold',
                )}
              >
                {row}
              </button>
            ) : (
              row
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The last periods of a number as small bars, the current one in full color (faz-21/01d). */
export function Trend({ values }: { values: (number | null)[] }) {
  const max = Math.max(...values.map((v) => v ?? 0), 0) || 1;
  return (
    <span aria-hidden="true" className="flex h-8 shrink-0 items-end gap-1">
      {values.map((v, i) => (
        <span
          key={i}
          className={cn('w-1.5 rounded-xs bg-accent', i < values.length - 1 && 'opacity-35')}
          style={{ height: `${Math.max(6, (Math.max(0, v ?? 0) / max) * 100)}%` }}
        />
      ))}
    </span>
  );
}

/** A small SVG chart of one series (D-059); no chart library. */
export function Chart({
  c,
  lang,
  onPick,
}: {
  c: ChartModel;
  lang: Lang;
  /** Makes the parts buttons that choose a group; the chosen one stays marked (`c.picked`). */
  onPick?: ((key: string | null) => void) | undefined;
}) {
  const id = useId();
  const [ref, w] = useWidth();
  const [tip, setTip] = useState<Tip | null>(null);
  const parts = useParts(c, onPick);
  if (!c.points.length)
    return <p className="py-6 text-center text-sm text-muted">{t('dash.empty', lang)}</p>;
  if (c.chart === 'hbar') return <LyingBars c={c} id={id} lang={lang} onPick={onPick} />;
  if (c.stack) return <StackChart c={c} id={id} lang={lang} onPick={onPick} />;
  const summary = (
    c.lines ? c.points.map((p) => says(p, c.lines)) : c.points.map((p) => `${p.label} ${p.text}`)
  ).join(', ');
  const donut = c.chart === 'donut';
  const Marks = c.chart === 'bar' ? Bars : Line;
  const ring = w < 340 ? RING_SMALL : RING;
  const box = donut ? { w: ring, h: ring } : { w, h: H };
  return (
    <figure aria-labelledby={id}>
      <div
        ref={ref}
        className={cn('relative', donut && 'flex flex-wrap items-center gap-x-3 gap-y-3 py-2')}
        onPointerLeave={() => setTip(null)}
      >
        <svg
          viewBox={`0 0 ${box.w} ${box.h}`}
          width={box.w}
          height={box.h}
          className={cn('block shrink-0', !donut && 'w-full')}
          // The parts of a donut are chosen in its legend: the ring stays one picture.
          role={onPick && !donut ? 'group' : 'img'}
          aria-label={onPick && !donut ? c.label : `${c.label}: ${summary}`}
        >
          {donut ? (
            <Donut c={c} size={ring} onTip={setTip} parts={parts} />
          ) : (
            <Marks c={c} w={w} onTip={setTip} parts={parts} />
          )}
        </svg>
        {donut ? <Legend c={c} parts={onPick && parts} /> : null}
        {tip ? (
          // Pointer users get the value at once; keyboard and screen readers have the table.
          <div
            aria-hidden="true"
            className="sd-fade-in pointer-events-none absolute z-10 rounded-sd-sm bg-text px-2 py-1 text-xs whitespace-nowrap text-bg tabular-nums shadow-lg"
            style={{
              left: Math.min(Math.max(tip.x, 60), w - 60),
              top: tip.y - 8,
              transform: 'translate(-50%, -100%)',
            }}
          >
            {tip.text}
          </div>
        ) : null}
      </div>
      <figcaption id={id} className="sr-only">
        {c.label}
      </figcaption>
      {c.lines ? <Lines names={c.lines} /> : null}
      {c.soFar ? <p className="mt-1 text-xs text-muted">{c.soFar}</p> : null}
      <DataTable c={c} lang={lang} onPick={onPick} />
    </figure>
  );
}
