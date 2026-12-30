// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A label is printed, photographed and read (faz-31/08): the print page of examples/inventory on
 * a real browser, its two codes read from the picture by ZXing, the address opened on another
 * device, and the number typed as a scanner does. The app's own field editor, a plan of the
 * shelves (faz-32/07), is used at a desk and by thumb on a phone. Pictures go to codes-out/.
 * Usage: node scripts/ui-codes.mjs (after `pnpm build` and the UI build)
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { chromium } from 'playwright';

const { BarcodeFormat, BinaryBitmap, HybridBinarizer, MultiFormatReader, RGBLuminanceSource } =
  createRequire(join(process.cwd(), 'packages/ui/package.json'))('@zxing/library');
const PORT = 4397;
const URL_ = `http://127.0.0.1:${PORT}`;
const OUT = 'codes-out';
mkdirSync(OUT, { recursive: true });

const server = spawn(
  'node',
  ['packages/cli/bin/specdesk.js', 'serve', 'examples/inventory', '--demo', '--port', `${PORT}`],
  { stdio: ['ignore', 'ignore', 'inherit'] },
);
let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${detail}`}`);
  if (!ok) failed++;
};
const browser = await chromium.launch();
try {
  for (let i = 0; ; i++) {
    if (
      await fetch(`${URL_}/api/v1/_health`).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    if (i > 120) throw new Error('the server did not start');
    await new Promise((r) => setTimeout(r, 250));
  }
  const signIn = async (context) => {
    const r = await context.request.post(`${URL_}/api/v1/_demo/login`, {
      data: { role: 'manager' },
    });
    if (!r.ok()) throw new Error(`demo login ${r.status()}`);
  };
  const desk = await browser.newContext({
    viewport: { width: 1000, height: 900 },
    deviceScaleFactor: 2,
  });
  await signIn(desk);
  const list = await (await desk.request.get(`${URL_}/api/v1/item?limit=1`)).json();
  const item = list.data[0];

  /**
   * What the reader sees in the picture of an element. As with a camera a few sizes are tried: its
   * search for the corners misses about one QR code in ten at any one size, its own ones as well.
   * The address is another one in each run: of 2952, 9 were missed at five sizes and 2 at ten.
   */
  const empty = await (await browser.newContext()).newPage();
  const read = async (locator, name) => {
    const png = await locator.screenshot({ path: `${OUT}/${name}.png` });
    // ZXing misses the corner mark of a few codes that stand quite straight (7 in 1000 addresses, and
    // each run has new ones); held a little askew, as by hand, it reads them.
    const views = [
      ...[1, 1.5, 0.75, 2, 1.25, 1.1, 0.9, 1.75, 1.35, 0.6].map((scale) => [scale, 0]),
      ...[3, -3, 7, -7, 12].flatMap((turn) => [1, 1.5, 2].map((scale) => [scale, turn])),
    ];
    for (const [scale, turn] of views) {
      const { w, h, grey } = await empty.evaluate(
        async ([src, scale, turn]) => {
          const img = new globalThis.Image();
          img.src = src;
          await img.decode();
          const c = globalThis.document.createElement('canvas');
          const [iw, ih] = [img.width * scale, img.height * scale];
          const rim = turn ? 0.2 * Math.max(iw, ih) : 0;
          [c.width, c.height] = [iw + rim, ih + rim];
          const g = c.getContext('2d');
          g.fillStyle = '#fff';
          g.fillRect(0, 0, c.width, c.height);
          if (turn) {
            g.translate(c.width / 2, c.height / 2);
            g.rotate((turn * Math.PI) / 180);
            g.translate(-iw / 2, -ih / 2);
          }
          g.drawImage(img, 0, 0, turn ? iw : c.width, turn ? ih : c.height);
          const { data } = g.getImageData(0, 0, c.width, c.height);
          const grey = [];
          for (let i = 0; i < data.length; i += 4)
            grey.push((data[i] + 2 * data[i + 1] + data[i + 2]) >> 2);
          return { w: c.width, h: c.height, grey };
        },
        [`data:image/png;base64,${png.toString('base64')}`, scale, turn],
      );
      try {
        const got = new MultiFormatReader().decode(
          new BinaryBitmap(
            new HybridBinarizer(new RGBLuminanceSource(Uint8ClampedArray.from(grey), w, h)),
          ),
        );
        return `${BarcodeFormat[got.getBarcodeFormat()]} ${got.getText()}`;
      } catch {
        // The next size.
      }
    }
    return 'unread';
  };

  const page = await desk.newPage();
  await page.goto(`${URL_}/item/${item.id}/print/label`);
  const address = `${URL_}/item/${item.id}`;
  const qr = page.getByRole('img', { name: address });
  await qr.waitFor();
  await page.emulateMedia({ media: 'print' });
  await page.screenshot({ path: `${OUT}/label.png` });
  let got = await read(qr, 'label-qr');
  check('the QR code of a printed label is the address', got === `QR_CODE ${address}`, got);
  // On paper: the sheet is one page, and the label printer gets pages of the label's size.
  const paper = async () => {
    const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
    const [, w, h] = /MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(pdf).map(Number);
    const mm = (n) => Math.round((n / 72) * 25.4);
    return `${pdf.match(/\/Type \/Page\b/g).length} of ${mm(w)} x ${mm(h)}`;
  };
  let sheets = await paper();
  check('a sheet of labels is one page of A4', sheets === '1 of 210 x 297', sheets);
  await page.goto(`${URL_}/item/${item.id}/print/roll`);
  const bars = page.getByRole('img', { name: item.sku, exact: true });
  await bars.waitFor();
  sheets = await paper();
  check('a label of a label printer is one page', sheets === '1 of 62 x 29', sheets);
  got = await read(page.locator('[data-label]'), 'label-128');
  check('its barcode is the number', got === `CODE_128 ${item.sku}`, got);

  await page.emulateMedia({ media: 'screen' });
  // The same label for a label printer, as a file in its own language (D-341).
  await page.getByRole('combobox', { name: 'File' }).selectOption('300');
  const [roll] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Download ZPL' }).click(),
  ]);
  const zpl = readFileSync(await roll.path(), 'latin1');
  check(
    'it comes as ZPL with the number in it',
    roll.suggestedFilename().endsWith('.zpl') &&
      /^\^XA\^CI28\^PW732\^LL343/.test(zpl) &&
      zpl.includes(`${item.sku}^FS`) &&
      zpl.trimEnd().endsWith('^XZ'),
    `${roll.suggestedFilename()} ${zpl.slice(0, 200)}`,
  );
  await page.screenshot({ path: `${OUT}/zpl.png` });
  await page.goto(`${URL_}/item/${item.id}`);
  await qr.waitFor();
  await page.evaluate(() => (globalThis.document.documentElement.dataset.theme = 'dark'));
  got = await read(qr, 'form-qr');
  check('the form shows it too, in the dark', got === `QR_CODE ${address}`, got);
  await page.screenshot({ path: `${OUT}/form.png`, fullPage: true });

  // The chosen records of a list, from the first free place of a started sheet.
  await page.evaluate(() => (globalThis.document.documentElement.dataset.theme = 'light'));
  await page.goto(`${URL_}/item`);
  await page.getByRole('checkbox', { name: 'Select all rows' }).check();
  await page
    .getByRole('toolbar', { name: 'Selected rows' })
    .getByRole('button', { name: 'Print' })
    .click();
  await page.getByRole('button', { name: 'Place 5', exact: true }).click();
  await page.screenshot({ path: `${OUT}/print-many.png` });
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download PDF' }).click(),
  ]);
  await file.saveAs(`${OUT}/labels.pdf`);
  const head = readFileSync(`${OUT}/labels.pdf`).subarray(0, 5).toString();
  check('the chosen records come as one PDF', head === '%PDF-', head);

  // Another device, not signed in: after the sign-in it is on the record.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const other = await phone.newPage();
  await other.goto(address);
  await other.getByRole('button', { name: /manager/i }).click();
  const title = await other
    .getByRole('heading', { name: item.name })
    .waitFor({ timeout: 8000 })
    .then(
      () => 'there',
      () => other.url(),
    );
  check('its address opens the record after a sign-in', title === 'there', title);

  // The app's own component edits a field: at a desk by keyboard, on a phone by thumb.
  await page.goto(address);
  const plan = page.getByRole('radiogroup', { name: 'Shelf' });
  await plan.waitFor();
  const saved = async () =>
    (await (await desk.request.get(`${URL_}/api/v1/item/${item.id}`)).json()).data.shelf;
  const until = async (value) => {
    for (let i = 0; i < 40 && (await saved()) !== value; i++)
      await new Promise((r) => setTimeout(r, 100));
    return saved();
  };
  await plan.locator('[tabindex="0"]').press('ArrowDown');
  const by = await plan.getByRole('radio', { checked: true }).textContent();
  await page.screenshot({ path: `${OUT}/plan.png`, fullPage: true });
  await page.getByRole('button', { name: 'Save', exact: true }).first().click();
  let shelf = await until(by);
  check('the plan of the shelves edits by keyboard', shelf === by && by !== item.shelf, shelf);
  await page.evaluate(
    readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8'),
  );
  const wrong = await page.evaluate(async () =>
    (await globalThis.axe.run('[data-edits]')).violations.map((v) => v.id),
  );
  check('and axe finds nothing in it', wrong.length === 0, wrong.join());
  const hand = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  await signIn(hand);
  const thumb = await hand.newPage();
  await thumb.goto(address);
  const place = thumb.getByRole('radio', { name: 'D5' });
  await place.tap();
  const size = await place.boundingBox();
  check('its places are large enough for a thumb', size.height >= 43, size.height);
  await thumb.screenshot({ path: `${OUT}/plan-phone.png`, fullPage: true });
  await thumb.getByRole('button', { name: 'Save', exact: true }).first().tap();
  shelf = await until('D5');
  check('and on a phone', shelf === 'D5', shelf);

  // A scanner types faster than the search answers, then presses Enter.
  await page.goto(`${URL_}/`);
  await page.getByRole('heading').first().waitFor();
  await page.keyboard.press('Control+k');
  await page
    .getByRole('dialog')
    .getByRole('textbox')
    .or(page.getByRole('dialog').getByRole('combobox'))
    .waitFor();
  await page.keyboard.type(item.sku);
  await page.keyboard.press('Enter');
  await page.waitForURL(`**/item/${item.id}`, { timeout: 8000 }).catch(() => undefined);
  check('a scanner that types opens the record', page.url() === address, page.url());
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
