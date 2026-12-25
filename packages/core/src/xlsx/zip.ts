// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The little of the ZIP format an Excel file (D-261) and an organisation's own data (D-271) need:
 * written as a stream, of any size, and read with limits.
 */
import { crc32, createDeflateRaw, inflateRawSync } from 'node:zlib';

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const DESCRIPTOR = 0x08074b50;
const END64 = 0x06064b50;
const LOCATOR64 = 0x07064b50;
/** What a 32-bit field says when the true number is in the 64-bit part. */
const MAX32 = 0xffffffff;
/** Sizes after the data, names in UTF-8. */
const FLAGS = 0x0808;
/** 1980-01-01: the same rows give the same file. */
const DATE = 0x0021;

export interface ZipPart {
  name: string;
  data: string | Iterable<string | Uint8Array> | AsyncIterable<string | Uint8Array>;
  /** May grow beyond 4 GB; Excel does not know the longer form this needs. */
  large?: boolean;
}

/** The parts as one ZIP file, chunk by chunk; nothing but the chunk at hand is in memory. */
export async function* zipFile(
  parts: Iterable<ZipPart> | AsyncIterable<ZipPart>,
): AsyncGenerator<Buffer> {
  const directory: Buffer[] = [];
  let offset = 0;
  let count = 0;
  for await (const p of parts) {
    count++;
    const name = Buffer.from(p.name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(LOCAL, 0);
    const wide = p.large === true;
    head.writeUInt16LE(wide ? 45 : 20, 4);
    head.writeUInt16LE(FLAGS, 6);
    head.writeUInt16LE(8, 8);
    head.writeUInt16LE(DATE, 12);
    head.writeUInt16LE(name.length, 26);
    // Tells that the sizes after the data have 8 bytes each.
    const extra = Buffer.alloc(wide ? 20 : 0);
    if (wide) {
      head.writeUInt32LE(MAX32, 18);
      head.writeUInt32LE(MAX32, 22);
      head.writeUInt16LE(extra.length, 28);
      extra.writeUInt16LE(1, 0);
      extra.writeUInt16LE(16, 2);
    }
    yield Buffer.concat([head, name, extra]);

    let crc = 0;
    let size = 0;
    let packed = 0;
    const deflate = createDeflateRaw();
    const feed = async function* () {
      for await (const text of typeof p.data === 'string' ? [p.data] : p.data) {
        const bytes =
          typeof text === 'string'
            ? Buffer.from(text)
            : Buffer.from(text.buffer, text.byteOffset, text.byteLength);
        crc = crc32(bytes, crc);
        size += bytes.length;
        yield bytes;
      }
    };
    // A part whose rows fail ends the file with that error.
    const fed = (async () => {
      try {
        for await (const b of feed())
          if (!deflate.write(b))
            await new Promise<void>((done) => {
              const go = () => {
                deflate.off('drain', go);
                deflate.off('close', go);
                done();
              };
              deflate.on('drain', go);
              deflate.on('close', go);
            });
        deflate.end();
      } catch (e) {
        deflate.destroy(e as Error);
      }
    })();
    for await (const chunk of deflate as AsyncIterable<Buffer>) {
      packed += chunk.length;
      yield chunk;
    }
    await fed;

    if (!wide && (packed >= MAX32 || size >= MAX32)) throw new Error(`${p.name} is over 4 GB`);
    const sizes = Buffer.alloc(wide ? 24 : 16);
    sizes.writeUInt32LE(DESCRIPTOR, 0);
    sizes.writeUInt32LE(crc, 4);
    if (wide) {
      sizes.writeBigUInt64LE(BigInt(packed), 8);
      sizes.writeBigUInt64LE(BigInt(size), 16);
    } else {
      sizes.writeUInt32LE(packed, 8);
      sizes.writeUInt32LE(size, 12);
    }
    yield sizes;

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(CENTRAL, 0);
    const far = offset >= MAX32;
    const long = [...(wide ? [size, packed] : []), ...(far ? [offset] : [])];
    const more = Buffer.alloc(long.length ? 4 + long.length * 8 : 0);
    if (long.length) {
      more.writeUInt16LE(1, 0);
      more.writeUInt16LE(long.length * 8, 2);
      long.forEach((n, i) => more.writeBigUInt64LE(BigInt(n), 4 + i * 8));
    }
    entry.writeUInt16LE(long.length ? 45 : 20, 4);
    entry.writeUInt16LE(long.length ? 45 : 20, 6);
    entry.writeUInt16LE(FLAGS, 8);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt16LE(DATE, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(wide ? MAX32 : packed, 20);
    entry.writeUInt32LE(wide ? MAX32 : size, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt16LE(more.length, 30);
    entry.writeUInt32LE(far ? MAX32 : offset, 42);
    directory.push(entry, name, more);
    offset += head.length + name.length + extra.length + packed + sizes.length;
  }
  const all = Buffer.concat(directory);
  const over = count >= 0xffff || offset >= MAX32 || all.length >= MAX32;
  const wideEnd = Buffer.alloc(over ? 76 : 0);
  if (over) {
    wideEnd.writeUInt32LE(END64, 0);
    wideEnd.writeBigUInt64LE(44n, 4);
    wideEnd.writeUInt16LE(45, 12);
    wideEnd.writeUInt16LE(45, 14);
    for (const [n, i] of [
      [count, 24],
      [count, 32],
      [all.length, 40],
      [offset, 48],
    ] as const)
      wideEnd.writeBigUInt64LE(BigInt(n), i);
    wideEnd.writeUInt32LE(LOCATOR64, 56);
    wideEnd.writeBigUInt64LE(BigInt(offset + all.length), 64);
    wideEnd.writeUInt32LE(1, 72);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END, 0);
  end.writeUInt16LE(over ? 0xffff : count, 8);
  end.writeUInt16LE(over ? 0xffff : count, 10);
  end.writeUInt32LE(over ? MAX32 : all.length, 12);
  end.writeUInt32LE(over ? MAX32 : offset, 16);
  yield Buffer.concat([all, wideEnd, end]);
}

/** Not a file this reads, with the reason for the person who sent it. */
export class ZipError extends Error {}

/** Files in one Excel file at most; a real one has a few dozen. */
const ENTRIES_MAX = 2000;

export interface ZipReader {
  names: string[];
  /** The part as text; undefined when there is none of that name. */
  read(name: string): string | undefined;
}

/**
 * Opens a ZIP file held in memory. `budget` is how many bytes all parts read may unpack to: a
 * small file that would grow beyond it is refused while it unpacks, whatever sizes it claims.
 */
export function openZip(file: Buffer, budget: number): ZipReader {
  const broken = (what: string) => new ZipError(what);
  let at = file.length - 22;
  const lowest = Math.max(0, at - 0xffff);
  while (at >= lowest && file.readUInt32LE(at) !== END) at--;
  if (at < lowest) throw broken('this is not an Excel file (.xlsx)');
  const count = file.readUInt16LE(at + 10);
  if (count > ENTRIES_MAX) throw broken(`more than ${ENTRIES_MAX} parts`);
  const entries = new Map<
    string,
    { method: number; crc: number; packed: number; offset: number }
  >();
  let left = budget;
  try {
    let p = file.readUInt32LE(at + 16);
    for (let i = 0; i < count; i++) {
      if (file.readUInt32LE(p) !== CENTRAL) throw broken('the file is damaged');
      if (file.readUInt16LE(p + 8) & 1) throw broken('the file has a password');
      const [n, extra, note] = [28, 30, 32].map((d) => file.readUInt16LE(p + d)) as [
        number,
        number,
        number,
      ];
      const name = file.toString('utf8', p + 46, p + 46 + n).replace(/^\//, '');
      if (entries.has(name)) throw broken('the file is damaged');
      entries.set(name, {
        method: file.readUInt16LE(p + 10),
        crc: file.readUInt32LE(p + 16),
        packed: file.readUInt32LE(p + 20),
        offset: file.readUInt32LE(p + 42),
      });
      p += 46 + n + extra + note;
    }
  } catch (e) {
    throw e instanceof ZipError ? e : broken('the file is damaged');
  }
  return {
    names: [...entries.keys()],
    read(name) {
      const e = entries.get(name);
      if (!e) return undefined;
      try {
        if (file.readUInt32LE(e.offset) !== LOCAL) throw broken('the file is damaged');
        const start =
          e.offset + 30 + file.readUInt16LE(e.offset + 26) + file.readUInt16LE(e.offset + 28);
        const data = file.subarray(start, start + e.packed);
        if (e.method !== 0 && e.method !== 8) throw broken('the file is packed in an unknown way');
        const tooLarge = () =>
          broken(`the file unpacks to more than ${Math.round(budget / 1024 / 1024)} MB`);
        if (left <= 0 || (e.method === 0 && data.length > left)) throw tooLarge();
        let out = data;
        if (e.method === 8)
          try {
            out = inflateRawSync(data, { maxOutputLength: left });
          } catch (x) {
            throw (x as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE'
              ? tooLarge()
              : broken('the file is damaged');
          }
        left -= out.length;
        if (crc32(out) !== e.crc) throw broken('the file is damaged');
        return out.toString('utf8');
      } catch (x) {
        throw x instanceof ZipError ? x : broken('the file is damaged');
      }
    },
  };
}
