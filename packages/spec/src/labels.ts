// SPDX-License-Identifier: AGPL-3.0-or-later
/** Labels on paper (D-319): the size of one, or how they lie on a sheet; all in millimetres. */
export interface PaperSize {
  width: number;
  height: number;
}
export interface SheetDef {
  columns: number;
  rows: number;
  /** Top and bottom, left and right: what no label covers. */
  margin: [number, number];
  /** Between the rows, between the columns. */
  gap: [number, number];
}

export const SHEET_PAPER = {
  A4: { width: 210, height: 297 },
  Letter: { width: 215.9, height: 279.4 },
} as const;
/** Smallest and largest side of a label. */
export const LABEL_MM = { min: 10, max: 420 };
/** Records in one print. */
export const PRINT_MAX = 500;

/** The labels of a sheet, row by row; their size is what margins and gaps leave. */
export function sheetPlaces(
  s: SheetDef,
  paper: keyof typeof SHEET_PAPER,
): (PaperSize & { x: number; y: number })[] {
  const page = SHEET_PAPER[paper];
  const width = (page.width - 2 * s.margin[1] - (s.columns - 1) * s.gap[1]) / s.columns;
  const height = (page.height - 2 * s.margin[0] - (s.rows - 1) * s.gap[0]) / s.rows;
  return Array.from({ length: s.columns * s.rows }, (_, i) => ({
    x: s.margin[1] + (i % s.columns) * (width + s.gap[1]),
    y: s.margin[0] + Math.floor(i / s.columns) * (height + s.gap[0]),
    width,
    height,
  }));
}
