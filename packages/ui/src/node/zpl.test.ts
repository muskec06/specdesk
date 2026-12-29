// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/**
 * Labels in ZPL (D-341), read back by a small printer made from the published language: every text
 * and code of the PDF, inside the label. It draws codes with the encoder of another library.
 */
import {
  BarcodeFormat,
  BinaryBitmap,
  HybridBinarizer,
  MultiFormatReader,
  QRCodeDecoderErrorCorrectionLevel as Level,
  QRCodeEncoder,
  RGBLuminanceSource,
} from '@zxing/library';
import { resolve } from 'node:path';
import { applyMigration, createPlatform, testDb, toPhysical } from '@specdesk/core';
import { createServer } from '@specdesk/server';
import { loadSpecDir } from '@specdesk/spec';
import { describe, expect, it } from 'vitest';
import { code128Path } from '../model/code128.js';
import { labelLayout } from '../model/label.js';
import type { PrintViewModel } from '../model/print.js';
import { createPdfRenderer } from './pdf.js';
import { printZpl, type ZplDpi } from './zpl.js';

const ORIGIN = 'https://erp.example.com';
const vm = (more: Partial<PrintViewModel> = {}, width = 62, height = 29): PrintViewModel => ({
  kind: 'print',
  object: 'job',
  view: 'tag',
  lang: 'tr',
  title: 'İş',
  recordName: 'JOB-0042',
  subtitle: 'Bosch matkap, şarjlı',
  header: [{ field: 'customer', label: 'Müşteri', text: 'Ayşe Öğüt' }],
  sections: [{ items: [{ field: 'shelf', label: 'Raf', text: 'C^4_~7' }] }],
  tables: [],
  totals: [],
  drawn: { kind: 'qr', text: '/job/01890000-0000-7000-8000-000000000042', path: true },
  label: { paper: { width, height } },
  ...more,
});

interface Printed {
  width: number;
  height: number;
  texts: { x: number; y: number; size: number; text: string }[];
  pictures: { x: number; y: number; width: number; height: number; dots: number }[];
  codes: { x: number; y: number; width: number; height: number; read: string }[];
}

/** What stands in ^FD, with ^FH. */
const said = (data: string) =>
  Buffer.from(
    data.replace(/_([0-9A-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))),
    'latin1',
  ).toString('utf8');

/** Dots of a picture, read by a reader of codes with paper around them. */
function read(width: number, height: number, dark: (x: number, y: number) => boolean): string {
  const [w, h] = [width + 60, height + 60];
  const grey = new Uint8ClampedArray(w * h).fill(255);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) if (dark(x, y)) grey[(y + 30) * w + x + 30] = 0;
  const got = new MultiFormatReader().decode(
    new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(grey, w, h))),
  );
  return `${BarcodeFormat[got.getBarcodeFormat()]} ${got.getText()}`;
}

/** The text of a ^BC field that begins with its set, by the table of the language. */
function bars(data: string): string {
  let inC = data.startsWith('>;');
  let out = '';
  for (let i = 2; i < data.length;) {
    const two = data.slice(i, i + 2);
    if (two === '>5' || two === '>6') inC = two === '>5';
    else if (data[i] === '>') out += { '>0': '>', '><': '^', '>=': '~' }[two]!;
    else if (inC) out += two;
    else {
      out += data[i++];
      continue;
    }
    i += 2;
  }
  return out;
}

function print(zpl: Buffer): Printed[] {
  const text = zpl.toString('latin1');
  expect(text).toMatch(/^[\n -~]*$/);
  return text
    .split('^XZ')
    .slice(0, -1)
    .map((label) => {
      const size = /^\n?\^XA\^CI28\^PW(\d+)\^LL(\d+)\^LH0,0$/m.exec(label)!;
      const p: Printed = {
        width: Number(size[1]),
        height: Number(size[2]),
        texts: [],
        pictures: [],
        codes: [],
      };
      for (const line of label.split('\n').filter((l) => l.startsWith('^FO'))) {
        const [, x, y, rest] = /^\^FO(\d+),(\d+)(.*)\^FS$/.exec(line)!;
        const at = { x: Number(x), y: Number(y) };
        const font = /^\^A0N,(\d+)\^FH_\^FD([^^~]*)$/.exec(rest!);
        const picture = /^\^GFA,(\d+),\1,(\d+),([0-9A-F]+)$/.exec(rest!);
        const qr = /^\^BQN,2,(\d+)\^FH_\^FDMA,([^^~]*)$/.exec(rest!);
        const bar = /^\^BY(\d+)\^BCN,(\d+),N,N,N,N\^FH_\^FD([^~]*)$/.exec(rest!);
        if (font) p.texts.push({ ...at, size: Number(font[1]), text: said(font[2]!) });
        else if (picture) {
          const [bytes, stride] = [Number(picture[1]), Number(picture[2])];
          const bits = Buffer.from(picture[3]!, 'hex');
          expect(bits).toHaveLength(bytes);
          let dots = 0;
          for (const b of bits) for (let k = 0; k < 8; k++) dots += (b >> k) & 1;
          p.pictures.push({ ...at, width: stride * 8, height: bytes / stride, dots });
        } else if (qr) {
          const m = Number(qr[1]);
          const code = QRCodeEncoder.encode(said(qr[2]!), Level.M).getMatrix();
          const side = code.getWidth() * m;
          const dark = (x1: number, y1: number) =>
            code.get(Math.floor(x1 / m), Math.floor(y1 / m)) === 1;
          p.codes.push({ ...at, width: side, height: side, read: read(side, side, dark) });
        } else {
          const [m, height] = [Number(bar![1]), Number(bar![2])];
          const drawn = code128Path(bars(said(bar![3]!)))!;
          const on = new Set<number>();
          for (const [, from, wide] of drawn.path.matchAll(/M(\d+) 0h(\d+)/g))
            for (let i = 0; i < Number(wide); i++) on.add(Number(from) + i - 10);
          const width = (drawn.width - 20) * m;
          const dark = (x1: number) => on.has(Math.floor(x1 / m));
          p.codes.push({ ...at, width, height, read: read(width, height, dark) });
        }
      }
      return p;
    });
}
const DPI: ZplDpi[] = [203, 300];

describe('labels as ZPL (D-341)', () => {
  it.each(DPI)('has every text and the code of the PDF, inside the label: %i dpi', async (dpi) => {
    const one = vm();
    const [p] = print(await printZpl([one], dpi, ORIGIN));
    const l = labelLayout(one, { width: 62, height: 29 }, ORIGIN);
    expect([p!.width, p!.height]).toEqual(dpi === 203 ? [496, 232] : [732, 343]);
    expect(p!.texts.map((x) => x.text).join(' ')).toBe(
      'İş JOB-0042 Bosch matkap, şarjlı Müşteri: Ayşe Öğüt Raf: C^4_~7',
    );
    expect(l.lines.map((x) => x.text)).toEqual(p!.texts.map((x) => x.text));
    const mm = p!.width / 62;
    p!.texts.forEach((x, i) => {
      expect(x.x / mm).toBeCloseTo(l.text.x, 0);
      expect(Math.abs(x.y / mm - (l.text.y + i * l.line))).toBeLessThan(0.1);
      expect(x.y + x.size).toBeLessThanOrEqual(p!.height);
    });
    const [code] = p!.codes;
    expect(code!.read).toBe(`QR_CODE ${ORIGIN}/job/01890000-0000-7000-8000-000000000042`);
    // Within the place it has in the PDF, beside the text.
    expect(code!.x / mm).toBeGreaterThan(l.code!.x);
    expect((code!.x + code!.width) / mm).toBeLessThan(l.code!.x + l.code!.width);
    // Ten dots lower, as some printers draw it, it is still on the label.
    expect(code!.y + code!.height + 10).toBeLessThan(p!.height);
  });

  it.each(['JOB-0042', '4006381333931', '12', 'A123456B', 'a>b^c~d_e', 'LOT-20270520-000017'])(
    'draws the bars of %s',
    async (text) => {
      for (const dpi of DPI) {
        const one = vm({ drawn: { kind: 'code128', text } }, 100, 50);
        const [p] = print(await printZpl([one], dpi));
        const [code] = p!.codes;
        expect(code!.read).toBe(`CODE_128 ${text}`);
        expect(code!.x + code!.width).toBeLessThan(p!.width);
        // The text ends above it.
        expect(Math.max(...p!.texts.map((x) => x.y + x.size))).toBeLessThanOrEqual(code!.y);
      }
    },
  );

  it('cuts a long line where the PDF does, and has a label for each record', async () => {
    const long = { subtitle: 'paslanmaz '.repeat(40).trim(), drawn: undefined };
    const all = print(
      await printZpl([vm(long as never), vm({ recordName: 'JOB-2\nx' })], 203, ORIGIN),
    );
    expect(all).toHaveLength(2);
    expect(all[0]!.codes).toEqual([]);
    expect(all[0]!.texts.some((x) => x.text.endsWith('...'))).toBe(true);
    expect(all[1]!.texts[0]!.text).toBe('İş JOB-2 x');
  });

  it('ends a file that would fill the memory', async () => {
    const wide = vm({ subtitle: 'Дрель Ω '.repeat(200) }, 200, 200);
    await expect(
      printZpl(
        Array.from({ length: 500 }, () => wide),
        300,
      ),
    ).rejects.toThrow('more than 32 MB for one file');
  }, 60_000);

  it('sends letters the printer may lack as a picture of the same size', async () => {
    const [p] = print(await printZpl([vm({ subtitle: 'Дрель Ω 5' })], 203, ORIGIN));
    expect(p!.texts.map((x) => x.text).join(' ')).toBe(
      'İş JOB-0042 Müşteri: Ayşe Öğüt Raf: C^4_~7',
    );
    const [pic] = p!.pictures;
    expect(pic!.y).toBeGreaterThan(p!.texts[0]!.y);
    expect(pic!.y + pic!.height).toBeLessThanOrEqual(p!.texts[1]!.y + 1);
    expect(pic!.x + pic!.width).toBeLessThan(p!.codes[0]!.x);
    // Letters, not an empty or a black box.
    const share = pic!.dots / (pic!.width * pic!.height);
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.4);
  });

  it('says so when the dots are too coarse for the code', async () => {
    const one = vm({ drawn: { kind: 'code128', text: 'ABCDEFGHIJ-KLMNOPQ' } }, 50, 30);
    await expect(printZpl([one], 203)).rejects.toThrow(
      'the code of JOB-0042 is too fine for 203 dpi',
    );
    const [p] = print(await printZpl([one], 300));
    expect(p!.codes[0]!.read).toBe('CODE_128 ABCDEFGHIJ-KLMNOPQ');
    // One the PDF leaves out as well is no error.
    const tiny = vm({ drawn: { kind: 'code128', text: 'ABCDEFGHIJ-KLMNOPQ' } }, 30, 20);
    expect(print(await printZpl([tiny], 300))[0]!.codes).toEqual([]);
  });
});

describe('ZPL over the API', () => {
  it('comes for one record and for several, only for a label with paper', async () => {
    const dir = resolve(import.meta.dirname, '../../../../examples/inventory');
    const model = (await loadSpecDir(dir)).model!;
    const db = await testDb();
    await applyMigration(db, toPhysical(model));
    const pf = createPlatform(db);
    const t = await pf.createTenant('Acme');
    const u = await pf.createUser({ email: 'm@acme.test' });
    await pf.addMember(t.id, u.id, ['manager']);
    const { token } = await pf.issueToken(t.id, u.id, { kind: 'api_key' });
    const app = await createServer({ db, model, pdf: createPdfRenderer(model, dir, ORIGIN) });
    const call = (method: 'GET' | 'POST', url: string, body?: object) =>
      app.inject({
        method,
        url: `/api/v1${url}`,
        headers: { authorization: `Bearer ${token}` },
        ...(body && { payload: body }),
      });
    const ids: string[] = [];
    for (const [sku, name] of [
      ['A-1', 'Çelik ^XA somun'],
      ['A-2', 'Mil'],
    ])
      ids.push(
        (await call('POST', '/item', { sku, name })).json<{ data: { id: string } }>().data.id,
      );
    const one = await call('GET', `/item/${ids[0]}/pdf/roll?zpl=300`);
    expect(one.statusCode).toBe(200);
    expect(one.headers['content-type']).toMatch(/^application\/zpl/);
    expect(one.headers['content-disposition']).toMatch(/^attachment; .*\.zpl$/);
    const [p] = print(one.rawPayload);
    // What a record says is no command.
    expect(p!.texts.map((x) => x.text).join(' ')).toContain('Çelik ^XA somun');
    expect(p!.codes).toHaveLength(1);
    const many = await call('POST', '/item/_pdf', { ids, view: 'roll', lang: 'tr', zpl: 203 });
    expect(print(many.rawPayload)).toHaveLength(2);
    const err = async (r: ReturnType<typeof call>) => {
      const got = await r;
      const [e] = got.json<{ errors: { target: string; code: string }[] }>().errors;
      return `${got.statusCode} ${e!.target} ${e!.code}`;
    };
    expect(await err(call('GET', `/item/${ids[0]}/pdf/roll?zpl=600`))).toBe('400 zpl AP001');
    // A sheet of labels goes through another printer.
    expect(await err(call('GET', `/item/${ids[0]}/pdf/label?zpl=203`))).toBe('400 zpl AP001');
    expect(await err(call('POST', '/item/_pdf', { ids, view: 'roll', zpl: '203' }))).toBe(
      '400 zpl AP001',
    );
    await app.close();
    await db.close();
  }, 60_000);
});
