// SPDX-License-Identifier: AGPL-3.0-or-later
/** Bars and areas made of parts (faz-31/06a, D-307), or the parts side by side (D-309); a page with such a chart loads this file. */
import { useState } from 'react';
import { Link } from 'react-router';
import { cn } from '../cn.js';
import { t, type Lang } from '../i18n.js';
import type { ChartModel, ChartPoint, StackPart } from '../model/dashboard-models.js';
import {
  FOCUS,
  H,
  PAD,
  PALE,
  fit,
  idOf,
  isPicked,
  roundTop,
  useParts,
  useWidth,
} from './charts.js';
import { partColors, seriesColor } from './colors.js';

/** Colors by meaning when every named part has one, else by the place of the value. */
export function stackColors(parts: readonly StackPart[]): string[] {
  const named = parts.filter((p) => !p.plain);
  const tones = named.every((p) => p.tone) ? partColors(named) : undefined;
  return parts.map((p) =>
    p.plain
      ? `color-mix(in oklab, var(--sd-muted) ${p.plain === 'rest' ? 45 : 75}%, var(--sd-surface))`
      : (tones?.[named.indexOf(p)] ?? seriesColor(p.color ?? 0)),
  );
}

const Swatch = ({ color }: { color: string | undefined }) => (
  <span className="h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ background: color }} />
);

/** What the colors mean. */
export function Key({ c, colors }: { c: ChartModel; colors: readonly string[] }) {
  const parts = c.stack!.parts;
  return (
    <ul aria-label={c.stack!.label} className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {parts.map((p, k) => (
        <li key={p.id} className="flex items-center gap-1.5">
          <Swatch color={colors[k]} />
          {p.label}
        </li>
      ))}
    </ul>
  );
}

/** All parts of one group, from the top down as a column stands. */
export function Says({
  c,
  p: seen,
  colors,
  down,
}: {
  c: ChartModel;
  p: ChartPoint;
  colors: readonly string[];
  /** In the order of the parts. */
  down?: boolean;
}) {
  const rows = c.stack!.parts.flatMap((p, k) =>
    seen.parts?.[k]
      ? [
          <p key={p.id} className="flex items-center gap-1.5">
            <Swatch color={colors[k]} />
            <span className="max-w-40 flex-1 truncate">{p.label}</span>
            <span className="pl-3 tabular-nums">{seen.parts[k].text}</span>
          </p>,
        ]
      : [],
  );
  return (
    <>
      <p className="flex justify-between gap-4 font-semibold">
        {seen.label}
        <span className="tabular-nums">{seen.text}</span>
      </p>
      {down ? rows : rows.reverse()}
    </>
  );
}

export function PartsTable({
  c,
  lang,
  onPick,
}: {
  c: ChartModel;
  lang: Lang;
  onPick?: ((key: string | null) => void) | undefined;
}) {
  const parts = c.stack!.parts;
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer text-muted touch:py-3.5">{t('chart.table', lang)}</summary>
      <div
        className="mt-1 overflow-x-auto"
        role="region"
        aria-label={`${c.label}: ${t('chart.table', lang)}`}
        tabIndex={0}
      >
        <table className="w-full whitespace-nowrap">
          <thead>
            <tr className="text-left text-muted">
              <th className="font-medium">{c.groupLabel}</th>
              {/* The cells of a heat map have no sum: an average has none. */}
              {c.heat ? null : <th className="pl-3 text-right font-medium">{c.measureLabel}</th>}
              {parts.map((p) => (
                <th key={p.id} className="pl-3 text-right font-medium">
                  {p.axis ?? p.label}
                </th>
              ))}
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
                {c.heat ? null : (
                  <td className="pl-3 text-right font-medium tabular-nums">{p.text}</td>
                )}
                {parts.map((part, k) => (
                  <td key={part.id} className="pl-3 text-right tabular-nums">
                    {p.parts?.[k]?.href ? (
                      <Link to={p.parts[k].href} className="sd-tap hover:underline">
                        {p.parts[k].text}
                      </Link>
                    ) : (
                      (p.parts?.[k]?.text ?? '—')
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export function StackChart({
  c,
  id,
  lang,
  onPick,
}: {
  c: ChartModel;
  /** Of the figure's caption. */
  id: string;
  lang: Lang;
  onPick?: ((key: string | null) => void) | undefined;
}) {
  const [ref, w] = useWidth();
  const [at, setAt] = useState<number>();
  const marks = useParts(c, onPick);
  const parts = c.stack!.parts;
  const colors = stackColors(parts);
  const n = c.points.length;
  // What is below zero has no place in a stack; the table has it.
  const tall = (i: number, k: number) => Math.max(0, c.points[i]!.parts?.[k]?.value ?? 0);
  const upTo = (i: number, k: number) => {
    let sum = 0;
    for (let j = 0; j <= k; j++) sum += tall(i, j);
    return sum;
  };
  const last = parts.length - 1;
  const beside = c.stack!.beside;
  const heights = c.points.map((_, i) =>
    beside ? Math.max(...parts.map((_, k) => tall(i, k))) : upTo(i, last),
  );
  const max = Math.max(...heights, 0) || 1;
  const base = H - PAD.bottom;
  const y = (v: number) => base - ((base - PAD.top) * v) / max;
  // An area needs two points; one alone is a bar.
  const area = c.chart === 'line' && n > 1;
  const slot = area ? (w - PAD.left - PAD.right - 24) / (n - 1) : (w - PAD.left - PAD.right) / n;
  const x = (i: number) => (area ? PAD.left + 12 + i * slot : PAD.left + (i + 0.5) * slot);
  const bw = beside
    ? Math.min(parts.length * 32, slot * 0.8)
    : Math.max(4, Math.min(72, slot > 40 ? slot * 0.6 : slot - 2));
  /** Of one bar beside another, with the space after it. */
  const each = bw / parts.length;
  const chars = Math.floor(slot / 6);
  const every = chars >= 4 ? 1 : Math.ceil(24 / slot);
  const roomy = Math.max(...c.points.map((p) => p.text.length)) <= chars;
  const top = heights.indexOf(Math.max(...heights));
  const anchor = (i: number) =>
    area && i === 0 ? 'start' : area && i === n - 1 ? 'end' : 'middle';
  const seen = at === undefined ? undefined : c.points[at];
  return (
    <figure aria-labelledby={id}>
      <div ref={ref} className="relative" onPointerLeave={() => setAt(undefined)}>
        <svg
          viewBox={`0 0 ${w} ${H}`}
          width={w}
          height={H}
          className="block w-full shrink-0"
          role={onPick ? 'group' : 'img'}
          aria-label={
            onPick
              ? c.label
              : `${c.label}: ${c.points.map((p) => `${p.label} ${p.text} (${p.detail})`).join('; ')}`
          }
        >
          {area
            ? parts.map((p, k) => (
                <polygon
                  key={p.id}
                  points={[
                    ...c.points.map((_, i) => `${x(i)},${y(upTo(i, k))}`),
                    ...c.points.map((_, i) => `${x(n - 1 - i)},${y(upTo(n - 1 - i, k - 1))}`),
                  ].join(' ')}
                  fill={colors[k]}
                  opacity={c.picked === undefined ? 1 : PALE}
                  className="stroke-surface"
                  strokeWidth={1.5}
                  strokeLinejoin="round"
                  pointerEvents="none"
                />
              ))
            : null}
          <line x1={PAD.left} x2={w - PAD.right} y1={base} y2={base} className="stroke-border" />
          {c.points.map((p, i) => {
            const topmost = parts.findLastIndex((_, k) => tall(i, k) > 0);
            const chosen = area && c.picked === p.key;
            return (
              <g key={p.key ?? ''}>
                {/* Hit target: the whole column. */}
                <rect
                  x={x(i) - slot / 2}
                  y={PAD.top}
                  width={slot}
                  height={base - PAD.top}
                  fill="transparent"
                  className={FOCUS}
                  {...marks.button(i)}
                  onPointerEnter={() => setAt(i)}
                />
                {area
                  ? null
                  : parts.map((part, k) => {
                      if (beside) {
                        const v = tall(i, k);
                        if (!v) return null;
                        const thin = Math.max(1, each - (each > 6 ? 2 : 1));
                        const left = x(i) - bw / 2 + k * each;
                        const said = p.parts![k]!.text;
                        return (
                          <g key={part.id} opacity={marks.pale(p) ? PALE : 1} pointerEvents="none">
                            <path d={roundTop(left, y(v), thin, base - y(v))} fill={colors[k]} />
                            {said.length * 6 <= each ? (
                              <text
                                x={left + thin / 2}
                                y={y(v) - 4}
                                textAnchor="middle"
                                className="fill-text text-[10px] tabular-nums"
                              >
                                {said}
                              </text>
                            ) : null}
                          </g>
                        );
                      }
                      const from = y(upTo(i, k - 1));
                      // The parts stand 1.5 px apart; the lowest stands on the line.
                      const h = from - y(upTo(i, k)) - (k < topmost ? 1.5 : 0);
                      if (tall(i, k) === 0 || h <= 0) return null;
                      return (
                        <path
                          key={part.id}
                          d={
                            k === topmost
                              ? roundTop(x(i) - bw / 2, from - h, bw, h)
                              : `M${x(i) - bw / 2},${from}v${-h}h${bw}v${h}Z`
                          }
                          fill={colors[k]}
                          opacity={marks.pale(p) ? PALE : 1}
                          pointerEvents="none"
                        />
                      );
                    })}
                {area && (at === i || chosen) ? (
                  <line
                    x1={x(i)}
                    x2={x(i)}
                    y1={chosen ? y(heights[i]!) : PAD.top}
                    y2={base}
                    className={chosen ? 'stroke-text' : 'stroke-muted'}
                    strokeWidth={chosen ? 2 : 1}
                    strokeDasharray={chosen ? undefined : '3 3'}
                    pointerEvents="none"
                  />
                ) : null}
                {!beside && slot >= 28 && heights[i]! > 0 && (roomy || i === top) ? (
                  <text
                    x={x(i)}
                    y={y(heights[i]!) - 4}
                    textAnchor={anchor(i)}
                    // An area that falls runs behind its last number.
                    className="fill-text stroke-surface text-[10px] tabular-nums"
                    strokeWidth={area ? 3 : 0}
                    paintOrder="stroke"
                    pointerEvents="none"
                  >
                    {p.text}
                  </text>
                ) : null}
                {i % every === 0 ? (
                  <text
                    x={x(i)}
                    y={H - 10}
                    textAnchor={anchor(i)}
                    className="fill-muted text-[10px]"
                    pointerEvents="none"
                  >
                    {fit(p.axis ?? p.label, Math.max(4, chars * every))}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
        {seen && at !== undefined ? (
          // Beside its column, so that it hides neither the column nor the pointer.
          <div
            aria-hidden="true"
            className="sd-fade-in pointer-events-none absolute top-0 z-10 rounded-sd-sm border border-border bg-surface px-2 py-1.5 text-xs whitespace-nowrap shadow-lg"
            style={x(at) > w / 2 ? { right: w - x(at) + bw / 2 + 6 } : { left: x(at) + bw / 2 + 6 }}
          >
            <Says c={c} p={seen} colors={colors} />
          </div>
        ) : null}
      </div>
      <figcaption id={id} className="sr-only">
        {c.label}
      </figcaption>
      <Key c={c} colors={colors} />
      <PartsTable c={c} lang={lang} onPick={onPick} />
    </figure>
  );
}
