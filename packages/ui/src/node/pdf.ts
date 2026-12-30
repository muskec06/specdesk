// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * PDF output of print formats (D-113): the same PrintViewModel as the print page, laid out with
 * pdfkit and the DejaVu Sans font (Unicode, so Turkish prints). No browser needed.
 */
import { readFile } from 'node:fs/promises';
import { extname, join, relative, resolve } from 'node:path';
import PDFDocument from 'pdfkit';
import SVGtoPDF from 'svg-to-pdfkit';
import { createOrganisations, DataError, type Db, type PdfRenderer } from '@specdesk/core';
import { modelFor, type SpecModel } from '@specdesk/spec';
import { codeShape, codeSize, type CodeModel } from '../model/codes.js';
import { t } from '../i18n-more.js';
import { labelLayout, labelPaper, type Box } from '../model/label.js';
import type { Lang } from '../i18n.js';
import {
  loadPrintView,
  type PrintItem,
  type PrintTable,
  type PrintViewModel,
} from '../model/print.js';
import { fitLine } from './fit-line.js';
import { breakable, withTexts } from './long-text.js';
import { FONTS } from './fonts.js';
import { createRecordSource } from './record-source.js';
import { printZpl } from './zpl.js';

export type Paper = 'A4' | 'Letter';
export interface PdfLogo {
  data: Buffer;
  type: 'png' | 'jpeg' | 'svg';
}
export interface PdfOptions {
  paper?: Paper;
  logo?: PdfLogo;
  /** Address of the app, for the code of a record; without one it is left out. */
  origin?: string;
  /** The first free place on a sheet of labels, from 1. */
  first?: number;
  /** Creation date written into the file (tests pin it). */
  now?: Date;
}

export const MARGIN = 42; // about 15 mm
export const INK = '#111111';
export const MUTED = '#555555';
const RULE = '#bbbbbb';
const PAD = 4; // vertical cell padding
const HPAD = 6; // horizontal cell padding

/** The company logo from the app's `assets/` folder; undefined for other types or a bad path. */
export async function readLogo(
  dir: string,
  path: string | undefined,
): Promise<PdfLogo | undefined> {
  if (!path) return undefined;
  const root = resolve(dir, 'assets');
  const file = resolve(dir, path);
  if (relative(root, file).startsWith('..')) return undefined;
  const ext = extname(file).toLowerCase();
  const type =
    ext === '.png'
      ? 'png'
      : ext === '.jpg' || ext === '.jpeg'
        ? 'jpeg'
        : ext === '.svg'
          ? 'svg'
          : undefined;
  if (!type) return undefined;
  try {
    return { data: await readFile(file), type };
  } catch {
    return undefined;
  }
}

/** The logo the organisation uploaded, else the one of the app. */
export async function companyLogo(
  db: Db,
  dir: string,
  tenantId: string,
  company: PrintViewModel['company'],
): Promise<PdfLogo | undefined> {
  const own = company?.ownLogo ? await createOrganisations(db).logo(tenantId) : undefined;
  if (own) return { data: own.data, type: own.type === 'image/png' ? 'png' : 'jpeg' };
  return readLogo(dir, company?.logo);
}

/** Width and height of an SVG from its attributes or viewBox. */
function svgSize(svg: string): [number, number] {
  const num = (name: string) => Number(new RegExp(`\\s${name}="([\\d.]+)`).exec(svg)?.[1]);
  const w = num('width');
  const h = num('height');
  if (w > 0 && h > 0) return [w, h];
  const vb = /viewBox="[\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)"/.exec(svg);
  return vb ? [Number(vb[1]), Number(vb[2])] : [100, 30];
}

const MM = 72 / 25.4;

/** The print document of one record or of several, each on a page or label of its own, as PDF bytes. */
export async function printPdf(
  vms: PrintViewModel | readonly PrintViewModel[],
  o: PdfOptions = {},
): Promise<Buffer> {
  const all = 'kind' in vms ? [vms] : vms;
  const head = all[0]!;
  const label = head.label && labelPaper(head.label, o.paper ?? 'A4');
  const doc = new PDFDocument({
    size: label ? [label.page.width * MM, label.page.height * MM] : (o.paper ?? 'A4'),
    margin: label ? 0 : MARGIN,
    bufferPages: true,
    info: {
      Title: all.length > 1 ? head.title : `${head.title} ${head.recordName}`,
      Producer: 'specdesk',
      Creator: 'specdesk',
      CreationDate: o.now ?? new Date(),
    },
  });
  const done = collect(doc);
  const breathe = breather();
  if (label) await drawLabels(doc, all, label.places, o, breathe);
  else
    for (const [i, vm] of all.entries()) {
      if (i) doc.addPage();
      await drawPages(doc, vm, o, breathe);
    }
  doc.end();
  return done;
}

/** The bytes of a document once it has ended; its fonts are registered. */
export function collect(doc: PDFKit.PDFDocument): Promise<Buffer> {
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  doc.registerFont('body', join(FONTS, 'DejaVuSans.ttf'));
  doc.registerFont('bold', join(FONTS, 'DejaVuSans-Bold.ttf'));
  return new Promise<Buffer>((ok, fail) => {
    doc.on('end', () => ok(Buffer.concat(chunks)));
    doc.on('error', fail);
  });
}

/** Drawing is work without a pause: lets the other requests of the server through now and then. */
export function breather(): () => Promise<void> {
  let last = performance.now();
  return async () => {
    if (performance.now() - last < 20) return;
    await new Promise((r) => setImmediate(r));
    last = performance.now();
  };
}

/** A label on each place, from the first free one; a sheet that is full is followed by another. */
async function drawLabels(
  doc: PDFKit.PDFDocument,
  vms: readonly PrintViewModel[],
  places: readonly Box[],
  o: PdfOptions,
  breathe: () => Promise<void>,
): Promise<void> {
  for (const [i, vm] of vms.entries()) {
    await breathe();
    const n = i + (o.first ?? 1) - 1;
    if (i && n % places.length === 0) doc.addPage();
    const at = places[n % places.length]!;
    const l = labelLayout(vm, at, o.origin);
    doc.save().scale(MM).translate(at.x, at.y).rect(0, 0, at.width, at.height).clip();
    if (l.code) {
      const { x, y, width, height, shape } = l.code;
      doc
        .save()
        .translate(x, y)
        .scale(width / shape.width, height / shape.height)
        .path(shape.path)
        .fill('#000000')
        .restore();
    }
    l.lines.forEach((t, k) => {
      doc
        .font(t.bold ? 'bold' : 'body')
        .fontSize(l.font / MM)
        .fillColor(INK)
        .text(
          fitLine(t.text, l.text.width, (s) => doc.widthOfString(s)),
          l.text.x,
          l.text.y + k * l.line,
          { lineBreak: false },
        );
    });
    doc.restore();
  }
}

/** Name and address of the company on the left, its logo on the right, a line below. */
export function drawCompany(
  doc: PDFKit.PDFDocument,
  company: { name: string; address?: string },
  logo?: PdfLogo,
): void {
  const left = MARGIN;
  const right = doc.page.width - MARGIN;
  const width = right - left;
  const font = (name: 'body' | 'bold', size: number, color = INK) =>
    doc.font(name).fontSize(size).fillColor(color);
  const top = doc.y;
  font('bold', 12).text(company.name, left, top, { width: width * 0.6 });
  if (company.address) font('body', 9, MUTED).text(company.address, { width: width * 0.6 });
  let logoBottom = top;
  if (logo) {
    const boxW = 160;
    const boxH = 30;
    if (logo.type === 'svg') {
      const svg = logo.data.toString('utf8');
      const [w, h] = svgSize(svg);
      const scale = Math.min(boxW / w, boxH / h);
      SVGtoPDF(doc, svg, right - w * scale, top, {
        width: w * scale,
        height: h * scale,
        fontCallback: () => 'body',
      });
      logoBottom = top + h * scale;
    } else {
      // A picture that cannot be drawn must not keep the document from being printed.
      try {
        doc.image(logo.data, right - boxW, top, { fit: [boxW, boxH], align: 'right' });
        logoBottom = top + boxH;
      } catch {
        doc.x = left;
      }
    }
  }
  doc.y = Math.max(doc.y, logoBottom) + 8;
  doc.moveTo(left, doc.y).lineTo(right, doc.y).lineWidth(0.6).strokeColor(RULE).stroke();
  doc.y += 12;
}

/** One record on as many pages as it takes. */
async function drawPages(
  doc: PDFKit.PDFDocument,
  whole: PrintViewModel,
  o: PdfOptions,
  breathe: () => Promise<void>,
): Promise<void> {
  await breathe();
  const vm = withTexts(whole, breakable);
  const start = doc.bufferedPageRange().count - 1;
  doc.x = MARGIN;
  doc.y = MARGIN;
  const left = MARGIN;
  const right = doc.page.width - MARGIN;
  const width = right - left;
  const bottom = () => doc.page.height - MARGIN;
  /** Starts a new page unless `h` more points fit on this one. */
  const ensure = (h: number) => {
    if (doc.y + h > bottom()) doc.addPage();
  };
  const rule = (y: number, color = RULE) =>
    doc.moveTo(left, y).lineTo(right, y).lineWidth(0.6).strokeColor(color).stroke();
  const font = (name: 'body' | 'bold', size: number, color = INK) =>
    doc.font(name).fontSize(size).fillColor(color);

  if (vm.company) drawCompany(doc, vm.company, o.logo);

  /** Draws a code, at most `room` wide; undefined where it cannot be drawn. */
  const code = (c: CodeModel, x: (w: number) => number, y: number, room: number) => {
    const shape = codeShape(c, o.origin);
    if (!shape) return undefined;
    const size = codeSize(c, shape);
    const scale = Math.min(1, room / (size.width * MM)) * MM;
    const [w, h] = [size.width * scale, size.height * scale];
    doc
      .save()
      .translate(x(w), y)
      .scale(w / shape.width)
      .path(shape.path)
      .fill('#000000')
      .restore();
    return { w, h, text: shape.text };
  };

  // Title and subtitle, the code of the record at their right.
  const top = doc.y;
  const drawn = vm.drawn && code(vm.drawn, (w) => right - w, top, width * 0.6);
  const beside = width - (drawn ? drawn.w + 12 : 0);
  font('bold', 16).text(`${vm.title} ${vm.recordName}`, left, top, { width: beside });
  if (vm.subtitle) font('body', 10, MUTED).text(vm.subtitle, { width: beside });
  if (drawn) {
    const end = doc.y;
    font('body', 6).text(drawn.text, right - drawn.w, top + drawn.h + 2, {
      width: drawn.w,
      align: 'center',
    });
    doc.y = Math.max(doc.y, end);
  }
  doc.x = left;
  doc.y += 8;

  // Header fields in one flowing line.
  if (vm.header.length) {
    doc.x = left;
    vm.header.forEach((i, n) => {
      font('body', 9.5, MUTED).text(`${i.label}: `, { continued: true });
      font('body', 9.5).text(`${i.text || '—'}${n < vm.header.length - 1 ? '     ' : ''}`, {
        continued: n < vm.header.length - 1,
      });
    });
    for (const i of vm.header) {
      const shape = i.drawn && codeShape(i.drawn, o.origin);
      if (!shape) continue;
      ensure((codeSize(i.drawn!, shape).height * 72) / 25.4 + 8);
      const y = doc.y + 4;
      doc.y = y + (code(i.drawn!, () => left, y, width)?.h ?? 0);
    }
    doc.y += 10;
  }

  // Sections: label column and wrapping values.
  const pairs = (items: PrintItem[]) => {
    font('body', 9.5);
    const lw = Math.min(
      width * 0.4,
      Math.max(0, ...items.map((i) => doc.widthOfString(i.label))) + 14,
    );
    for (const i of items) {
      font('body', 9.5);
      const lines = Math.max(doc.heightOfString(i.text || '—', { width: width - lw }), 12);
      const shape = i.drawn && codeShape(i.drawn, o.origin);
      const h = lines + (shape ? (codeSize(i.drawn!, shape).height * 72) / 25.4 + 6 : 0);
      ensure(h + 2);
      const y = doc.y;
      font('body', 9.5, MUTED).text(i.label, left, y, { width: lw - 6 });
      font('body', 9.5).text(i.text || '—', left + lw, y, { width: width - lw });
      if (shape) code(i.drawn!, () => left + lw, y + lines + 2, width - lw);
      doc.y = y + h + 2;
    }
  };
  for (const s of vm.sections) {
    if (s.label) {
      ensure(30);
      font('bold', 10.5).text(s.label, left, doc.y, { width });
      doc.y += 2;
    }
    pairs(s.items);
    doc.y += 8;
  }

  // Child tables: column widths from content, header repeated on every page.
  const drawTable = async (tb: PrintTable) => {
    ensure(50);
    font('bold', 10.5).text(tb.label, left, doc.y, { width });
    doc.y += 2;
    font('bold', 9);
    const natural = tb.columns.map((c, ci) => {
      let w = doc.widthOfString(c.label);
      font('body', 9);
      for (const r of tb.rows) {
        // No column is wider than 220 points: the beginning of a text says enough.
        w = Math.max(w, doc.widthOfString((r[ci] ?? '').slice(0, 200)));
      }
      font('bold', 9);
      return Math.ceil(Math.min(w, 220)) + 2 * HPAD + 1;
    });
    const sum = natural.reduce((a, b) => a + b, 0);
    let widths = natural;
    if (sum > width) widths = natural.map((w) => (w * width) / sum);
    else {
      const grow = Math.max(
        0,
        tb.columns.findIndex((c) => c.align === 'left'),
      );
      widths = natural.map((w, i) => (i === grow ? w + width - sum : w));
    }
    const xs = widths.map((_, i) => left + widths.slice(0, i).reduce((a, b) => a + b, 0));
    const row = (cells: string[], bold: boolean) => {
      font(bold ? 'bold' : 'body', 9);
      const h =
        Math.max(
          ...cells.map((c, i) => doc.heightOfString(c || ' ', { width: widths[i]! - 2 * HPAD })),
        ) +
        2 * PAD;
      return {
        h,
        draw: (y: number) => {
          cells.forEach((c, i) =>
            font(bold ? 'bold' : 'body', 9).text(c, xs[i]! + HPAD, y + PAD, {
              width: widths[i]! - 2 * HPAD,
              align: tb.columns[i]!.align,
              lineBreak: true,
            }),
          );
          rule(y + h, bold ? '#777777' : '#dddddd');
        },
      };
    };
    const head = row(
      tb.columns.map((c) => c.label),
      true,
    );
    const header = () => {
      const y = doc.y;
      head.draw(y);
      doc.y = y + head.h;
    };
    ensure(head.h * 2);
    header();
    for (const r of tb.rows) {
      await breathe();
      const line = row(r, false);
      if (doc.y + line.h > bottom()) {
        doc.addPage();
        header();
      }
      const y = doc.y;
      line.draw(y);
      doc.y = y + line.h;
    }
    doc.x = left;
    doc.y += 10;
  };
  for (const tb of vm.tables) await drawTable(tb);

  // Totals: a right-aligned block kept on one page.
  if (vm.totals.length) {
    font('body', 10);
    const lw = Math.max(...vm.totals.map((i) => doc.widthOfString(i.label))) + 16;
    font('bold', 10);
    const vw = Math.max(...vm.totals.map((i) => doc.widthOfString(i.text || '—'))) + 4;
    ensure(vm.totals.length * 15 + 4);
    for (const i of vm.totals) {
      const y = doc.y;
      font('body', 10, MUTED).text(i.label, right - vw - lw, y, { width: lw });
      font('bold', 10).text(i.text || '—', right - vw, y, { width: vw, align: 'right' });
      doc.y = y + 15;
    }
    doc.y += 8;
  }

  if (vm.footer) {
    font('body', 9);
    ensure(doc.heightOfString(vm.footer, { width }) + 14);
    rule(doc.y);
    doc.y += 8;
    font('body', 9, MUTED).text(vm.footer, left, doc.y, { width });
  }

  /** The word corner to corner, over the page so that no picture hides it, thin enough to read through. */
  const mark = (word: string) => {
    const { width: w, height: h } = doc.page;
    font('bold', 100);
    const size = Math.min(170, (100 * Math.hypot(w, h) * 0.62) / doc.widthOfString(word));
    font('bold', size, '#000000');
    // Not heightOfString: it would break the word, wider than the text, into lines.
    const tall = doc.currentLineHeight();
    doc
      .save()
      .rotate((-Math.atan2(h, w) * 180) / Math.PI, { origin: [w / 2, h / 2] })
      .fillOpacity(0.1)
      .text(word, w / 2 - doc.widthOfString(word) / 2, h / 2 - tall / 2, { lineBreak: false })
      .restore();
  };

  // Page numbers and the record name in the bottom margin of every page.
  const range = doc.bufferedPageRange();
  for (let p = start; p < range.count; p++) {
    doc.switchToPage(p);
    doc.page.margins.bottom = 0;
    if (vm.draft) mark(t('print.draft', vm.lang));
    drawFoot(doc, vm.recordName, [p - start + 1, range.count - start], vm.lang, vm.company?.foot);
  }
}

/** What it is and the page number in the bottom margin, with what the company wants there. */
export function drawFoot(
  doc: PDFKit.PDFDocument,
  name: string,
  [n, total]: [number, number],
  lang: Lang,
  foot: string[] = [],
): void {
  const width = doc.page.width - 2 * MARGIN;
  const y = doc.page.height - MARGIN + 14;
  if (foot.length)
    doc
      .font('body')
      .fontSize(7)
      .fillColor(MUTED)
      .text(foot.join('  ·  '), MARGIN, y + 13, {
        width,
        height: 9,
        align: 'center',
        ellipsis: true,
      });
  doc.font('body').fontSize(8).fillColor(MUTED);
  const page = t('print.page', lang, { n, total });
  const side = doc.widthOfString(page);
  doc.text(
    fitLine(name, width - side - 12, (x) => doc.widthOfString(x)),
    MARGIN,
    y,
    {
      lineBreak: false,
    },
  );
  doc.text(page, MARGIN + width - side, y, { lineBreak: false });
}

/** Number of pages in a PDF made by printPdf (tests, CLI summary). */
export function pdfPageCount(pdf: Buffer): number {
  return pdf.toString('latin1').match(/\/Type \/Page\b/g)?.length ?? 0;
}

/**
 * The PDF renderer the server and hooks call (D-114): the record through a data source on
 * `db` (inside a hook: the write transaction), the print view model, then printPdf.
 */
export function createPdfRenderer(
  model: SpecModel,
  dir: string,
  /** PUBLIC_URL, else the address the PDF was asked at. */
  publicUrl?: string,
): PdfRenderer {
  const draw: PdfRenderer = async (db, ctx, object, id, o) => {
    const source = createRecordSource(db, model, ctx);
    const lang: Lang = o.lang === 'tr' ? 'tr' : 'en';
    const seen = modelFor(model, ctx.roles);
    const vms: PrintViewModel[] = [];
    let rows = 0;
    for (const one of typeof id === 'string' ? [id] : id) {
      const vm = await loadPrintView(source, seen, object, one, o.view, {
        lang,
        roles: ctx.roles ?? model.app.roles,
        userId: ctx.userId ?? '',
      });
      if (!vm) return undefined;
      rows += vm.tables.reduce((n, x) => n + x.rows.length, 0);
      if (vms.length && rows > PDF_ROWS)
        throw new DataError(object, 'DA022', `more than ${PDF_ROWS} table rows for one PDF`, {
          hint: 'choose fewer records',
        });
      vms.push(vm);
    }
    const vm = vms[0];
    if (!vm) return undefined;
    const logo = await companyLogo(db, dir, ctx.tenantId, vm.company);
    const origin = publicUrl ?? o.origin;
    if (o.zpl) return printZpl(vms, o.zpl, origin);
    return printPdf(vms, {
      paper: o.paper,
      ...(o.first ? { first: o.first } : {}),
      ...(logo ? { logo } : {}),
      ...(origin ? { origin } : {}),
    });
  };
  // Many records are drawn one request after another: each can fill hundreds of megabytes.
  let turn: Promise<unknown> = Promise.resolve();
  return (db, ctx, object, id, o) => {
    if (typeof id === 'string') return draw(db, ctx, object, id, o);
    const mine = turn.then(() => draw(db, ctx, object, id, o));
    turn = mine.catch(() => undefined);
    return mine;
  };
}

/** The rows of all records of one PDF; about 400 pages. */
const PDF_ROWS = 20_000;
