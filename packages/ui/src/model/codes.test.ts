// SPDX-License-Identifier: AGPL-3.0-or-later
/** Codes are read back by ZXing, a reader that shares nothing with the writer (faz-31/08). */
import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from '@zxing/library';
import { describe, expect, it } from 'vitest';
import { CODE128_MAX } from './code128.js';
import { codeShape, codeSize, recordCode, type CodeModel } from './codes.js';

const PX = 4;
/** The path as a picture, four dots a module, with white above and below. */
function read(c: CodeModel, origin?: string): { text: string; format: string } | undefined {
  const s = codeShape(c, origin);
  if (!s) return undefined;
  const [w, h] = [s.width * PX, (s.height + 8) * PX];
  const grey = new Uint8ClampedArray(w * h).fill(255);
  for (const [, x, y, bw, bh] of s.path.matchAll(/M(\d+) (\d+)h(\d+)v(\d+)h-\d+z/g))
    for (let r = (Number(y) + 4) * PX; r < (Number(y) + 4 + Number(bh)) * PX; r++)
      grey.fill(0, r * w + Number(x) * PX, r * w + (Number(x) + Number(bw)) * PX);
  const reader = new MultiFormatReader();
  reader.setHints(new Map([[DecodeHintType.TRY_HARDER, true]]));
  const got = reader.decode(
    new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(grey, w, h))),
  );
  return { text: got.getText(), format: BarcodeFormat[got.getBarcodeFormat()] };
}

describe('codes (D-312)', () => {
  it('Code 128 is read back, letters and digits in turn', () => {
    const ascii = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
    const texts = [
      'BRG-6204',
      'PO-2027-00042',
      '42',
      '1234567890',
      '123456789',
      '12AB345678',
      'A1234567B',
      'A123456B7890',
      '0000',
      'x',
      `~${'9'.repeat(CODE128_MAX - 1)}`,
      ...[0, 30, 60].map((i) => ascii.slice(i, i + 35).trim()),
    ];
    for (const text of texts)
      expect(read({ kind: 'code128', text }), text).toEqual({ text, format: 'CODE_128' });
  });

  it('a QR code of a record is its address, a barcode its number', () => {
    const doc = { id: '01890000-0000-7000-8000-000000000001', record_name: 'IT-0042' };
    const qr = recordCode('qr', 'item', doc);
    expect(read(qr, 'https://erp.example.com')).toEqual({
      text: `https://erp.example.com/item/${doc.id}`,
      format: 'QR_CODE',
    });
    expect(read(qr)).toBeUndefined();
    expect(read(recordCode('code128', 'item', doc))!.text).toBe('IT-0042');
    expect(read({ kind: 'qr', text: 'Çelik boru Ø40' })!.text).toBe('Çelik boru Ø40');
  });

  it('is left out where it cannot be drawn', () => {
    for (const text of ['', 'Çelik', 'a\tb', 'x'.repeat(CODE128_MAX + 1)])
      expect(codeShape({ kind: 'code128', text }, undefined)).toBeUndefined();
    expect(codeShape({ kind: 'qr', text: 'x'.repeat(332) }, undefined)).toBeUndefined();
  });

  it('fits on paper', () => {
    const wide: CodeModel = { kind: 'code128', text: 'M'.repeat(CODE128_MAX) };
    expect(codeSize(wide, codeShape(wide, undefined)!).width).toBeLessThan(180);
    const small: CodeModel = { kind: 'qr', text: 'a' };
    expect(codeSize(small, codeShape(small, undefined)!).width).toBeCloseTo(26);
  });
});
