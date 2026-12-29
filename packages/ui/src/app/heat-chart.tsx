// SPDX-License-Identifier: AGPL-3.0-or-later
/** Two groups as rows and columns, more of the accent where there is more (faz-32/06a, D-320). */
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { type Lang } from '../i18n.js';
import { t as more } from '../i18n-more.js';
import type { ChartModel } from '../model/dashboard.js';
import { fit, useWidth } from './charts.js';
import { PartsTable } from './stack-chart.js';

const SHADES = 5;
/**
 * One hue away from the surface, in even steps of lightness: the palest stands 2:1 on the surface
 * in both themes (`--sd-heat-from`), the last is the accent.
 */
const shade = (step: number) =>
  `color-mix(in oklab, var(--sd-accent) calc(var(--sd-heat-from) + (100% - var(--sd-heat-from)) * ${step / (SHADES - 1)}), var(--sd-surface))`;
/** Black or white, whichever is read better on a shade of any accent; browsers without it keep the text color. */
const ink = (step: number) =>
  `color(from ${shade(step)} srgb-linear ${Array(3).fill(`clamp(0, (0.18 - (0.2126 * r + 0.7152 * g + 0.0722 * b)) * 1000, 1)`).join(' ')})`;

/** Which shade a value has: the lowest value has the first, the highest the last. */
export function stepOf(value: number, heat: NonNullable<ChartModel['heat']>): number {
  const span = heat.to - heat.from;
  if (span <= 0) return value ? SHADES - 1 : 0;
  return Math.max(0, Math.ceil(((value - heat.from) / span) * SHADES) - 1);
}

const ROW = 24;
const HEAD = 18;

export function HeatChart({ c, id, lang }: { c: ChartModel; id: string; lang: Lang }) {
  const [ref, w] = useWidth();
  const go = useNavigate();
  const [at, setAt] = useState<[row: number, column: number]>();
  const heat = c.heat!;
  const columns = c.stack!.parts;
  const name = (x: { axis?: string; label: string }) => x.axis ?? x.label;
  const longest = Math.max(...c.points.map((p) => name(p).length));
  const chars = Math.min(longest, Math.floor((w * 0.3) / 6));
  const left = chars * 6 + 8;
  const cw = (w - left) / columns.length;
  const h = HEAD + c.points.length * ROW;
  const digits = Math.max(1, ...c.points.flatMap((p) => p.parts!.map((x) => x?.text.length ?? 0)));
  const numbers = digits * 6 + 4 <= cw;
  // Names of columns that do not fit stand over every second, third … one.
  const wide = Math.max(...columns.map((x) => name(x).length));
  const every = cw >= Math.min(wide, 6) * 6 + 2 ? 1 : Math.ceil((Math.min(wide, 6) * 6 + 6) / cw);
  const cell = (r: number, k: number) => c.points[r]!.parts![k];
  const seen = at && c.points[at[0]] && columns[at[1]] ? at : undefined;
  const peak = c.points
    .flatMap((p) => p.parts!.map((x, k) => ({ p, x, k })))
    .reduce<{ text: string; value: number } | undefined>(
      (best, { p, x, k }) =>
        x && (!best || x.value > best.value)
          ? { value: x.value, text: `${p.label}, ${columns[k]!.label} ${x.text}` }
          : best,
      undefined,
    );
  return (
    <figure aria-labelledby={id}>
      <div
        ref={ref}
        className="relative"
        onPointerLeave={(e) => {
          // A lifted finger leaves too; what it touched stays named.
          if (e.pointerType !== 'touch') setAt(undefined);
        }}
      >
        <svg
          viewBox={`0 0 ${w} ${h}`}
          width={w}
          height={h}
          className="block w-full shrink-0"
          role="img"
          aria-label={`${c.label}${peak ? `: ${more('heat.most', lang)} ${peak.text}` : ''}`}
        >
          {columns.map((x, k) =>
            k % every ? null : (
              <text
                key={x.id}
                x={left + (k + 0.5) * cw}
                y={HEAD - 6}
                textAnchor="middle"
                className="fill-muted text-[10px]"
              >
                {fit(name(x), Math.max(2, Math.floor((cw * every) / 6)))}
              </text>
            ),
          )}
          {c.points.map((p, r) => (
            <g key={p.key ?? ''}>
              <text
                x={left - 6}
                y={HEAD + (r + 0.5) * ROW}
                textAnchor="end"
                dominantBaseline="central"
                className="fill-muted text-[10px]"
              >
                {fit(name(p), chars)}
              </text>
              {columns.map((x, k) => {
                const v = cell(r, k);
                const step = v && stepOf(v.value, heat);
                const box = { x: left + k * cw + 1, y: HEAD + r * ROW + 1 };
                const size = { width: Math.max(1, cw - 2), height: ROW - 2, rx: 2 };
                return (
                  <g
                    key={x.id}
                    style={{ cursor: v?.href ? 'pointer' : undefined }}
                    onPointerEnter={(e) => {
                      if (e.pointerType !== 'touch') setAt([r, k]);
                    }}
                    onClick={(e) => {
                      const { pointerType } = e.nativeEvent as globalThis.PointerEvent;
                      // The first touch says what the cell has, the second opens it.
                      const known = pointerType !== 'touch' || (at?.[0] === r && at[1] === k);
                      if (v?.href && known) void go(v.href);
                      else setAt([r, k]);
                    }}
                  >
                    {/* The whole place takes the pointer, also between two cells. */}
                    <rect
                      x={left + k * cw}
                      y={HEAD + r * ROW}
                      width={cw}
                      height={ROW}
                      fill="transparent"
                    />
                    {step === undefined ? (
                      // Nothing there: a frame. A zero is a value and has the first shade.
                      <rect
                        {...box}
                        {...size}
                        data-empty=""
                        fill="none"
                        className="stroke-border"
                        strokeWidth={1}
                      />
                    ) : (
                      <rect {...box} {...size} data-step={step} fill={shade(step)} />
                    )}
                    {v && numbers ? (
                      <text
                        x={left + (k + 0.5) * cw}
                        y={HEAD + (r + 0.5) * ROW}
                        textAnchor="middle"
                        dominantBaseline="central"
                        className="fill-text text-[10px] tabular-nums"
                        style={{ fill: ink(step!) }}
                        pointerEvents="none"
                      >
                        {v.text}
                      </text>
                    ) : null}
                    {seen?.[0] === r && seen[1] === k ? (
                      <rect
                        {...box}
                        {...size}
                        fill="none"
                        className="stroke-text"
                        strokeWidth={2}
                        pointerEvents="none"
                      />
                    ) : null}
                  </g>
                );
              })}
            </g>
          ))}
        </svg>
        {seen ? (
          <div
            aria-hidden="true"
            className="sd-fade-in pointer-events-none absolute z-10 rounded-sd-sm bg-text px-2 py-1 text-xs whitespace-nowrap text-bg tabular-nums shadow-lg"
            style={{
              left: Math.min(Math.max(left + (seen[1] + 0.5) * cw, 80), w - 80),
              top: HEAD + seen[0] * ROW - 4,
              transform: 'translate(-50%, -100%)',
            }}
          >
            {`${c.points[seen[0]]!.label}, ${columns[seen[1]]!.label}: ${cell(...seen)?.text ?? '—'}`}
          </div>
        ) : null}
      </div>
      <figcaption id={id} className="sr-only">
        {c.label}
      </figcaption>
      <p
        aria-hidden="true"
        className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted tabular-nums"
      >
        <span className="mr-1">{c.measureLabel}</span>
        {heat.low}
        <span className="flex gap-0.5">
          {Array.from({ length: SHADES }, (_, i) => (
            <svg key={i} width="18" height="10">
              <rect width="18" height="10" rx="2" fill={shade(i)} />
            </svg>
          ))}
        </span>
        {heat.high}
        <svg width="18" height="10" className="ml-3">
          <rect
            x="0.5"
            y="0.5"
            width="17"
            height="9"
            rx="2"
            fill="none"
            className="stroke-border"
          />
        </svg>
        {more('heat.none', lang)}
      </p>
      {heat.left ? <p className="mt-1 text-xs text-muted">{heat.left}</p> : null}
      <PartsTable c={c} lang={lang} />
    </figure>
  );
}
