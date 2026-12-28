// SPDX-License-Identifier: AGPL-3.0-or-later
/** A QR code or barcode as it is scanned (D-312); nothing where it cannot be drawn. */
import { cn } from '../cn.js';
import { codeShape, codeSize, type CodeModel } from '../model/codes.js';

export function CodePicture({
  code,
  caption,
}: {
  code: CodeModel;
  /** Where its text stands; none where the value is there already. */
  caption?: 'under' | 'beside';
}) {
  const shape = codeShape(code, globalThis.location.origin);
  if (!shape) return null;
  const size = codeSize(code, shape);
  return (
    <figure
      className={cn(
        'flex max-w-full gap-1 self-start',
        caption === 'beside' ? 'items-center gap-3' : 'flex-col',
      )}
    >
      {/* Dark on white in both themes: many readers do not take it the other way round. */}
      <svg
        role="img"
        aria-label={shape.text}
        viewBox={`0 0 ${shape.width} ${shape.height}`}
        shapeRendering="crispEdges"
        className="max-w-full bg-white"
        style={{ width: `${size.width}mm` }}
      >
        <path d={shape.path} fill="#000" />
      </svg>
      {caption ? (
        <figcaption
          className={
            caption === 'beside' ? 'text-xs break-all' : 'text-center text-[8px] break-all'
          }
          style={caption === 'beside' ? undefined : { width: `${size.width}mm` }}
        >
          {shape.text}
        </figcaption>
      ) : null}
    </figure>
  );
}
