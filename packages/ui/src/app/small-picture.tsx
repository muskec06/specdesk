// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Pictures of records in cards, lists and form tiles (D-346). The server has no program for
 * pictures: the browser that uploads one makes the small version, and for those that came by the
 * API or an import the browser that first loads one large, of somebody who may change the record.
 */
import { can, mayWriteField, type FileRef } from '@specdesk/spec/browser';
import type { AppSource } from '../model/source.js';
import { useApp } from './context.js';

/** The longer side: a card on a phone, sharp enough on its screen. */
const SIDE = 640;
/** What the server takes (SMALL_MAX_BYTES); a file under it needs no small version. */
const BYTES = 80 * 1024;

/** A browser may answer with noise instead of what was drawn, against tracking. */
function drawsTruly(): boolean {
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgb(200, 100, 50)';
  g.fillRect(0, 0, 8, 8);
  const d = g.getImageData(0, 0, 8, 8).data;
  return d.every((v, i) => Math.abs(v - [200, 100, 50, 255][i % 4]!) <= 3);
}

const encode = (c: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((done) => c.toBlob(done, type, quality));

function drawn(img: HTMLImageElement, side: number, ground?: string): HTMLCanvasElement {
  const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * k));
  c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  if (ground) {
    g.fillStyle = ground;
    g.fillRect(0, 0, c.width, c.height);
  }
  g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

/** The small version of a loaded picture; none when this browser cannot make one. */
async function smallOf(img: HTMLImageElement): Promise<Blob | undefined> {
  if (!img.naturalWidth || !drawsTruly()) return undefined;
  for (const [side, quality] of [
    [SIDE, 0.75],
    [SIDE, 0.5],
    [SIDE / 2, 0.5],
  ] as const) {
    let blob = await encode(drawn(img, side), 'image/webp', quality);
    // Safari writes no WebP, and JPEG knows no transparency.
    if (blob?.type !== 'image/webp')
      blob = await encode(drawn(img, side, '#fff'), 'image/jpeg', quality);
    if (blob && blob.size <= BYTES) return blob;
  }
  return undefined;
}

/** Asked for once in a page, whatever came of it; one at a time, as each fills the memory. */
const asked = new Set<string>();
let turn: Promise<void> = Promise.resolve();

function offer(
  source: AppSource,
  at: { object: string; id: string; field: string; file: string },
  make: () => Promise<Blob | undefined>,
): Promise<void> {
  if (!source.putSmall || asked.has(at.file)) return Promise.resolve();
  asked.add(at.file);
  turn = turn.then(async () => {
    try {
      const small = await make();
      if (small) await source.putSmall!(at.object, at.id, at.field, at.file, small);
    } catch {
      // Without it the picture itself is shown, as before.
    }
  });
  return turn;
}

/** After an upload: made from the file at hand, so that the page need not load it again. */
export function offerSmall(
  source: AppSource,
  at: { object: string; id: string; field: string; file: string },
  file: File,
): Promise<void> {
  if (!/^image\/(png|jpe?g|gif|webp|avif)$/.test(file.type) || file.size <= BYTES)
    return Promise.resolve();
  return offer(source, at, async () => {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return await smallOf(img);
    } finally {
      URL.revokeObjectURL(url);
    }
  });
}

/** Its small version, or the picture itself while there is none. */
export function SmallPicture({
  object,
  id,
  field,
  file,
  multiple,
  alt,
  className,
}: {
  object: string;
  id: string;
  field: string;
  file: Pick<FileRef, 'id' | 'size'>;
  /** The field holds several files. */
  multiple: boolean;
  alt: string;
  className: string;
}) {
  const { source, model, me } = useApp();
  const src = source.fileUrl?.(object, id, field, multiple ? file.id : undefined, file.id);
  if (!src) return null;
  const mayGive = () => {
    const def = model.objects.find((o) => o.name === object);
    const f = def?.fields.find((x) => x.name === field);
    return (
      !!def && !!f && can(def, me.roles, 'update') && !f.readonly && mayWriteField(f, me.roles)
    );
  };
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      className={className}
      onLoad={(e) => {
        const img = e.currentTarget;
        const large = Math.max(img.naturalWidth, img.naturalHeight) > SIDE && file.size > BYTES;
        if (large && mayGive())
          void offer(source, { object, id, field, file: file.id }, () => smallOf(img));
      }}
    />
  );
}
