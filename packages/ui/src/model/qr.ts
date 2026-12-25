// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A QR code of a short text (ISO/IEC 18004: byte mode, error level M, versions 1 to 13), made here
 * so that the secret of an authenticator app never goes to a service that draws pictures.
 */

/** Per version: error bytes a block, then [blocks, data bytes] of its one or two groups. */
const LEVEL_M: [number, ...[number, number][]][] = [
  [10, [1, 16]],
  [16, [1, 28]],
  [26, [1, 44]],
  [18, [2, 32]],
  [24, [2, 43]],
  [16, [4, 27]],
  [18, [4, 31]],
  [22, [2, 38], [2, 39]],
  [22, [3, 36], [2, 37]],
  [26, [4, 43], [1, 44]],
  [30, [1, 50], [4, 51]],
  [22, [6, 36], [2, 37]],
  [22, [8, 37], [1, 38]],
];
/** Middle of the alignment marks besides 6 and size - 7, from version 7 on. */
const middle = (version: number) => (version < 7 ? [] : [version * 2 + 8]);

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = EXP[i + 255] = x;
  LOG[x] = i;
  x = x & 128 ? (x << 1) ^ 0x11d : x << 1;
}
const times = (a: number, b: number) => (a && b ? EXP[LOG[a]! + LOG[b]!]! : 0);

function errorBytes(data: number[], count: number): number[] {
  // The generator (x - 1)(x - 2)(x - 4)… without its leading 1.
  let gen = [1];
  for (let i = 0; i < count; i++) {
    const next = [...gen, 0];
    gen.forEach((g, k) => (next[k + 1]! ^= times(g, EXP[i]!)));
    gen = next;
  }
  const rest = [...data, ...Array<number>(count).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const f = rest[i]!;
    if (f) gen.forEach((g, k) => (rest[i + k]! ^= times(g, f)));
  }
  return rest.slice(data.length);
}

/** Bytes in the order they are drawn: data of all blocks in turn, then their error bytes. */
function codewords(text: string): { version: number; bytes: number[] } | undefined {
  const data = [...new TextEncoder().encode(text)];
  const room = ([, ...groups]: (typeof LEVEL_M)[number]) =>
    groups.reduce((n, [blocks, size]) => n + blocks * size, 0);
  const version = LEVEL_M.findIndex((v, i) => room(v) >= data.length + (i < 9 ? 2 : 3)) + 1;
  if (!version) return undefined;
  const [ec, ...groups] = LEVEL_M[version - 1]!;
  const total = room(LEVEL_M[version - 1]!);
  let bits = '0100' + data.length.toString(2).padStart(version < 10 ? 8 : 16, '0');
  for (const b of data) bits += b.toString(2).padStart(8, '0');
  bits += '0'.repeat(Math.min(4, total * 8 - bits.length));
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0');
  const bytes = bits.match(/.{8}/g)!.map((b) => parseInt(b, 2));
  for (let pad = 0xec; bytes.length < total; pad ^= 0xec ^ 0x11) bytes.push(pad);
  const blocks: number[][] = [];
  let at = 0;
  for (const [n, size] of groups)
    for (let i = 0; i < n; i++, at += size) blocks.push(bytes.slice(at, at + size));
  const turn = (lists: number[][]) =>
    Array.from({ length: Math.max(...lists.map((l) => l.length)) }, (_, i) =>
      lists.flatMap((l) => (i < l.length ? [l[i]!] : [])),
    ).flat();
  return { version, bytes: [...turn(blocks), ...turn(blocks.map((b) => errorBytes(b, ec)))] };
}

const MASKS: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

/** Remainder of a BCH code, for the format and version bits. */
function bch(value: number, poly: number, bits: number): number {
  let v = value << bits;
  for (let i = 31; i >= bits; i--) if ((v >>> i) & 1) v ^= poly << (i - bits);
  return (value << bits) | v;
}

/** How hard a picture is to read: long runs, squares, marks look-alikes, too dark or light. */
function penalty(m: boolean[][]): number {
  const n = m.length;
  const lines = [...m, ...m.map((_, c) => m.map((row) => row[c]!))].map((l) =>
    l.map((x) => (x ? '1' : '0')).join(''),
  );
  let sum = 0;
  for (const l of lines) {
    for (const run of l.match(/0{5,}|1{5,}/g) ?? []) sum += run.length - 2;
    for (let i = 0; i + 11 <= n; i++)
      if (['10111010000', '00001011101'].includes(l.slice(i, i + 11))) sum += 40;
  }
  for (let r = 1; r < n; r++)
    for (let c = 1; c < n; c++)
      if (m[r]![c] === m[r - 1]![c] && m[r]![c] === m[r]![c - 1] && m[r]![c] === m[r - 1]![c - 1])
        sum += 3;
  const dark = m.flat().filter(Boolean).length / (n * n);
  return sum + Math.floor(Math.abs(dark * 100 - 50) / 5) * 10;
}

/** The squares of the code, true = dark, without the quiet zone; undefined: the text is too long. */
export function qrCode(text: string): boolean[][] | undefined {
  const words = codewords(text);
  if (!words) return undefined;
  const { version, bytes } = words;
  const n = version * 4 + 17;
  const grid = Array.from({ length: n }, () => Array<boolean | undefined>(n).fill(undefined));
  const set = (r: number, c: number, dark: boolean) => {
    if (r >= 0 && c >= 0 && r < n && c < n) grid[r]![c] = dark;
  };
  for (const [r0, c0] of [
    [3, 3],
    [3, n - 4],
    [n - 4, 3],
  ] as const)
    for (let r = -4; r <= 4; r++)
      for (let c = -4; c <= 4; c++) {
        const ring = Math.max(Math.abs(r), Math.abs(c));
        set(r0 + r, c0 + c, ring !== 2 && ring !== 4);
      }
  for (let i = 8; i < n - 8; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  const marks = version === 1 ? [] : [6, ...middle(version), n - 7];
  for (const r0 of marks)
    for (const c0 of marks) {
      if ((r0 === 6 && c0 === 6) || (r0 === 6 && c0 === n - 7) || (r0 === n - 7 && c0 === 6))
        continue;
      for (let r = -2; r <= 2; r++)
        for (let c = -2; c <= 2; c++) set(r0 + r, c0 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
    }
  const format = (mask: number, to: (r: number, c: number, dark: boolean) => void) => {
    // Level M is 00.
    const bits = bch(mask, 0x537, 10) ^ 0x5412;
    for (let i = 0; i < 15; i++) {
      const dark = ((bits >> i) & 1) === 1;
      to(i < 6 ? i : i < 8 ? i + 1 : n - 15 + i, 8, dark);
      to(8, i < 8 ? n - 1 - i : i === 8 ? 7 : 14 - i, dark);
    }
    to(n - 8, 8, true);
  };
  format(0, set);
  if (version >= 7) {
    const bits = bch(version, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >> i) & 1) === 1;
      set(Math.floor(i / 3), n - 11 + (i % 3), dark);
      set(n - 11 + (i % 3), Math.floor(i / 3), dark);
    }
  }
  // Data runs in columns of two from the right, up and down in turn, past the marks.
  const free: [number, number][] = [];
  let up = true;
  for (let right = n - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let i = 0; i < n; i++)
      for (const c of [right, right - 1]) {
        const r = up ? n - 1 - i : i;
        if (grid[r]![c] === undefined) free.push([r, c]);
      }
    up = !up;
  }
  let best: { m: boolean[][]; score: number } | undefined;
  MASKS.forEach((mask, k) => {
    const m = grid.map((row) => row.map((x) => x ?? false));
    free.forEach(([r, c], i) => {
      const dark = (((bytes[i >> 3] ?? 0) >> (7 - (i & 7))) & 1) === 1;
      m[r]![c] = dark !== mask(r, c);
    });
    format(k, (r, c, dark) => (m[r]![c] = dark));
    const score = penalty(m);
    if (!best || score < best.score) best = { m, score };
  });
  return best!.m;
}

/** The dark squares as one SVG path, with the quiet zone of four squares; `size` is its side. */
export function qrPath(text: string): { size: number; path: string } | undefined {
  const m = qrCode(text);
  if (!m) return undefined;
  const path = m
    .flatMap((row, r) => row.flatMap((dark, c) => (dark ? [`M${c + 4} ${r + 4}h1v1h-1z`] : [])))
    .join('');
  return { size: m.length + 8, path };
}
