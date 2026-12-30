// SPDX-License-Identifier: AGPL-3.0-or-later
import { createHash, randomUUID } from 'node:crypto';
import {
  BinaryBitmap,
  DecodeHintType,
  GlobalHistogramBinarizer,
  QRCodeReader,
  RGBLuminanceSource,
} from '@zxing/library';
import { describe, expect, it } from 'vitest';
import { qrCode, qrPath } from './qr.js';

const digest = (text: string) =>
  createHash('sha256')
    .update(
      qrCode(text)!
        .map((r) => r.map(Number).join(''))
        .join('\n'),
    )
    .digest('hex')
    .slice(0, 12);

describe('QR codes (faz-26/01b)', () => {
  // These pictures were read back by two other programs (ZXing and OpenCV) when they were made.
  it('draws what other programs read', () => {
    expect(['Hello', 'x'.repeat(62), 'x'.repeat(130), 'ş'.repeat(100), 'x'.repeat(331)].map(digest))
      .toMatchInlineSnapshot(`
      [
        "23ee6cfca3db",
        "9040f52bb1e8",
        "e1bb8bfd7684",
        "dacc023f6f6a",
        "4e71bbf98fe1",
      ]
    `);
  });

  it('is read, whatever the address', () => {
    const exact = new Map([[DecodeHintType.PURE_BARCODE, true]]);
    const px = 3;
    for (let i = 0; i < 200; i++) {
      const text = `https://app.example.com/item/${randomUUID()}`.slice(0, 30 + (i % 40));
      const m = qrCode(text)!;
      const n = (m.length + 8) * px;
      const light = Uint8ClampedArray.from({ length: n * n }, (_, k) => {
        const [r, c] = [Math.floor(k / n / px) - 4, Math.floor((k % n) / px) - 4];
        return m[r]?.[c] ? 0 : 255;
      });
      const picture = new BinaryBitmap(
        new GlobalHistogramBinarizer(new RGBLuminanceSource(light, n, n)),
      );
      expect(new QRCodeReader().decode(picture, exact).getText()).toBe(text);
    }
  });

  it('grows with the text and says when it is too long', () => {
    expect(qrCode('a')).toHaveLength(21);
    expect(qrCode('a'.repeat(331))).toHaveLength(69);
    expect(qrCode('a'.repeat(332))).toBeUndefined();
    expect(qrPath('a')!.size).toBe(29);
  });
});
