// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Labels in ZPL II, the language of label printers (D-341): the layout of the PDF in the dots of
 * the printer, which draws text, bars and QR codes itself, so that nothing is scaled. Written from
 * the published language; not tried on a printer.
 */
import { join } from 'node:path';
import { DataError } from '@specdesk/core';
import PDFDocument from 'pdfkit';
import { labelLayout, MODULE, type LabelLayout } from '../model/label.js';
import type { PrintViewModel } from '../model/print.js';
import { code128Values, CODE128_SETS } from '../model/code128.js';
import { textBitmap, type GlyphFont } from './bitmap.js';
import { fitLine } from './fit-line.js';
import { FONTS } from './fonts.js';

export const ZPL_DPI = [203, 300] as const;
export type ZplDpi = (typeof ZPL_DPI)[number];

/** Printers of 203 dpi have 8 dots in a millimetre. */
const DOTS: Record<ZplDpi, number> = { 203: 8, 300: 300 / 25.4 };
/** Letters of the printer's own font 0: Latin with its accents, and the signs of Windows-1252. */
const OWN = /^[\u0020-\u007e\u00a0-\u017f‚„…†‡‰‹›‘’“”•–—€™]*$/;
/** Quiet modules on each side of a code; the printer draws the code without them. */
const QUIET = { qr: 4, code128: 10 };
/** Older printers draw no larger modules. */
const LARGEST = 10;
/** So that 2.96 dots are 3 and not 2. */
const NEARLY = 0.06;

/** What a printer would take for a command, and all that is not ASCII, as bytes of UTF-8. */
const field = (text: string): string =>
  text.replace(/[^ -~]|[_^~]/gu, (c) =>
    [...Buffer.from(c, 'utf8')]
      .map((b) => `_${b.toString(16).toUpperCase().padStart(2, '0')}`)
      .join(''),
  );

/** The bars by their values, so that they are the ones of the PDF; `>` begins a sign in ZPL. */
function barsField(text: string): string {
  let inC = false;
  return code128Values(text)!
    .slice(0, -2) // The printer adds the check and the stop.
    .map((v, i) => {
      if (i === 0) inC = v === CODE128_SETS.startC;
      if (i === 0) return inC ? '>;' : '>:';
      if (inC && v !== CODE128_SETS.toB) return String(v).padStart(2, '0');
      if (inC || v === CODE128_SETS.toC) {
        inC = !inC;
        return inC ? '>5' : '>6';
      }
      const c = String.fromCharCode(v + 32);
      return { '>': '>0', '^': '><', '~': '>=', _: '_5F' }[c] ?? c;
    })
    .join('');
}

/** Characters of one file. */
const MOST = 32 * 1024 * 1024;

/** One label for each record. */
export async function printZpl(
  vms: readonly PrintViewModel[],
  dpi: ZplDpi,
  origin?: string,
): Promise<Buffer> {
  // Measures as the PDF does and has the font open for letters the printer lacks.
  const doc = new PDFDocument({ autoFirstPage: false });
  doc.registerFont('body', join(FONTS, 'DejaVuSans.ttf'));
  doc.registerFont('bold', join(FONTS, 'DejaVuSans-Bold.ttf'));
  const out: string[] = [];
  let size = 0;
  let last = performance.now();
  for (const vm of vms) {
    if (performance.now() - last > 20) {
      await new Promise((r) => setImmediate(r));
      last = performance.now();
    }
    const label = one(doc, vm, dpi, origin);
    size += label.length;
    // Letters the printer lacks are pictures: on large labels a file for many is too much.
    if (size > MOST)
      throw new DataError(vm.object, 'DA022', `more than ${MOST / 1024 / 1024} MB for one file`, {
        hint: 'choose fewer records',
      });
    out.push(label);
  }
  return Buffer.from(out.join(''), 'ascii');
}

const PT = 25.4 / 72;

function one(
  doc: PDFKit.PDFDocument,
  vm: PrintViewModel,
  dpi: ZplDpi,
  origin: string | undefined,
): string {
  if (!vm.label || !('paper' in vm.label)) throw new Error(`${vm.view ?? vm.object} has no paper`);
  const { paper } = vm.label;
  const dots = (mm: number) => Math.round(mm * DOTS[dpi]);
  const l = labelLayout(vm, paper, origin);
  const lines = l.lines.map((line, i) => {
    doc.font(line.bold ? 'bold' : 'body').fontSize(l.font);
    // A line break inside a value would be nothing to the printer.
    const text = fitLine(line.text.replace(/\s+/g, ' '), l.text.width / PT, (s) =>
      doc.widthOfString(s),
    );
    const at = `^FO${dots(l.text.x)},${dots(l.text.y + i * l.line)}`;
    const size = dots(l.font * PT);
    if (OWN.test(text)) {
      // The one sign of these that fonts of printers often lack.
      return `${at}^A0N,${size}^FH_^FD${field(text.replaceAll('…', '...'))}^FS`;
    }
    const { font } = (doc as unknown as { _font: { font: GlyphFont } })._font;
    const { bits, stride } = textBitmap(font, text, size, dots(l.line));
    return `${at}^GFA,${bits.length},${bits.length},${stride},${Buffer.from(bits).toString('hex').toUpperCase()}^FS`;
  });
  return [
    // UTF-8, the size of the label in dots, and no shift left by the job before.
    `^XA^CI28^PW${dots(paper.width)}^LL${dots(paper.height)}^LH0,0`,
    ...(l.code ? [codeOf(vm, l, l.code, dpi)] : []),
    ...lines,
    '^XZ\n',
  ].join('\n');
}

function codeOf(
  vm: PrintViewModel,
  l: LabelLayout,
  code: NonNullable<LabelLayout['code']>,
  dpi: ZplDpi,
): string {
  const perMm = DOTS[dpi];
  const { shape, x, y, width, height, kind } = code;
  const fits = Math.floor((width / shape.width) * perMm + NEARLY);
  const least = Math.ceil(MODULE[kind] * perMm - NEARLY);
  // Bars may take the rest of the label's width before they are given up.
  const module =
    kind === 'code128' && fits < least && (least * shape.width) / perMm <= l.text.width
      ? least
      : Math.min(LARGEST, fits);
  if (module < least)
    throw new DataError(
      vm.object,
      'DA024',
      `the code of ${vm.recordName} is too fine for ${dpi} dpi`,
      {
        hint: dpi === 203 ? 'a printer of 300 dpi, or a larger label' : 'a larger label',
      },
    );
  const quiet = QUIET[kind] * module;
  const top = Math.round(y * perMm);
  const left = Math.round(x * perMm);
  if (kind === 'code128')
    return `^FO${left + quiet},${top}^BY${module}^BCN,${Math.round(height * perMm)},N,N,N,N^FH_^FD${barsField(shape.text)}^FS`;
  // In the middle of its place. Some printers draw it 10 dots lower: the quiet zone allows it.
  const off = Math.round((width * perMm - shape.width * module) / 2) + quiet;
  return `^FO${left + off},${top + off}^BQN,2,${module}^FH_^FDMA,${field(shape.text)}^FS`;
}
