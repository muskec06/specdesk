// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The chart of a report on paper (D-356): the same model as on the screen, drawn with pdfkit.
 * Paper has no pointer to ask, so names and numbers stand where they fit; all are in the table.
 */
import { contrast, parseHex, toHex } from '@specdesk/spec';
import type { Lang } from '../i18n.js';
import { t } from '../i18n-more.js';
import type { Axis, ChartModel, ChartPoint } from '../model/dashboard-models.js';
import { SHADES, stepOf } from '../model/heat.js';
import { fitLine } from './fit-line.js';

export interface ChartInk {
  accent: string;
  text: string;
  muted: string;
  line: string;
  /** Of the parts of a donut, in their order. */
  series: readonly string[];
}

/** The height it takes at this width, and how it is drawn with its corner at 0, 0. */
export interface ChartDrawing {
  height: number;
  draw: () => void;
}

const SMALL = 7.5;
/** Height of a chart with bars, a line or dots. */
const H = 170;
const PAD = { top: 16, bottom: 20 };

/** A color thinned with white, for paper. */
export function tint(hex: string, share: number): string {
  const [r, g, b] = parseHex(hex)!;
  const mix = (x: number) => x * share + 1 - share;
  return toHex([mix(r), mix(g), mix(b)]);
}

export function reportChart(
  doc: PDFKit.PDFDocument,
  c: ChartModel,
  w: number,
  ink: ChartInk,
  lang: Lang,
): ChartDrawing | undefined {
  if (!c.points.length) return undefined;
  const wide = (s: string, bold = false) =>
    doc
      .font(bold ? 'bold' : 'body')
      .fontSize(SMALL)
      .widthOfString(s);
  type Say = {
    at?: 'start' | 'middle' | 'end';
    color?: string;
    bold?: boolean;
    /** Cut where it is longer. */
    room?: number;
  };
  /** One line of text whose middle is at `y`. */
  const say = (s: string, x: number, y: number, o: Say = {}) => {
    const text = o.room === undefined ? s : fitLine(s, o.room, (z) => wide(z, o.bold));
    const long = wide(text, o.bold);
    const left = o.at === 'end' ? x - long : o.at === 'middle' ? x - long / 2 : x;
    doc
      .fillColor(o.color ?? ink.text)
      .text(text, left, y - doc.currentLineHeight() / 2, { lineBreak: false });
  };
  const rule = (x1: number, y1: number, x2: number, y2: number, color = ink.line) =>
    doc.moveTo(x1, y1).lineTo(x2, y2).lineWidth(0.6).strokeColor(color).stroke();
  const base = H - PAD.bottom;

  /** The place of a name under its mark, inside the chart. */
  const under = (s: string, x: number, room: number) => {
    const half = Math.min(wide(s), room) / 2;
    say(s, Math.min(Math.max(x, half), w - half), H - 10, {
      at: 'middle',
      color: ink.muted,
      room,
    });
  };
  const axisName = (p: ChartPoint) => p.axis ?? p.label;

  const bars = (): ChartDrawing => ({
    height: H,
    draw: () => {
      const max = Math.max(...c.points.map((p) => p.value), 0) || 1;
      const slot = w / c.points.length;
      const bw = Math.max(2, Math.min(56, slot > 30 ? slot * 0.6 : slot - 1.5));
      const every = Math.ceil(26 / slot);
      const roomy = Math.max(...c.points.map((p) => wide(p.text))) <= slot - 3;
      const top = c.points.findIndex((p) => p.value === max);
      c.points.forEach((p, i) => {
        const h = (Math.max(0, p.value) * (base - PAD.top)) / max;
        const mid = (i + 0.5) * slot;
        if (h > 0) doc.rect(mid - bw / 2, base - h, bw, h).fill(ink.accent);
        if (h > 0 && (roomy || i === top)) {
          const half = wide(p.text) / 2;
          say(p.text, Math.min(Math.max(mid, half), w - half), base - h - 6, { at: 'middle' });
        }
        if (i % every === 0) under(axisName(p), mid, slot * every - 4);
      });
      rule(0, base, w, base);
    },
  });

  const line = (): ChartDrawing => {
    const n = c.points.length;
    const max = Math.max(...c.points.flatMap((p) => [p.value, p.before?.value ?? 0]), 0) || 1;
    const step = n === 1 ? w : (w - 24) / (n - 1);
    const x = (i: number) => (n === 1 ? w / 2 : 12 + i * step);
    const y = (v: number) => base - ((base - PAD.top - 6) * Math.max(0, v)) / max;
    const path = (of: (p: ChartPoint) => number) =>
      c.points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(of(p))}`).join('');
    return {
      height: H + (c.lines ? 14 : 0),
      draw: () => {
        const name = (p: ChartPoint) => (c.lines ? p.axis : undefined) ?? p.label;
        const longest = Math.max(...c.points.map((p) => wide(name(p))));
        const every = Math.max(1, Math.ceil((Math.min(longest, 70) + 6) / step));
        const roomy = !c.lines && Math.max(...c.points.map((p) => wide(p.text))) + 6 <= step;
        rule(0, base, w, base);
        if (n > 1)
          doc
            .path(`${path((p) => p.value)}L${x(n - 1)},${base}L${x(0)},${base}Z`)
            .fill(tint(ink.accent, 0.1));
        if (c.lines)
          doc
            .path(path((p) => p.before?.value ?? 0))
            .lineWidth(1.5)
            .dash(4, { space: 3 })
            .strokeColor(ink.muted)
            .stroke()
            .undash();
        doc
          .path(path((p) => p.value))
          .lineWidth(1.5)
          .strokeColor(ink.accent)
          .stroke();
        c.points.forEach((p, i) => {
          doc.circle(x(i), y(p.value), 2.5).fill(ink.accent);
          if (roomy || i === n - 1 || (i === 0 && !c.lines)) {
            const half = wide(p.text) / 2;
            say(p.text, Math.min(Math.max(x(i), half), w - half), y(p.value) - 9, { at: 'middle' });
          }
          if (i % every === 0) under(name(p), x(i), Math.max(24, step * every - 4));
        });
        if (!c.lines) return;
        let left = 0;
        c.lines.forEach((text, i) => {
          doc
            .moveTo(left, H + 6)
            .lineTo(left + 16, H + 6)
            .lineWidth(1.5)
            .strokeColor(i ? ink.muted : ink.accent);
          if (i) doc.dash(4, { space: 3 }).stroke().undash();
          else doc.stroke();
          say(text, left + 20, H + 6);
          left += 20 + wide(text) + 16;
        });
      },
    };
  };

  const donut = (): ChartDrawing => {
    const shown = c.points.slice(0, ink.series.length).filter((p) => p.value > 0);
    const size = 120;
    const row = 14;
    const height = Math.max(size, shown.length * row) + 8;
    return {
      height,
      draw: () => {
        const total = shown.reduce((a, p) => a + p.value, 0) || 1;
        const thick = size / 8;
        const r = size / 2 - thick / 2;
        const [cx, cy] = [size / 2, height / 2];
        const color = (p: ChartPoint) => ink.series[c.points.indexOf(p)]!;
        const at = (turn: number) =>
          `${cx + r * Math.sin(turn * 2 * Math.PI)},${cy - r * Math.cos(turn * 2 * Math.PI)}`;
        let from = 0;
        for (const p of shown) {
          const to = from + p.value / total;
          // An arc that ends where it began is none.
          if (shown.length === 1) doc.circle(cx, cy, r);
          else doc.path(`M${at(from)}A${r},${r} 0 ${to - from > 0.5 ? 1 : 0} 1 ${at(to)}`);
          doc.lineWidth(thick).strokeColor(color(p)).stroke();
          from = to;
        }
        // White between the parts, so that they are told apart without color.
        if (shown.length > 1) {
          from = 0;
          for (const p of shown) {
            const turn = from * 2 * Math.PI;
            const out = (d: number) => [cx + d * Math.sin(turn), cy - d * Math.cos(turn)] as const;
            doc
              .moveTo(...out(r - thick))
              .lineTo(...out(r + thick))
              .lineWidth(1.5)
              .strokeColor('#ffffff')
              .stroke();
            from += p.value / total;
          }
        }
        if (c.total) say(c.total, cx, cy, { at: 'middle', bold: true, room: size - 3 * thick });
        const x = size + 24;
        const side = Math.max(...shown.map((p) => wide(p.text, true)));
        const names = Math.min(
          w - x - 14 - side - 16,
          Math.max(...shown.map((p) => wide(p.label))),
        );
        shown.forEach((p, i) => {
          const y = cy + (i - (shown.length - 1) / 2) * row;
          doc.rect(x, y - 4, 8, 8).fill(color(p));
          say(p.label, x + 14, y, { room: names });
          say(p.text, x + 14 + names + 16 + side, y, { at: 'end', bold: true });
        });
      },
    };
  };

  const heat = (): ChartDrawing => {
    const of = c.heat!;
    const columns = c.stack!.parts;
    const row = 16;
    const top = 14;
    const end = top + c.points.length * row;
    const shade = (step: number) => tint(ink.accent, 0.3 + (0.7 * step) / (SHADES - 1));
    const inkOn = (bg: string) =>
      contrast('#000000', bg) >= contrast('#ffffff', bg) ? '#000000' : '#ffffff';
    return {
      height: end + 18 + (of.left ? 12 : 0),
      draw: () => {
        const left = Math.min(w * 0.3, Math.max(...c.points.map((p) => wide(axisName(p))))) + 6;
        const cw = (w - left) / columns.length;
        const names = Math.max(...columns.map((x) => wide(x.axis ?? x.label)));
        const every = Math.ceil((Math.min(names, 30) + 4) / cw);
        const numbers =
          Math.max(...c.points.flatMap((p) => p.parts!.map((x) => (x ? wide(x.text) : 0)))) + 4 <=
          cw;
        columns.forEach((x, k) => {
          if (k % every) return;
          const room = cw * every - 3;
          say(x.axis ?? x.label, left + (k + 0.5) * cw, 6, {
            at: 'middle',
            color: ink.muted,
            room,
          });
        });
        c.points.forEach((p, i) => {
          const y = top + i * row;
          say(axisName(p), left - 6, y + row / 2, {
            at: 'end',
            color: ink.muted,
            room: left - 6,
          });
          p.parts!.forEach((v, k) => {
            const x = left + k * cw;
            doc.rect(x + 0.75, y + 0.75, Math.max(0.5, cw - 1.5), row - 1.5);
            if (!v) {
              doc.lineWidth(0.5).strokeColor(ink.line).stroke();
              return;
            }
            const bg = shade(stepOf(v.value, of));
            doc.fill(bg);
            if (numbers) say(v.text, x + cw / 2, y + row / 2, { at: 'middle', color: inkOn(bg) });
          });
        });
        let x = 0;
        const next = (s: string, color: string) => {
          say(s, x, end + 10, { color });
          x += wide(s) + 6;
        };
        next(`${c.measureLabel}  ${of.low}`, ink.muted);
        for (let i = 0; i < SHADES; i++, x += 15) doc.rect(x, end + 6, 13, 8).fill(shade(i));
        x += 4;
        next(of.high, ink.muted);
        if (of.left) say(of.left, 0, end + 22, { color: ink.muted });
      },
    };
  };

  const funnel = (): ChartDrawing => {
    const row = 18;
    const gap = 12;
    const stayed = (p: ChartPoint) =>
      p.stayed
        ? (['open', 'ended'] as const)
            .filter((k) => p.stayed![k].value)
            .map((k) => t(`funnel.${k}`, lang, { n: p.stayed![k].text }))
            .join('   ')
        : '';
    const tall = (p: ChartPoint) => row + (p.share ? gap : 0) + (stayed(p) ? gap : 0) + 2;
    return {
      height: c.points.reduce((a, p) => a + tall(p), 0) + 16,
      draw: () => {
        const max = Math.max(...c.points.map((p) => p.value)) || 1;
        const names = Math.min(w * 0.35, Math.max(...c.points.map((p) => wide(p.label))));
        const side = Math.max(...c.points.map((p) => wide(p.text, true)));
        const left = names + 10;
        const room = w - left - side - 10;
        const mid = left + room / 2;
        let y = 0;
        for (const p of c.points) {
          if (p.share) {
            say(`↓ ${p.share.text}`, mid, y + gap / 2, { at: 'middle', color: ink.muted });
            y += gap;
          }
          say(p.label, 0, y + row / 2, { room: names });
          const long = (room * p.value) / max;
          if (long > 0) doc.rect(mid - long / 2, y + 1, long, row - 2).fill(ink.accent);
          say(p.text, w, y + row / 2, { at: 'end', bold: true });
          y += row;
          if (stayed(p)) {
            say(stayed(p), mid, y + gap / 2, { at: 'middle', color: ink.muted, room });
            y += gap;
          }
          y += 2;
        }
        say(t('funnel.note', lang), 0, y + 8, { color: ink.muted, room: w });
      },
    };
  };

  const scatter = (): ChartDrawing => {
    const s = c.scatter!;
    const [top, foot, tall] = [18, 30, 230];
    return {
      height: tall + (s.more ? 12 : 0),
      draw: () => {
        const left = Math.max(...s.y.ticks.map((k) => wide(k.text))) + 6;
        const right = Math.max(6, wide(s.x.ticks.at(-1)!.text) / 2);
        const low = tall - foot;
        const place = (a: Axis, v: number) => (v - a.from) / (a.to - a.from);
        const x = (v: number) => left + (w - left - right) * place(s.x, v);
        const y = (v: number) => low - (low - top) * place(s.y, v);
        for (const k of s.y.ticks) {
          rule(left, y(k.value), w - right, y(k.value));
          say(k.text, left - 5, y(k.value), { at: 'end', color: ink.muted });
        }
        const between = (w - left - right) / Math.max(1, s.x.ticks.length - 1);
        const every = Math.ceil((Math.max(...s.x.ticks.map((k) => wide(k.text))) + 6) / between);
        s.x.ticks.forEach((k, i) => {
          if (i % every === 0) say(k.text, x(k.value), low + 9, { at: 'middle', color: ink.muted });
        });
        say(`↑ ${s.y.label}`, 0, 5, { bold: true });
        say(`${s.x.label} →`, w, tall - 6, { at: 'end', bold: true });
        for (const p of c.points) {
          doc.circle(x(p.x!.value), y(p.value), 2.8).lineWidth(0.6);
          doc.fillOpacity(0.75).fillAndStroke(ink.accent, '#ffffff').fillOpacity(1);
        }
        if (s.more) say(s.more, 0, tall + 6, { color: ink.muted });
      },
    };
  };

  if (c.chart === 'funnel') return funnel();
  if (c.scatter) return scatter();
  if (c.heat && c.stack) return heat();
  if (c.chart === 'donut') return donut();
  return c.chart === 'line' ? line() : bars();
}
