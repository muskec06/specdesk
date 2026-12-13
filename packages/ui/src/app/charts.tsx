// SPDX-License-Identifier: AGPL-3.0-or-later
import { useId } from 'react';
import { t, type Lang } from '../i18n.js';
import type { ChartModel } from '../model/dashboard.js';

/** Categorical series colors in fixed order (tokens.css `--sd-chart-N`); never cycled. */
export const SERIES = 8;
const color = (i: number) => `var(--sd-chart-${(i % SERIES) + 1})`;

const W = 320;
const H = 160;
const PAD = { top: 18, right: 8, bottom: 28, left: 8 };

/** The chart's numbers as a table: always available, so nothing depends on color or hover. */
function DataTable({ c, lang }: { c: ChartModel; lang: Lang }) {
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer text-muted">{t('chart.table', lang)}</summary>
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

/** Bars from a shared baseline, one hue (one series); values above up to 8 bars, on hover and in the table. */
function Bars({ c }: { c: ChartModel }) {
  const max = Math.max(...c.points.map((p) => p.value), 0) || 1;
  const n = c.points.length;
  const slot = (W - PAD.left - PAD.right) / n;
  const bw = Math.max(4, Math.min(48, slot - 2));
  const base = H - PAD.bottom;
  return (
    <>
      <line x1={PAD.left} x2={W - PAD.right} y1={base} y2={base} className="stroke-border" />
      {c.points.map((p, i) => {
        const h = ((base - PAD.top) * p.value) / max;
        const x = PAD.left + i * slot + (slot - bw) / 2;
        return (
          <g key={p.key ?? ''}>
            <title>{`${p.label}: ${p.text}`}</title>
            {/* Hit target taller than the bar. */}
            <rect x={x} y={PAD.top} width={bw} height={base - PAD.top} fill="transparent" />
            <path
              d={roundTop(x, base - h, bw, h)}
              fill={color(0)}
              className="transition-opacity hover:opacity-80"
            />
            {n <= 8 && h > 0 ? (
              <text
                x={x + bw / 2}
                y={base - h - 4}
                textAnchor="middle"
                className="fill-text text-[10px] tabular-nums"
              >
                {p.text}
              </text>
            ) : null}
            {n <= 8 ? (
              <text
                x={x + bw / 2}
                y={H - 10}
                textAnchor="middle"
                className="fill-muted text-[10px]"
              >
                {short(p.label)}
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

const short = (s: string) => (s.length > 10 ? `${s.slice(0, 9)}…` : s);

/** One 2px line with markers; first and last points labelled (D-059). */
function Line({ c }: { c: ChartModel }) {
  const max = Math.max(...c.points.map((p) => p.value), 0) || 1;
  const n = c.points.length;
  const base = H - PAD.bottom;
  const x = (i: number) =>
    n === 1 ? W / 2 : PAD.left + 12 + (i * (W - PAD.left - PAD.right - 24)) / (n - 1);
  const y = (v: number) => base - ((base - PAD.top - 12) * v) / max;
  const pts = c.points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ');
  return (
    <>
      <line x1={PAD.left} x2={W - PAD.right} y1={base} y2={base} className="stroke-border" />
      <polyline points={pts} fill="none" stroke={color(0)} strokeWidth={2} strokeLinejoin="round" />
      {c.points.map((p, i) => (
        <g key={p.key ?? ''}>
          <title>{`${p.label}: ${p.text}`}</title>
          <circle cx={x(i)} cy={y(p.value)} r={10} fill="transparent" />
          <circle
            cx={x(i)}
            cy={y(p.value)}
            r={4}
            fill={color(0)}
            className="stroke-surface"
            strokeWidth={2}
          />
          {i === 0 || i === n - 1 ? (
            <>
              <text
                x={x(i)}
                y={H - 10}
                textAnchor={n === 1 ? 'middle' : i === 0 ? 'start' : 'end'}
                className="fill-muted text-[10px]"
              >
                {short(p.label)}
              </text>
              <text
                x={x(i)}
                y={y(p.value) - 8}
                textAnchor={n === 1 ? 'middle' : i === 0 ? 'start' : 'end'}
                className="fill-text text-[10px] tabular-nums"
              >
                {p.text}
              </text>
            </>
          ) : null}
        </g>
      ))}
    </>
  );
}

/** Donut of up to 8 groups in the categorical order, with a legend that names each. */
function Donut({ c }: { c: ChartModel }) {
  const total = c.points.reduce((a, p) => a + p.value, 0) || 1;
  const r = 52;
  const len = 2 * Math.PI * r;
  let at = 0;
  return (
    <>
      <g transform={`translate(${H / 2 + 8},${H / 2}) rotate(-90)`}>
        {c.points.slice(0, SERIES).map((p, i) => {
          const part = (len * p.value) / total;
          const gap = c.points.length > 1 ? 2 : 0;
          const seg = (
            <circle
              key={p.key ?? ''}
              r={r}
              fill="none"
              stroke={color(i)}
              strokeWidth={22}
              strokeDasharray={`${Math.max(0, part - gap)} ${len}`}
              strokeDashoffset={-at}
            >
              <title>{`${p.label}: ${p.text}`}</title>
            </circle>
          );
          at += part;
          return seg;
        })}
      </g>
      {c.points.slice(0, SERIES).map((p, i) => (
        <g key={p.key ?? ''} transform={`translate(${H + 24},${18 + i * 17})`}>
          <rect width={10} height={10} rx={2} fill={color(i)} />
          <text x={16} y={9} className="fill-text text-[11px]">
            {`${short(p.label)} · ${p.text}`}
          </text>
        </g>
      ))}
    </>
  );
}

/** A small SVG chart of one series (D-059); no chart library. */
export function Chart({ c, lang }: { c: ChartModel; lang: Lang }) {
  const id = useId();
  if (!c.points.length)
    return <p className="py-6 text-center text-sm text-muted">{t('dash.empty', lang)}</p>;
  const summary = c.points.map((p) => `${p.label} ${p.text}`).join(', ');
  return (
    <figure aria-labelledby={id}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label={`${c.label}: ${summary}`}
      >
        {c.chart === 'bar' ? <Bars c={c} /> : c.chart === 'line' ? <Line c={c} /> : <Donut c={c} />}
      </svg>
      <figcaption id={id} className="sr-only">
        {c.label}
      </figcaption>
      <DataTable c={c} lang={lang} />
    </figure>
  );
}
