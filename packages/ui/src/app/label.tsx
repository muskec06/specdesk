// SPDX-License-Identifier: AGPL-3.0-or-later
/** Labels on the screen and on paper (D-319): one label, a sheet of them, and its places. */
import type { SheetDef } from '@specdesk/spec/browser';
import { cn } from '../cn.js';
import { t } from '../i18n-more.js';
import type { Lang } from '../i18n.js';
import { labelLayout, labelPaper, type Box, type Paper } from '../model/label.js';
import type { PrintViewModel } from '../model/print.js';

const mm = (b: Box) => ({
  left: `${b.x}mm`,
  top: `${b.y}mm`,
  width: `${b.width}mm`,
  height: `${b.height}mm`,
});

function Label({ vm, box }: { vm: PrintViewModel; box: Box }) {
  const l = labelLayout(vm, box, globalThis.location.origin);
  return (
    <div
      data-label={vm.recordName}
      className="print-label absolute overflow-hidden"
      style={mm(box)}
    >
      <div
        className="absolute"
        style={{ ...mm(l.text), fontSize: `${l.font}pt`, lineHeight: `${l.line}mm` }}
      >
        {l.lines.map((x, i) => (
          <p key={i} className={cn('truncate', x.bold && 'font-semibold')}>
            {x.text}
          </p>
        ))}
      </div>
      {l.code ? (
        <svg
          role="img"
          aria-label={l.code.shape.text}
          viewBox={`0 0 ${l.code.shape.width} ${l.code.shape.height}`}
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          className="absolute"
          style={mm(l.code)}
        >
          <path d={l.code.shape.path} fill="#000" />
        </svg>
      ) : null}
    </div>
  );
}

/** One record on its label, or on place `first` of a sheet. */
export function LabelPage({
  vm,
  paper,
  first,
}: {
  vm: PrintViewModel;
  paper: Paper;
  first: number;
}) {
  const { page, places } = labelPaper(vm.label!, paper);
  return (
    <div
      data-print={vm.view}
      className="relative overflow-hidden"
      // A hair less than the page: rounding must not make a second one.
      style={{ width: `${page.width}mm`, height: `${page.height - 0.2}mm` }}
    >
      <Label vm={vm} box={places[first - 1] ?? places[0]!} />
    </div>
  );
}

/** The places of a sheet as they lie on the paper; a click says where the first label goes. */
export function SheetPlaces({
  sheet,
  first,
  count,
  lang,
  onFirst,
}: {
  sheet: SheetDef;
  first: number;
  count: number;
  lang: Lang;
  onFirst: (n: number) => void;
}) {
  return (
    <div
      role="group"
      aria-label={t('label.first', lang)}
      className="grid gap-1 rounded-sd-sm border border-border bg-surface-2 p-2"
      style={{ width: 180, gridTemplateColumns: `repeat(${sheet.columns}, minmax(0, 1fr))` }}
    >
      {Array.from({ length: sheet.columns * sheet.rows }, (_, i) => (
        <button
          key={i}
          type="button"
          aria-label={t('label.place', lang, { n: i + 1 })}
          aria-pressed={i + 1 === first}
          onClick={() => onFirst(i + 1)}
          className={cn(
            'cursor-pointer border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
            i + 1 >= first && i + 1 < first + count ? 'bg-accent' : 'bg-surface',
          )}
          style={{ height: `${Math.min(24, 200 / sheet.rows)}px` }}
        />
      ))}
    </div>
  );
}
