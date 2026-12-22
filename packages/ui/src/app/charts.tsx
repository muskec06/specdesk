// SPDX-License-Identifier: AGPL-3.0-or-later
import { useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { t, type Lang } from '../i18n.js';
import type { ChartModel } from '../model/dashboard.js';
import type { StateTone } from '../model/workflow.js';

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
const ONE_SERIES = 'var(--sd-accent)';

/** Default width before the box is measured (and in jsdom); charts draw at real pixels. */
const W = 320;
const H = 180;
const PAD = { top: 18, right: 8, bottom: 28, left: 8 };

/** A hovered mark: where the tooltip points and what it says. */
export interface Tip {
  x: number;
  y: number;
  text: string;
}
type OnTip = (tip: Tip | null) => void;

/** Width of the chart's box in CSS pixels, so 10px text stays 10px at every size (faz-12/05c). */
function useWidth(): [RefObject<HTMLDivElement | null>, number] {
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
const fit = (s: string, chars: number) =>
  s.length > chars ? `${s.slice(0, Math.max(1, chars - 1))}…` : s;

/** The chart's numbers as a table: always available, so nothing depends on color or hover. */
function DataTable({ c, lang }: { c: ChartModel; lang: Lang }) {
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer text-muted touch:py-3.5">{t('chart.table', lang)}</summary>
      <table className="mt-1 w-full">
        <thead>
          <tr className="text-left text-muted">
            <th className="font-medium">{c.groupLabel}</th>
            <th className="text-right font-medium">{c.measureLabel}</th>
          </tr>
        </thead>
        <tbody>
          {c.points.map((p) => (
            <tr key={p.key ?? ''}>
              <td>{p.label}</td>
              <td className="text-right tabular-nums">{p.text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** Bars from a shared baseline, one hue (one series); values above when they fit. */
function Bars({ c, w, onTip }: { c: ChartModel; w: number; onTip: OnTip }) {
  const max = Math.max(...c.points.map((p) => p.value), 0) || 1;
  const n = c.points.length;
  const slot = (w - PAD.left - PAD.right) / n;
  const bw = Math.max(4, Math.min(48, slot - 2));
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
              onPointerEnter={() =>
                onTip({ x: x + bw / 2, y: base - h, text: `${p.label}: ${p.text}` })
              }
            />
            <path d={roundTop(x, base - h, bw, h)} fill={ONE_SERIES} pointerEvents="none" />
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
function roundTop(x: number, y: number, w: number, h: number): string {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** One 2px line with markers; first and last points labelled (D-059); a crosshair on hover. */
function Line({ c, w, onTip }: { c: ChartModel; w: number; onTip: OnTip }) {
  const [at, setAt] = useState<number>();
  const max = Math.max(...c.points.map((p) => p.value), 0) || 1;
  const n = c.points.length;
  const base = H - PAD.bottom;
  const step = n === 1 ? w : (w - PAD.left - PAD.right - 24) / (n - 1);
  const x = (i: number) => (n === 1 ? w / 2 : PAD.left + 12 + i * step);
  const y = (v: number) => base - ((base - PAD.top - 12) * v) / max;
  const pts = c.points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ');
  const chars = Math.floor(Math.min(w / 2, 120) / 6);
  return (
    <g onPointerLeave={() => setAt(undefined)}>
      <line x1={PAD.left} x2={w - PAD.right} y1={base} y2={base} className="stroke-border" />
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
      <polyline
        points={pts}
        fill="none"
        stroke={ONE_SERIES}
        strokeWidth={2}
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
            onPointerEnter={() => {
              setAt(i);
              onTip({ x: x(i), y: y(p.value), text: `${p.label}: ${p.text}` });
            }}
          />
          <circle
            cx={x(i)}
            cy={y(p.value)}
            r={at === i ? 5 : 4}
            fill={ONE_SERIES}
            className="stroke-surface"
            strokeWidth={2}
            pointerEvents="none"
          />
          {i === 0 || i === n - 1 ? (
            <g pointerEvents="none">
              <text
                x={x(i)}
                y={H - 10}
                textAnchor={n === 1 ? 'middle' : i === 0 ? 'start' : 'end'}
                className="fill-muted text-[10px]"
              >
                {fit(p.label, chars)}
              </text>
              <text
                x={x(i)}
                y={y(p.value) - 8}
                textAnchor={n === 1 ? 'middle' : i === 0 ? 'start' : 'end'}
                className="fill-text text-[10px] tabular-nums"
              >
                {p.text}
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
export function partColors(points: { tone?: StateTone }[]): string[] {
  if (!points.every((p) => p.tone)) return points.map((_, i) => seriesColor(i));
  const seen = new Map<StateTone, number>();
  return points.map((p) => {
    const n = seen.get(p.tone!) ?? 0;
    seen.set(p.tone!, n + 1);
    const base = markColor(p)!;
    return n
      ? `color-mix(in oklab, ${base} ${Math.max(20, 80 - n * 30)}%, var(--sd-surface))`
      : base;
  });
}

/** Donut of up to 8 groups, with a legend that names each. */
function Donut({ c, w, onTip }: { c: ChartModel; w: number; onTip: OnTip }) {
  const total = c.points.reduce((a, p) => a + p.value, 0) || 1;
  const r = 56;
  const len = 2 * Math.PI * r;
  const cx = r + 20;
  const cy = H / 2;
  const shown = c.points.slice(0, SERIES);
  const colors = partColors(shown);
  const legendX = cx + r + 28;
  // Legend rows of 18px, centred; label and value cut to the room left (about 6px a character).
  const top = Math.max(8, cy - (shown.length * 18) / 2);
  const chars = Math.max(6, Math.floor((w - legendX - 18) / 6));
  let at = 0;
  return (
    <>
      <g transform={`translate(${cx},${cy}) rotate(-90)`}>
        {shown.map((p, i) => {
          const part = (len * p.value) / total;
          const mid = ((at + part / 2) / len) * 2 * Math.PI;
          const gap = shown.length > 1 ? 2 : 0;
          const seg = (
            <circle
              key={p.key ?? ''}
              r={r}
              fill="none"
              stroke={colors[i]}
              strokeWidth={22}
              strokeDasharray={`${Math.max(0, part - gap)} ${len}`}
              strokeDashoffset={-at}
              onPointerEnter={() =>
                onTip({
                  x: cx + r * Math.sin(mid),
                  y: cy - r * Math.cos(mid),
                  text: `${p.label}: ${p.text}`,
                })
              }
            />
          );
          at += part;
          return seg;
        })}
      </g>
      {shown.map((p, i) => (
        <g key={p.key ?? ''} transform={`translate(${legendX},${top + i * 18})`}>
          <rect width={10} height={10} rx={2} fill={colors[i]} />
          <text x={16} y={9} className="fill-text text-[11px]">
            {fit(p.label, Math.max(4, chars - p.text.length - 3))} · {p.text}
          </text>
        </g>
      ))}
    </>
  );
}

/** A small SVG chart of one series (D-059); no chart library. */
export function Chart({ c, lang }: { c: ChartModel; lang: Lang }) {
  const id = useId();
  const [ref, w] = useWidth();
  const [tip, setTip] = useState<Tip | null>(null);
  if (!c.points.length)
    return <p className="py-6 text-center text-sm text-muted">{t('dash.empty', lang)}</p>;
  const summary = c.points.map((p) => `${p.label} ${p.text}`).join(', ');
  const Marks = c.chart === 'bar' ? Bars : c.chart === 'line' ? Line : Donut;
  return (
    <figure aria-labelledby={id}>
      <div ref={ref} className="relative" onPointerLeave={() => setTip(null)}>
        <svg
          viewBox={`0 0 ${w} ${H}`}
          width={w}
          height={H}
          className="block w-full"
          role="img"
          aria-label={`${c.label}: ${summary}`}
        >
          <Marks c={c} w={w} onTip={setTip} />
        </svg>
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
      <DataTable c={c} lang={lang} />
    </figure>
  );
}
