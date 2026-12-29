// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  acceptsFile,
  DEFAULT_MAX_FILE_SIZE,
  formatSize,
  isFileRef,
  type Field,
  type FileRef,
  type SpecModel,
} from '@specdesk/spec';
import { DataError } from '../data/errors.js';
import type { Ctx, Doc, RecordService } from '../data/records.js';
import type { WriteOptions } from '../data/validate.js';
import { uuidv7 } from '../data/uuid.js';
import { withFiles } from './journal.js';
import { smallKey, type FileStore } from './store.js';

/** A file as uploaded: its name, MIME type and bytes. */
export interface Upload {
  name: string;
  type: string;
  data: Uint8Array;
}

export interface FileService {
  /**
   * Makes a record with its files at once (faz-21/04a), for a caller who may not read or change
   * it afterwards. Nothing stays in the store when the record is refused.
   */
  insert(
    ctx: Ctx,
    object: string,
    values: Record<string, unknown>,
    files: Readonly<Record<string, readonly Upload[]>>,
    opts?: Pick<WriteOptions, 'offers'>,
  ): Promise<Doc>;
  /** Stores the file and writes it into the field (replaces a single file, appends to `multiple`). */
  upload(ctx: Ctx, object: string, id: string, field: string, file: Upload): Promise<Doc>;
  /** The file of a record the caller can read; `fileId` picks one of a `multiple` field. */
  download(
    ctx: Ctx,
    object: string,
    id: string,
    field: string,
    fileId?: string,
    /** Its small version where there is one; `small` of the answer is the type of that. */
    opts?: { small?: boolean },
  ): Promise<{ ref: FileRef; data: Uint8Array; small?: string }>;
  /**
   * Keeps a small version of a picture beside it (D-346), from who may change the record. The
   * first one stays: a picture never changes, so its small version does not either.
   */
  putSmall(
    ctx: Ctx,
    object: string,
    id: string,
    field: string,
    fileId: string,
    data: Uint8Array,
  ): Promise<void>;
  /** Takes the file out of the field and deletes it. */
  remove(ctx: Ctx, object: string, id: string, field: string, fileId?: string): Promise<Doc>;
}

/** Key of a stored file; only built here, from the caller's tenant. */
export function fileKey(ctx: Pick<Ctx, 'tenantId'>, object: string, fileId: string): string {
  return `${ctx.tenantId}/${object}/${fileId}`;
}

/** The files an attachment value holds. */
export function filesOf(v: unknown): FileRef[] {
  if (Array.isArray(v)) return v.filter(isFileRef);
  return isFileRef(v) ? [v] : [];
}

// eslint-disable-next-line no-control-regex -- control characters are what it removes
const SAFE_NAME = /[\\/\u0000-\u001f"]/g;
/** A cut must not leave half of a character: the database refuses that. */
const safeName = (name: string) =>
  name
    .slice(0, 255)
    .replace(SAFE_NAME, '_')
    .replace(/[\ud800-\udbff]$/, '') || 'file';
/** The type comes from the sender and goes into the record and a header. */
const MIME = /^[\w.+-]{1,100}\/[\w.+-]{1,100}$/;

/** 24 of them on a page are less than 2 MB. */
export const SMALL_MAX_BYTES = 80 * 1024;
const PICTURE = /^image\/(png|jpe?g|gif|webp|avif)$/;

/** Told by the first bytes, not by the sender: it is shown in place. */
function smallType(d: Uint8Array): string | undefined {
  if (d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff) return 'image/jpeg';
  const at = (from: number, to: number) => String.fromCharCode(...d.slice(from, to));
  return at(0, 4) === 'RIFF' && at(8, 12) === 'WEBP' ? 'image/webp' : undefined;
}

/** Attachment upload, download and removal on top of the record service (D-103). */
export function createFileService(
  model: SpecModel,
  records: RecordService,
  store: FileStore,
): FileService {
  function attachment(object: string, field: string): Field {
    const o = model.objects.find((x) => x.name === object);
    if (!o) throw new DataError(object, 'DA001', `object '${object}' is not in the spec`);
    const f = o.fields.find((x) => x.name === field);
    if (!f || f.type !== 'attachment')
      throw new DataError(`${object}.${field}`, 'DA002', `'${field}' is not an attachment field`, {
        hint: `attachment fields: ${
          o.fields
            .filter((x) => x.type === 'attachment')
            .map((x) => x.name)
            .join(', ') || 'none'
        }`,
      });
    return f;
  }

  const attachments = (object: string) =>
    new Set(
      model.objects
        .find((x) => x.name === object)
        ?.fields.filter((f) => f.type === 'attachment')
        .map((f) => f.name),
    );

  async function read(ctx: Ctx, object: string, id: string): Promise<Doc> {
    const doc = await records.get(ctx, object, id);
    if (!doc) throw new DataError(object, 'DA003', `record ${id} not found`);
    return doc;
  }

  function pick(f: Field, object: string, doc: Doc, fileId?: string): FileRef {
    const files = filesOf(doc[f.name]);
    const ref = fileId === undefined && !f.multiple ? files[0] : files.find((x) => x.id === fileId);
    if (!ref)
      throw new DataError(
        `${object}.${f.name}`,
        'DA003',
        fileId === undefined ? 'no file' : `file ${fileId} not found`,
        f.multiple && fileId === undefined ? { hint: 'name the file id in the path' } : {},
      );
    return ref;
  }

  /** Refuses a file that is too large or of a wrong type; its reference otherwise. */
  function accept(f: Field, target: string, file: Upload): FileRef {
    const max = f.max_size ?? DEFAULT_MAX_FILE_SIZE;
    if (file.data.byteLength > max)
      throw new DataError(
        target,
        'DA013',
        `file is ${formatSize(file.data.byteLength)}, the limit is ${formatSize(max)}`,
        { hint: 'upload a smaller file' },
      );
    if (!acceptsFile(f.accept ?? [], file.name, file.type))
      throw new DataError(target, 'DA013', `'${file.name}' (${file.type}) is not accepted`, {
        hint: `accepted: ${(f.accept ?? []).join(', ')}`,
      });
    return {
      id: uuidv7(),
      name: safeName(file.name),
      size: file.data.byteLength,
      type: MIME.test(file.type) ? file.type : 'application/octet-stream',
    };
  }

  return {
    async insert(ctx, object, values, files, opts) {
      const all: { key: string; data: Uint8Array }[] = [];
      const input = { ...values };
      for (const [field, list] of Object.entries(files)) {
        if (!list.length) continue;
        const f = attachment(object, field);
        const refs = list.map((file) => {
          const ref = accept(f, `${object}.${field}`, file);
          all.push({ key: fileKey(ctx, object, ref.id), data: file.data });
          return ref;
        });
        if (!f.multiple && refs.length > 1)
          throw new DataError(`${object}.${field}`, 'DA013', 'takes one file');
        input[field] = f.multiple ? refs : refs[0];
      }
      // A reference in the values would give the record a file of another one.
      for (const field of Object.keys(values))
        if (attachments(object).has(field))
          throw new DataError(`${object}.${field}`, 'DA013', 'files are uploaded, not named');
      return withFiles(store, { add: all }, () =>
        records.insert(ctx, object, input, { ...opts, files: true }),
      );
    },

    async upload(ctx, object, id, field, file) {
      const f = attachment(object, field);
      const ref = accept(f, `${object}.${field}`, file);
      const doc = await read(ctx, object, id);
      const old = filesOf(doc[f.name]);
      const value = f.multiple ? [...old, ref] : ref;
      const key = fileKey(ctx, object, ref.id);
      const drop = f.multiple ? [] : old.map((r) => fileKey(ctx, object, r.id));
      return withFiles(store, { add: [{ key, data: file.data }], drop }, () =>
        records.update(ctx, object, id, { [f.name]: value, version: doc.version }, { files: true }),
      );
    },

    async download(ctx, object, id, field, fileId, opts) {
      const f = attachment(object, field);
      const ref = pick(f, object, await read(ctx, object, id), fileId);
      if (opts?.small && PICTURE.test(ref.type)) {
        const data = await store.get(smallKey(fileKey(ctx, object, ref.id)));
        const small = data && smallType(data);
        if (small) return { ref, data, small };
      }
      const data = await store.get(fileKey(ctx, object, ref.id));
      if (!data)
        throw new DataError(`${object}.${field}`, 'DA003', `file ${ref.id} is missing in storage`);
      return { ref, data };
    },

    async putSmall(ctx, object, id, field, fileId, data) {
      const f = attachment(object, field);
      const target = `${object}.${field}`;
      const ref = pick(f, object, await read(ctx, object, id), fileId);
      await records.changeable(ctx, object, id, field);
      if (!PICTURE.test(ref.type)) throw new DataError(target, 'DA013', 'the file is no picture');
      if (data.byteLength > SMALL_MAX_BYTES)
        throw new DataError(
          target,
          'DA013',
          `file is ${formatSize(data.byteLength)}, the limit is ${formatSize(SMALL_MAX_BYTES)}`,
          { hint: 'make it smaller, 640 pixels are enough' },
        );
      if (!smallType(data))
        throw new DataError(target, 'DA013', 'a small picture is a JPEG or WebP file');
      const key = fileKey(ctx, object, ref.id);
      if (await store.get(smallKey(key))) return;
      // The picture may go while this is written; then the look at the noted files tells.
      await store.journal?.note([key]);
      await store.put(smallKey(key), data);
      const doc = await records.get(ctx, object, id);
      if (filesOf(doc?.[f.name]).some((x) => x.id === ref.id)) await store.journal?.settle([key]);
      else await store.delete(smallKey(key));
    },

    async remove(ctx, object, id, field, fileId) {
      const f = attachment(object, field);
      const doc = await read(ctx, object, id);
      const ref = pick(f, object, doc, fileId);
      const rest = filesOf(doc[f.name]).filter((x) => x.id !== ref.id);
      return withFiles(store, { drop: [fileKey(ctx, object, ref.id)] }, () =>
        records.update(
          ctx,
          object,
          id,
          { [f.name]: f.multiple ? rest : null, version: doc.version },
          { files: true },
        ),
      );
    },
  };
}
