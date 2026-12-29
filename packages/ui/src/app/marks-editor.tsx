// SPDX-License-Identifier: AGPL-3.0-or-later
import { MARK_TONES, parseLimit, PEERS, type Marks } from '@specdesk/spec/browser';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { t } from '../i18n-studio.js';
import { useApp } from './context.js';
import { HEAD, useFieldName } from './studio-parts.js';

/** Limits of a number and its bar (D-298). */
export function MarksEditor({
  name,
  title,
  marks = {},
  bar = true,
  peers = false,
  onChange,
}: {
  name: string;
  /** Said in the heading where several stand below each other. */
  title?: string;
  marks: Marks | undefined;
  /** Whether it can have a bar. */
  bar?: boolean;
  /** Whether others stand beside it that it can be compared with (D-338). */
  peers?: boolean;
  onChange: (marks: Marks | undefined) => void;
}) {
  const { lang } = useApp();
  const set = (change: Partial<Record<keyof Marks, string | true | undefined>>) => {
    const next = Object.fromEntries(
      Object.entries({ ...marks, ...change }).filter(([, v]) => v !== undefined),
    ) as Marks;
    onChange(Object.keys(next).length ? next : undefined);
  };
  return (
    // A page starts over with every change: what was just picked must not fold away.
    <details className="w-full" open={!bar && Object.keys(marks).length > 0}>
      <summary className="cursor-pointer text-xs text-muted touch:py-3.5">
        {title ? `${title} · ` : ''}
        {t(bar ? 'studio.marks' : 'studio.signal.limits', lang)}
        {Object.keys(marks).length ? ` (${Object.keys(marks).length})` : ''}
      </summary>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-1">
        {MARK_TONES.map((tone) => {
          const l = parseLimit(marks[tone] ?? '');
          const op = l ? `${l.above ? '>' : '<'}${l.equal ? '=' : ''}` : '';
          const word = t(`studio.mark.${tone}`, lang);
          return (
            <span key={tone} className="flex items-center gap-2">
              {word}
              <NativeSelect
                aria-label={`${name}: ${word}`}
                className="w-auto min-w-20"
                value={op}
                onChange={(e) =>
                  set({ [tone]: e.target.value ? `${e.target.value}${l?.n ?? 0}` : undefined })
                }
              >
                <option value="">—</option>
                {['>', '>=', '<', '<='].map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </NativeSelect>
              {l ? (
                <Input
                  key={l.n}
                  aria-label={`${name}: ${word}, ${t('studio.markLimit', lang)}`}
                  type="number"
                  step="any"
                  defaultValue={l.n}
                  className="w-28"
                  onBlur={(e) => {
                    const next = `${op}${e.target.value}`;
                    if (parseLimit(next) && next !== `${op}${l.n}`) set({ [tone]: next });
                  }}
                />
              ) : null}
            </span>
          );
        })}
        {(peers ? (['below_peers', 'above_peers'] as const) : []).map((key) => {
          const word = t(`studio.mark.${key}`, lang);
          const now = marks[key]?.replace(/ ?%$/, '') ?? '';
          return (
            <label key={key} className="flex items-center gap-2">
              {word}
              <Input
                key={now}
                aria-label={`${name}: ${word}`}
                type="number"
                min={0}
                max={999}
                step="any"
                defaultValue={now}
                className="w-20"
                onBlur={(e) => {
                  const next = e.target.value && `${Number(e.target.value)}%`;
                  if (next === (marks[key] ?? '') || (next && !PEERS.test(next))) return;
                  set({ [key]: next || undefined });
                }}
              />
            </label>
          );
        })}
        {bar ? (
          <label className="flex items-center gap-2 touch:min-h-11">
            <Checkbox
              aria-label={`${name}: ${t('studio.markBar', lang)}`}
              checked={!!marks.bar}
              onCheckedChange={(v) => set({ bar: v === true ? true : undefined })}
            />
            {t('studio.markBar', lang)}
          </label>
        ) : null}
      </div>
    </details>
  );
}

/** The marks of a list, by its number columns (D-299). */
export function ListMarks({
  columns,
  marks,
  onChange,
}: {
  columns: string[];
  marks: Record<string, Marks>;
  onChange: (marks: Record<string, Marks>) => void;
}) {
  const { lang } = useApp();
  const text = useFieldName();
  if (!columns.length) return null;
  return (
    <div className="flex flex-col gap-1">
      <span className={HEAD}>{t('studio.listMarks', lang)}</span>
      {columns.map((f) => (
        <MarksEditor
          key={f}
          name={text(f)}
          title={text(f)}
          marks={marks[f]}
          onChange={(m) =>
            onChange({
              ...Object.fromEntries(Object.entries(marks).filter(([k]) => k !== f)),
              ...(m ? { [f]: m } : {}),
            })
          }
        />
      ))}
    </div>
  );
}

/** Which number columns of a list have their sum below (D-305). */
export function ListTotals({
  columns,
  totals,
  onChange,
}: {
  columns: string[];
  totals: string[];
  onChange: (totals: string[]) => void;
}) {
  const { lang } = useApp();
  const text = useFieldName();
  if (!columns.length) return null;
  return (
    <div role="group" aria-label={t('studio.listTotals', lang)} className="flex flex-col gap-1">
      <span className={HEAD}>{t('studio.listTotals', lang)}</span>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {columns.map((f) => (
          <label key={f} className="flex items-center gap-2 py-1 text-sm">
            <Checkbox
              checked={totals.includes(f)}
              onCheckedChange={(v) =>
                onChange(columns.filter((c) => (c === f ? v === true : totals.includes(c))))
              }
            />
            {text(f)}
          </label>
        ))}
      </div>
    </div>
  );
}
