// SPDX-License-Identifier: AGPL-3.0-or-later
import { WATCH_FOR } from '@specdesk/spec/browser';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { t } from '../i18n-studio.js';
import { roleLabel } from '../model/role-label.js';
import type { WatchSetting } from '../model/view-editor-paper.js';
import { useApp } from './context.js';

const TIMES = ['30m', '1h', '2h', '4h', '1d', '3d', '7d'];
const UNITS = { m: 'minute', h: 'hour', d: 'day' };
/** `2h`: "2 hours". */
const inWords = (time: string, lang: string) => {
  const [, n, unit] = WATCH_FOR.exec(time) ?? [];
  return n
    ? new Intl.NumberFormat(lang, {
        style: 'unit',
        unit: UNITS[unit as keyof typeof UNITS],
        unitDisplay: 'long',
      }).format(Number(n))
    : time;
};

/** Who is told when a number passes its limit, after how long, and when it is over (D-310). */
export function WatchEditor({
  name,
  watch = {},
  onChange,
}: {
  name: string;
  watch: WatchSetting | undefined;
  onChange: (watch: WatchSetting | undefined) => void;
}) {
  const { model, lang } = useApp();
  const to = [watch.to ?? []].flat();
  const called = (r: string) => roleLabel(r, model.app, lang);
  const set = (change: { for?: string | undefined; back?: number | undefined }) =>
    onChange(
      Object.fromEntries(
        Object.entries({ ...watch, ...change }).filter(([, v]) => v !== undefined),
      ) as WatchSetting,
    );
  return (
    <details className="w-full">
      <summary className="cursor-pointer text-xs text-muted touch:py-3.5">
        {t('studio.watch', lang)}
        {to.length ? ` (${to.map(called).join(', ')})` : ''}
      </summary>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-1">
        {model.app.roles.map((r) => (
          <label key={r} className="flex items-center gap-2 touch:min-h-11">
            <Checkbox
              aria-label={`${name}: ${t('studio.watch', lang)}, ${called(r)}`}
              checked={to.includes(r)}
              onCheckedChange={(on) => {
                const next = model.app.roles.filter((x) =>
                  x === r ? on === true : to.includes(x),
                );
                onChange(next.length ? { ...watch, to: next } : undefined);
              }}
            />
            {called(r)}
          </label>
        ))}
        {to.length ? (
          <>
            <label className="flex items-center gap-2">
              {t('studio.watchFor', lang)}
              <NativeSelect
                aria-label={`${name}: ${t('studio.watchFor', lang)}`}
                className="w-auto min-w-28"
                value={watch.for ?? ''}
                onChange={(e) => set({ for: e.target.value || undefined })}
              >
                <option value="">—</option>
                {[...new Set([...TIMES, ...(watch.for ? [watch.for] : [])])].map((x) => (
                  <option key={x} value={x}>
                    {inWords(x, lang)}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="flex items-center gap-2">
              {t('studio.watchBack', lang)}
              <Input
                key={watch.back}
                aria-label={`${name}: ${t('studio.watchBack', lang)}`}
                type="number"
                min={0}
                step="any"
                defaultValue={watch.back}
                className="w-28"
                onBlur={(e) => {
                  const v = e.target.value === '' ? undefined : Number(e.target.value);
                  if (v !== watch.back && !(v !== undefined && v <= 0)) set({ back: v });
                }}
              />
            </label>
          </>
        ) : null}
      </div>
    </details>
  );
}
