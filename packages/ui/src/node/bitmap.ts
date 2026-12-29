// SPDX-License-Identifier: AGPL-3.0-or-later
/** Letters as black dots, for a label printer whose own font may not have them (D-341). */

/** The part of fontkit that is used; pdfkit has the font open. */
export interface GlyphFont {
  unitsPerEm: number;
  ascent: number;
  layout(text: string): {
    glyphs: { path: { commands: { command: string; args: number[] }[] } }[];
    positions: { xAdvance: number; xOffset: number; yOffset: number }[];
    advanceWidth: number;
  };
}
export interface Bitmap {
  width: number;
  height: number;
  /** Bytes of a row; the first dot is the highest bit. */
  stride: number;
  bits: Uint8Array;
}

/** Straight pieces of a curve; a letter on a label is small. */
const PIECES = 6;

/** A line of text whose size is `size` dots, as high as `height` dots. */
export function textBitmap(font: GlyphFont, text: string, size: number, height: number): Bitmap {
  const scale = size / font.unitsPerEm;
  const run = font.layout(text);
  const width = Math.max(1, Math.ceil(run.advanceWidth * scale));
  const stride = Math.ceil(width / 8);
  const bits = new Uint8Array(stride * height);
  /** Where edges cross the middle of each row, and which way they go. */
  const rows = Array.from({ length: height }, () => [] as { x: number; up: number }[]);
  const edge = (x1: number, y1: number, x2: number, y2: number) => {
    if (y1 === y2) return;
    const [top, bottom] = y1 < y2 ? [y1, y2] : [y2, y1];
    const last = Math.min(height, Math.ceil(bottom - 0.5));
    for (let y = Math.max(0, Math.ceil(top - 0.5)); y < last; y++)
      rows[y]!.push({
        x: x1 + ((y + 0.5 - y1) / (y2 - y1)) * (x2 - x1),
        up: y1 < y2 ? 1 : -1,
      });
  };
  let pen = 0;
  run.glyphs.forEach((g, i) => {
    const at = run.positions[i]!;
    const px = (x: number) => (pen + at.xOffset + x) * scale;
    const py = (y: number) => (font.ascent - at.yOffset - y) * scale;
    let [x, y, startX, startY] = [0, 0, 0, 0];
    const to = (nx: number, ny: number) => {
      edge(x, y, nx, ny);
      [x, y] = [nx, ny];
    };
    for (const { command, args } of g.path.commands) {
      const p = args.map((n, k) => (k % 2 ? py(n) : px(n)));
      if (command === 'moveTo') [x, y, startX, startY] = [p[0]!, p[1]!, p[0]!, p[1]!];
      else if (command === 'closePath') to(startX, startY);
      else {
        // A line, a curve with one point beside it or with two, all by the same rule.
        const points = [x, y, ...p];
        const steps = p.length > 2 ? PIECES : 1;
        for (let s = 1; s <= steps; s++) to(...between(points, s / steps));
      }
    }
    pen += at.xAdvance;
  });
  rows.forEach((cross, y) => {
    cross.sort((a, b) => a.x - b.x);
    let inside = 0;
    cross.forEach((c, i) => {
      inside += c.up;
      const next = cross[i + 1];
      if (!inside || !next) return;
      const end = Math.min(width, Math.ceil(next.x - 0.5));
      for (let x = Math.max(0, Math.ceil(c.x - 0.5)); x < end; x++)
        bits[y * stride + (x >> 3)]! |= 0x80 >> (x & 7);
    });
  });
  return { width, height, stride, bits };
}

/** The point at `t` of the curve that these points make (de Casteljau). */
function between(points: number[], t: number): [number, number] {
  let p = points;
  while (p.length > 2) p = p.slice(0, -2).map((v, i) => v + (p[i + 2]! - v) * t);
  return [p[0]!, p[1]!];
}
