// SPDX-License-Identifier: AGPL-3.0-or-later
/** What a label is downloaded as: a PDF, or ZPL for a label printer (D-341). */
import { useState } from 'react';
import { NativeSelect } from '../components/fields.js';
import type { Lang } from '../i18n.js';
import { t } from '../i18n-more.js';

const KEY = 'specdesk.label-output';
const DPI = [203, 300];

/** Dots an inch, or undefined for a PDF; a browser stands beside one printer, so it is kept. */
export function useLabelOutput(): [number | undefined, (dpi: number | undefined) => void] {
  const [dpi, setDpi] = useState(() => {
    const kept = Number(globalThis.localStorage?.getItem(KEY));
    return DPI.includes(kept) ? kept : undefined;
  });
  return [
    dpi,
    (next) => {
      setDpi(next);
      if (next) globalThis.localStorage?.setItem(KEY, String(next));
      else globalThis.localStorage?.removeItem(KEY);
    },
  ];
}

export function LabelOutput({
  lang,
  dpi,
  onChange,
  className,
}: {
  lang: Lang;
  dpi: number | undefined;
  onChange: (dpi: number | undefined) => void;
  className?: string;
}) {
  return (
    <label className={className}>
      {t('label.output', lang)}
      <NativeSelect
        value={dpi ?? ''}
        onChange={(e) => onChange(Number(e.target.value) || undefined)}
        className="w-auto"
      >
        <option value="">PDF</option>
        {DPI.map((n) => (
          <option key={n} value={n}>
            {t('label.zpl', lang, { n })}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
}
