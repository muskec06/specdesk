// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A report on paper (D-356): the same ReportViewModel as the screen, laid out with pdfkit.
 * It stands upright where its columns fit, else across the page, else in parts that each repeat
 * the first columns. No number is cut or wrapped.
 */
import PDFDocument from 'pdfkit';
import { MARK_SIGNS, themeTokens, type SpecModel } from '@specdesk/spec';
import type { Lang } from '../i18n.js';
import { label } from '../i18n.js';
import { t } from '../i18n-more.js';
import { parseFilters } from '../model/filters.js';
import { filterTargets, filterText } from '../model/filter-text.js';
import { formatValue } from '../model/format.js';
import type { Mark } from '../model/marks.js';
import { companyOf, footText, type PrintViewModel } from '../model/print.js';
import type { ReportViewModel } from '../model/report.js';
import type { DataSource } from '../model/source.js';
import { fieldOf, fmtOf, loadTitles, objectDef, type ViewOptions } from '../model/views.js';
import {
  INK,
  MARGIN,
  MUTED,
  breather,
  collect,
  drawCompany,
  drawFoot,
  type Paper,
  type PdfLogo,
} from './pdf.js';
import { breakable, cutText, withTexts } from './long-text.js';
import { reportChart } from './report-chart.js';

/** A report with what a paper says beside its numbers. */
export interface ReportPaper {
  vm: ReportViewModel;
  lang: Lang;
  /** What it is a report of. */
  subject: string;
  /** Its filters in words: those of the view and those of the reader. */
  filters: string[];
  /** When it was made, on the app's clock. */
  made: string;
  company?: NonNullable<PrintViewModel['company']>;
  /** Below the table. */
  footer?: string;
  /** Accent of the app on white. */
  accent: string;
}

/** The paper of a report that is loaded. */
export async function reportPaper(
  source: DataSource,
  model: SpecModel,
  vm: ReportViewModel,
  o: ViewOptions,
): Promise<ReportPaper> {
  const def = objectDef(model, vm.object);
  const filters = parseFilters(vm.filter);
  const names = await loadTitles(source, model, filterTargets(model, def, filters, o.lang));
  const fmt = fmtOf(model, o, names);
  const org = await source.organisation?.();
  const company = companyOf(model, org, o.lang);
  const now = (o.now ?? new Date()).toISOString();
  return {
    vm,
    lang: o.lang,
    subject: label(def.label, o.lang),
    filters: filters.map((f) =>
      filterText(model, def, f, names, { lang: o.lang, timeZone: fmt.timeZone }),
    ),
    made: formatValue(fieldOf(def, 'created_at', o.lang), now, fmt),
    accent: themeTokens(model.app.theme ?? {}).light['--sd-accent']!,
    ...(company ? { company } : {}),
    ...(vm.footer ? { footer: footText(vm.footer, model, org, o.lang) } : {}),
  };
}

// The light tokens of the screen (tokens.css): paper is white whatever the theme.
const TONES = {
  danger: { ink: '#c92a2a', soft: '#fdecec' },
  warning: { ink: '#8f4a00', soft: '#fdf0dc' },
  success: { ink: '#1f7332', soft: '#e4f4e8' },
};
const SERIES = [
  '#257de0',
  '#f47230',
  '#00b894',
  '#f2a600',
  '#ee7fac',
  '#008a17',
  '#6a4ce2',
  '#ec4647',
];
const LINE = '#d5d8de';
const STRONG = '#777777';
const SOFT = '#f3f4f7';
const HPAD = 5;
const VPAD = 3.5;
/** Room for a name written by hand, above its line. */
const HAND = 44;
/** Room for the bar of a mark below its number. */
const BAR = 4;
/** A name is wrapped rather than given more than this. */
const NAME = { most: 190, least: 70 };
/** Words of a heading over numbers may wrap to this. */
const HEAD = 72;

/** One table on the page: which columns of numbers it shows, and how wide all are. */
interface Part {
  /** Indexes into the columns of the report. */
  columns: number[];
  widths: number[];
}
interface Layout {
  layout: 'portrait' | 'landscape';
  size: number;
  parts: Part[];
}

interface Cell {
  text: string;
  /** How many columns it takes. */
  span?: number;
  bold?: boolean;
  mark?: Mark | undefined;
}

const cellText = (c: Cell) => (c.mark?.tone ? `${MARK_SIGNS[c.mark.tone]} ${c.text}` : c.text);

/** The narrowest layout that shows every number, tried from the largest letters down. */
function fitTable(doc: PDFKit.PDFDocument, vm: ReportViewModel, paper: Paper): Layout {
  const [short, long] = paper === 'Letter' ? [612, 792] : [595.28, 841.89];
  const g = vm.groups;
  const per = vm.cross?.measures.length ?? 1;
  const measure = (size: number) => {
    const wide = (s: string, bold = false) =>
      doc
        .font(bold ? 'bold' : 'body')
        .fontSize(size)
        .widthOfString(s);
    const words = (s: string) => Math.max(0, ...s.split(/\s+/).map((x) => wide(x, true)));
    return vm.columns.map((c, i) => {
      const head = vm.cross && per > 1 && i >= g ? vm.cross.measures[(i - g) % per]! : c.label;
      const texts = [
        ...vm.rows.map((r) => ({
          text: cellText({ text: r.cells[i] ?? '', mark: r.marks?.[i - g] }),
          bold: false,
        })),
        ...(i >= g
          ? [
              ...(vm.sections ?? []).map((s) => ({ text: s.subtotal[i - g] ?? '', bold: true })),
              { text: vm.totals?.[i - g] ?? '', bold: true },
            ]
          : []),
      ];
      const cells = Math.max(0, ...texts.map((x) => wide(x.text, x.bold)));
      const all = Math.max(cells, wide(head, true));
      const pad = 2 * HPAD + 1;
      return i < g
        ? { natural: Math.min(all, NAME.most) + pad, least: Math.min(all, NAME.least) + pad }
        : { natural: Math.max(cells, words(head), Math.min(all, HEAD)) + pad, least: 0 };
    });
  };
  const add = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const spread = (widths: number[], width: number) => {
    const more = (width - add(widths)) / widths.length;
    return widths.map((w) => w + more);
  };
  const tries = [
    ['portrait', 9],
    ['portrait', 8],
    ['landscape', 9],
    ['landscape', 8],
    ['landscape', 7],
  ] as const;
  for (const [layout, size] of tries) {
    const width = (layout === 'portrait' ? short : long) - 2 * MARGIN;
    const cols = measure(size);
    const numbers = add(cols.slice(g).map((c) => c.natural));
    const names = cols.slice(0, g);
    const most = add(names.map((c) => c.natural));
    // Names may wrap a little to stay upright, not down to a word a line.
    const least = add(names.map((c) => Math.max(c.least, c.natural * 0.6)));
    if (numbers + least > width) continue;
    const share = most ? Math.min(1, (width - numbers) / most) : 1;
    const widths = cols.map((c, i) => (i < g ? c.natural * share : c.natural));
    const columns = vm.columns.map((_, i) => i);
    return { layout, size, parts: [{ columns, widths: spread(widths, width) }] };
  }
  // Too wide for any page: the first columns stand in every part.
  const size = 8;
  const width = long - 2 * MARGIN;
  const cols = measure(size);
  const lead = cols
    .slice(0, g)
    .map((c) => Math.min(c.natural, Math.max(c.least, (width * 0.35) / g)));
  const room = width - add(lead);
  const units = Array.from({ length: Math.ceil((cols.length - g) / per) }, (_, i) =>
    cols.map((_, k) => k).slice(g + i * per, g + (i + 1) * per),
  );
  const of = (ks: number[]) => add(ks.map((k) => cols[k]!.natural));
  // The measures of one month stay together where they fit.
  const pieces = units.flatMap((u) => (of(u) > room ? u.map((k) => [k]) : [u]));
  const parts: number[][] = [];
  for (const p of pieces) {
    const last = parts.at(-1);
    if (last && of([...last, ...p]) <= room) last.push(...p);
    else parts.push([...p]);
  }
  return {
    layout: 'landscape',
    size,
    parts: parts.map((ks) => ({
      columns: [...lead.keys(), ...ks],
      widths: [...lead, ...ks.map((k) => cols[k]!.natural)],
    })),
  };
}

export async function reportPdf(
  whole: ReportPaper,
  o: { paper?: Paper; logo?: PdfLogo; now?: Date } = {},
): Promise<Buffer> {
  const p = withTexts(whole, cutText);
  const { vm, lang } = p;
  const paper = o.paper ?? 'A4';
  const doc = new PDFDocument({
    autoFirstPage: false,
    bufferPages: true,
    lang,
    displayTitle: true,
    info: {
      Title: vm.title,
      Subject: p.subject,
      Producer: 'specdesk',
      Creator: 'specdesk',
      CreationDate: o.now ?? new Date(),
    },
  });
  const done = collect(doc);
  const breathe = breather();
  const { layout, size, parts } = fitTable(doc, vm, paper);
  const page = () => {
    doc.addPage({ size: paper, layout, margin: MARGIN });
    doc.x = MARGIN;
    doc.y = MARGIN;
  };
  page();
  const width = doc.page.width - 2 * MARGIN;
  const bottom = doc.page.height - MARGIN;
  const font = (name: 'body' | 'bold', of: number, color = INK) =>
    doc.font(name).fontSize(of).fillColor(color);
  const says = (text: string, color = MUTED) => {
    font('body', 9);
    if (doc.y + doc.heightOfString(text, { width }) > bottom) page();
    font('body', 9, color).text(text, MARGIN, doc.y, { width });
    doc.y += 2;
  };

  if (p.company) drawCompany(doc, p.company, o.logo);
  font('bold', 16).text(vm.title, MARGIN, doc.y, { width });
  doc.y += 2;
  says([p.subject, t('report.made', lang, { when: p.made })].join(' · '));
  if (p.filters.length) says(`${t('list.filter', lang)}: ${p.filters.join(' · ')}`, INK);
  doc.y += 8;

  const chart =
    vm.chartModel &&
    reportChart(
      doc,
      vm.chartModel,
      width,
      { accent: p.accent, text: INK, muted: MUTED, line: LINE, series: SERIES },
      lang,
    );
  if (chart) {
    // A heat map of many rows is as tall as a page at most.
    const scale = Math.min(1, (bottom - MARGIN) / chart.height);
    if (doc.y + chart.height * scale > bottom) page();
    const y = doc.y;
    doc.save().translate(MARGIN, y).scale(scale);
    chart.draw();
    doc.restore();
    doc.x = MARGIN;
    doc.y = y + chart.height * scale + 14;
  }

  // A whole text, not cut as a name in the table is.
  const footer = whole.footer && breakable(whole.footer);
  const sign = vm.sign ?? [];
  const place = (width + 24) / Math.max(2, sign.length);
  const said = (text: string) => font('body', 9).heightOfString(text, { width }) + 2;
  const cut = vm.truncated ? t('report.truncated', lang, { n: vm.rows.length }) : '';
  const signed = sign.length
    ? HAND +
      6 +
      Math.max(...sign.map((s) => font('body', 9).heightOfString(s, { width: place - 24 })))
    : 0;
  /** All that stands below the table: a name alone on a page is signed for nothing. */
  const below =
    8 +
    (vm.note ? said(vm.note) : 0) +
    (cut ? said(cut) : 0) +
    (footer ? said(footer) + 8 : 0) +
    signed;
  const keep = (footer ?? sign.length) && below < (bottom - MARGIN) / 2 ? below : 0;

  if (!vm.rows.length) says(t('dash.empty', lang));
  else
    for (const [n, part] of parts.entries()) {
      const [from, to] = [part.columns[vm.groups]!, part.columns.at(-1)!].map(
        (k) => k - vm.groups + 1,
      ) as [number, number];
      // The next part goes below when all of it fits there.
      if (n && doc.y + (vm.rows.length + 4) * (size * 1.2 + 2 * VPAD + BAR) > bottom) page();
      if (parts.length > 1)
        says(
          t(from === to ? 'report.partOne' : 'report.part', lang, {
            from,
            to,
            n: vm.columns.length - vm.groups,
          }),
        );
      await drawTable(part, n === parts.length - 1 ? keep : 0);
    }
  if (vm.note) says(vm.note);
  if (cut) says(cut, TONES.warning.ink);
  if (footer) {
    doc.y += 8;
    font('body', 9, MUTED).text(footer, MARGIN, doc.y, { width });
  }
  if (sign.length) {
    if (doc.y + signed > bottom) page();
    const y = doc.y + HAND;
    for (const [i, s] of sign.entries()) {
      const x = MARGIN + i * place;
      doc
        .moveTo(x, y)
        .lineTo(x + place - 24, y)
        .lineWidth(0.7)
        .strokeColor(STRONG)
        .stroke();
      font('body', 9, MUTED).text(s, x, y + 4, { width: place - 24 });
    }
  }

  /** One part of the table, its headings on every page. */
  async function drawTable({ columns, widths }: Part, keep: number): Promise<void> {
    const g = vm.groups;
    const xs = widths.map((_, i) => MARGIN + widths.slice(0, i).reduce((a, b) => a + b, 0));
    const end = xs.at(-1)! + widths.at(-1)!;
    const right = (i: number) => vm.columns[columns[i]!]!.align === 'right';
    const cross = vm.cross;
    const per = cross?.measures.length ?? 1;

    /** A row: how tall it is, and how it is drawn. */
    const row = (
      cells: Cell[],
      look: { fill?: string; line?: string; color?: string; above?: string } = {},
    ) => {
      let at = 0;
      const placed = cells.map((c) => {
        const i = at;
        at += c.span ?? 1;
        const wide = widths.slice(i, at).reduce((a, b) => a + b, 0);
        return { c, i, x: xs[i]!, wide, text: cellText(c) };
      });
      const set = (c: Cell) => font(c.bold ? 'bold' : 'body', size);
      // What stands under a number is a word that may wrap, the number itself never does.
      const h =
        Math.max(
          ...placed.map(({ c, text, wide }) => {
            set(c);
            const lines = doc.heightOfString(text || ' ', { width: wide - 2 * HPAD + 0.5 });
            return lines + (c.mark?.bar ? BAR : 0);
          }),
        ) +
        2 * VPAD;
      const draw = () => {
        const y = doc.y;
        if (look.fill) doc.rect(MARGIN, y + 0.3, end - MARGIN, h - 0.3).fill(look.fill);
        for (const { c, i, x, wide, text } of placed) {
          const align = right(i) ? 'right' : 'left';
          const tone = c.mark?.tone && TONES[c.mark.tone];
          set(c);
          if (tone) {
            const long = doc.widthOfString(text);
            const tall = doc.currentLineHeight();
            doc
              .roundedRect(x + wide - HPAD - long - 3, y + VPAD - 1.5, long + 6, tall + 2, 2)
              .fill(tone.soft);
          }
          doc.fillColor(tone ? tone.ink : (look.color ?? INK));
          doc.text(text, x + HPAD, y + VPAD, { width: wide - 2 * HPAD + 0.5, align });
          if (c.mark?.bar) {
            const long = Math.max(1, c.mark.bar * (wide - 2 * HPAD));
            doc.rect(x + wide - HPAD - long, y + h - VPAD - 1, long, 2.5).fill(p.accent);
          }
        }
        const rule = (at: number, color: string, w = 0.5) =>
          doc.moveTo(MARGIN, at).lineTo(end, at).lineWidth(w).strokeColor(color).stroke();
        if (look.above) rule(y, look.above, 1);
        rule(y + h, look.line ?? LINE);
        doc.x = MARGIN;
        doc.y = y + h;
      };
      return { h, draw };
    };

    const shown = columns.slice(g);
    /** Heads of a group across: each over its measures. */
    const spans = shown.reduce<{ head: number; n: number }[]>((all, k) => {
      const head = Math.floor((k - g) / per);
      if (all.at(-1)?.head === head) all.at(-1)!.n++;
      else all.push({ head, n: 1 });
      return all;
    }, []);
    const headings =
      cross && per > 1
        ? [
            row(
              [
                ...columns.slice(0, g).map(() => ({ text: '' })),
                ...spans.map((s) => ({ text: cross.heads[s.head]!.label, span: s.n, bold: true })),
              ],
              { fill: SOFT, color: MUTED, line: SOFT },
            ),
            row(
              columns.map((k) => ({
                text: k < g ? vm.columns[k]!.label : cross.measures[(k - g) % per]!,
                bold: true,
              })),
              { fill: SOFT, color: MUTED, line: STRONG },
            ),
          ]
        : [
            row(
              columns.map((k) => ({ text: vm.columns[k]!.label, bold: true })),
              { fill: SOFT, color: MUTED, line: STRONG },
            ),
          ];
    const heading = () => headings.forEach((r) => r.draw());
    const tall = headings.reduce((a, r) => a + r.h, 0);

    const line = (i: number, blank: number) => {
      const r = vm.rows[i]!;
      return row(
        columns.map((k) => ({
          text: k < blank ? '' : (r.cells[k] ?? ''),
          mark: k < g ? undefined : r.marks?.[k - g],
        })),
      );
    };
    /** Draws it on this page, or under the headings of the next. */
    const put = (r: ReturnType<typeof row>, goesOn?: ReturnType<typeof row>, last = false) => {
      if (doc.y + r.h + (last ? keep : 0) > bottom) {
        page();
        heading();
        goesOn?.draw();
      }
      r.draw();
    };

    const first = vm.rows.length ? line(vm.sections ? vm.sections[0]!.rows[0]! : 0, 0).h : 0;
    if (doc.y + tall + first + 24 > bottom) page();
    heading();
    const lastRow = vm.sections ? vm.sections.at(-1)!.rows.at(-1) : vm.rows.length - 1;
    if (vm.sections)
      for (const s of vm.sections) {
        const title = (text: string, sums: string[]) =>
          row(
            [
              { text, span: g, bold: true },
              ...shown.map((k) => ({ text: sums[k - g] ?? '', bold: true })),
            ],
            { fill: SOFT },
          );
        const head = title(s.label, s.subtotal);
        const goesOn = title(`${s.label} ${t('list.goesOn', lang)}`, []);
        // A group does not begin on the last line of a page.
        if (doc.y + head.h + line(s.rows[0]!, 1).h > bottom) {
          page();
          heading();
        }
        head.draw();
        for (const i of s.rows) {
          await breathe();
          put(line(i, 1), goesOn, !vm.totals && i === lastRow);
        }
      }
    else
      for (const i of vm.rows.keys()) {
        await breathe();
        put(line(i, 0), undefined, !vm.totals && i === lastRow);
      }
    if (vm.totals)
      put(
        row(
          [
            ...(g ? [{ text: vm.totalLabel, span: g, bold: true }] : []),
            ...shown.map((k) => ({ text: vm.totals![k - g] ?? '', bold: true })),
          ],
          { above: STRONG, line: STRONG },
        ),
        undefined,
        true,
      );
    doc.y += 8;
  }

  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    drawFoot(doc, vm.title, [i + 1, count], lang, p.company?.foot);
  }
  doc.end();
  return done;
}
