// SPDX-License-Identifier: AGPL-3.0-or-later
/** Codes on forms and prints (D-312): of a text, or of a record by its address or number. */
import type { CodeKind } from '@specdesk/spec/browser';
import { code128Path } from './code128.js';
import { qrPath } from './qr.js';

export interface CodeModel {
  kind: CodeKind;
  text: string;
  /** `text` is a path of the app: who draws it puts the address of the app before it. */
  path?: true;
}

export interface CodeShape {
  /** In modules, the quiet zone included. */
  width: number;
  height: number;
  path: string;
  /** What is drawn. */
  text: string;
}

/** The code of a record on a view: its address, or its number. */
export const recordCode = (
  kind: CodeKind,
  object: string,
  doc: { id: string; record_name?: unknown },
): CodeModel =>
  kind === 'qr'
    ? { kind, text: `/${object}/${doc.id}`, path: true }
    : { kind, text: String(doc.record_name ?? '') };

/** undefined: it cannot be drawn (too long, letters Code 128 has not, or no address known). */
export function codeShape(c: CodeModel, origin: string | undefined): CodeShape | undefined {
  if (c.path && !origin) return undefined;
  const text = c.path ? `${origin}${c.text}` : c.text;
  if (!text) return undefined;
  if (c.kind === 'code128') {
    const bars = code128Path(text);
    return bars && { ...bars, text };
  }
  const qr = qrPath(text);
  return qr && { width: qr.size, height: qr.size, path: qr.path, text };
}

/** Millimetres of its sides on paper: a module of 0.33 mm for bars, a QR code of 26 mm or more. */
export function codeSize(c: CodeModel, s: CodeShape): { width: number; height: number } {
  const module = c.kind === 'code128' ? 0.33 : Math.max(26 / s.width, 0.4);
  return { width: s.width * module, height: s.height * module };
}
