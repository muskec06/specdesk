// SPDX-License-Identifier: AGPL-3.0-or-later
/** The little of the ZIP format an Excel file needs (D-261): written as a stream, read with limits. */
import { crc32, createDeflateRaw, inflateRawSync } from 'node:zlib';

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const DESCRIPTOR = 0x08074b50;
/** Sizes after the data, names in UTF-8. */
const FLAGS = 0x0808;
/** 1980-01-01: the same rows give the same file. */
const DATE = 0x0021;

export interface ZipPart {
  name: string;
  data: string | Iterable<string> | AsyncIterable<string>;
}

/** The parts as one ZIP file, chunk by chunk; nothing but the chunk at hand is in memory. */
export async function* zipFile(parts: readonly ZipPart[]): AsyncGenerator<Buffer> {
  const directory: Buffer[] = [];
  let offset = 0;
  for (const p of parts) {
    const name = Buffer.from(p.name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(LOCAL, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(FLAGS, 6);
    head.writeUInt16LE(8, 8);
    head.writeUInt16LE(DATE, 12);
    head.writeUInt16LE(name.length, 26);
    yield Buffer.concat([head, name]);

    let crc = 0;
    let size = 0;
    let packed = 0;
    const deflate = createDeflateRaw();
    const feed = async function* () {
      for await (const text of typeof p.data === 'string' ? [p.data] : p.data) {
        const bytes = Buffer.from(text);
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
              deflate.once('drain', done);
              deflate.once('close', done);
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

    const sizes = Buffer.alloc(16);
    sizes.writeUInt32LE(DESCRIPTOR, 0);
    sizes.writeUInt32LE(crc, 4);
    sizes.writeUInt32LE(packed, 8);
    sizes.writeUInt32LE(size, 12);
    yield sizes;

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(CENTRAL, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(FLAGS, 8);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt16LE(DATE, 14);
    sizes.copy(entry, 16, 4);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    directory.push(entry, name);
    offset += head.length + name.length + packed + sizes.length;
  }
  const all = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END, 0);
  end.writeUInt16LE(parts.length, 8);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(all.length, 12);
  end.writeUInt32LE(offset, 16);
  yield Buffer.concat([all, end]);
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
