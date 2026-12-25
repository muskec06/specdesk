// SPDX-License-Identifier: AGPL-3.0-or-later
import { createHash } from 'node:crypto';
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

  it('grows with the text and says when it is too long', () => {
    expect(qrCode('a')).toHaveLength(21);
    expect(qrCode('a'.repeat(331))).toHaveLength(69);
    expect(qrCode('a'.repeat(332))).toBeUndefined();
    expect(qrPath('a')!.size).toBe(29);
  });
});
