// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A print that is a label (D-319): where its lines and its code stand, in millimetres. The PDF and
 * the print page both draw this, so what does not fit is left out of both.
 */
import {
  PRINT_MAX,
  SHEET_PAPER,
  type CodeKind,
  sheetPlaces,
  type SheetDef,
  type PaperSize,
} from '@specdesk/spec/browser';
import { codeShape, type CodeShape } from './codes.js';
import type { PrintViewModel } from './print.js';

export { PRINT_MAX };
export type { PaperSize };
export interface Box extends PaperSize {
  x: number;
  y: number;
}
export interface LabelLayout {
  /** Point size of every line, and the height of one in millimetres. */
  font: number;
  line: number;
  text: Box;
  lines: { text: string; bold?: true }[];
  code?: Box & { kind: CodeKind; shape: CodeShape };
  /** Lines there was no room for. */
  cut: string[];
  /** The code would be too small for a reader. */
  codeCut?: true;
}

const PT = 25.4 / 72;
const LINE = 1.25;
const SMALLEST = 5;
/** Width of a letter for its size, on the safe side, and how many a line has at least. */
const LETTER = 0.7;
const SHORTEST = 14;
/** Narrowest module readers and label printers manage, in millimetres. */
export const MODULE = { qr: 0.25, code128: 0.17 };

const fieldsOf = (vm: PrintViewModel) => [...vm.header, ...vm.sections.flatMap((x) => x.items)];

/** Everything a label says, a line each; empty fields are left out. */
function linesOf(vm: PrintViewModel): string[] {
  return [
    `${vm.title} ${vm.recordName}`,
    ...(vm.subtitle ? [vm.subtitle] : []),
    ...fieldsOf(vm)
      .filter((i) => i.text)
      .map((i) => `${i.label}: ${i.text}`),
  ];
}

export function labelLayout(vm: PrintViewModel, size: PaperSize, origin?: string): LabelLayout {
  const pad = Math.min(3, Math.max(1, Math.min(size.width, size.height) * 0.06));
  const text: Box = {
    x: pad,
    y: pad,
    width: size.width - 2 * pad,
    height: size.height - 2 * pad,
  };
  // Of the record, else of the first field that has one.
  const drawn = vm.drawn ?? fieldsOf(vm).find((i) => i.drawn)?.drawn;
  const shape = drawn && codeShape(drawn, origin);
  let code: LabelLayout['code'];
  let codeCut = false;
  if (drawn && shape) {
    let box: Box;
    if (drawn.kind === 'code128') {
      const width = shape.width * Math.min(0.5, text.width / shape.width);
      const height = Math.min(15, Math.max(5, text.height * 0.35));
      box = { x: pad, y: size.height - pad - height, width, height };
      codeCut = width / shape.width < MODULE.code128;
      if (!codeCut) text.height -= height + 1;
    } else {
      const beside = text.width >= text.height * 1.2;
      const side = beside
        ? Math.min(40, text.height, text.width * 0.45)
        : Math.min(60, text.width, text.height * 0.55);
      box = {
        x: beside ? size.width - pad - side : (size.width - side) / 2,
        y: beside ? (size.height - side) / 2 : pad,
        width: side,
        height: side,
      };
      codeCut = side / shape.width < MODULE.qr;
      if (!codeCut && beside) text.width -= side + 1;
      else if (!codeCut) {
        text.y += side + 1;
        text.height -= side + 1;
      }
    }
    if (!codeCut) code = { ...box, kind: drawn.kind, shape };
  }
  const all = linesOf(vm);
  // By the label and what its view lists, not by the words: one size on the whole sheet.
  const rows = 2 + (vm.subtitle ? 1 : 0) + fieldsOf(vm).length;
  const font = Math.max(
    SMALLEST,
    Math.min(14, text.height / rows / LINE / PT, text.width / (SHORTEST * LETTER) / PT),
  );
  const line = font * LINE * PT;
  const room = Math.max(1, Math.floor(text.height / line + 0.001));
  const letters = Math.floor(text.width / (font * PT * LETTER));
  // A line for each, and what is left over for the long ones, the first ones first.
  let spare = Math.max(0, room - all.length);
  const lines = all.slice(0, room).flatMap((t, i) => {
    const parts = wrap(t, letters, spare + 1);
    spare -= parts.length - 1;
    return parts.map((x) => ({ text: x, ...(i ? {} : { bold: true as const }) }));
  });
  return {
    font,
    line,
    text,
    lines,
    cut: all.slice(room),
    ...(code ? { code } : {}),
    ...(codeCut ? { codeCut: true as const } : {}),
  };
}

/** By words into at most `most` lines; the last one takes the rest, and who draws it cuts it. */
function wrap(text: string, letters: number, most: number): string[] {
  const out: string[] = [];
  for (const word of text.split(' ')) {
    const last = out.at(-1);
    if (last === undefined) out.push(word);
    else if (out.length < most && last.length + 1 + word.length > letters) out.push(word);
    else out[out.length - 1] = `${last} ${word}`;
  }
  return out;
}

export type Paper = keyof typeof SHEET_PAPER;

/** The paper of a label print and where its labels stand on it. */
export function labelPaper(
  label: { paper: PaperSize } | { sheet: SheetDef },
  paper: Paper,
): { page: PaperSize; places: Box[] } {
  if ('paper' in label) return { page: label.paper, places: [{ x: 0, y: 0, ...label.paper }] };
  return { page: SHEET_PAPER[paper], places: sheetPlaces(label.sheet, paper) };
}
