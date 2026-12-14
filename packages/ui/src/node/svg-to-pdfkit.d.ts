// SPDX-License-Identifier: AGPL-3.0-or-later
declare module 'svg-to-pdfkit' {
  /** Draws an SVG string onto a pdfkit document (MIT, no bundled types). */
  export default function SVGtoPDF(
    doc: PDFKit.PDFDocument,
    svg: string,
    x: number,
    y: number,
    options?: { width?: number; height?: number; fontCallback?: (...a: unknown[]) => string },
  ): void;
}
