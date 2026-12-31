// SPDX-License-Identifier: AGPL-3.0-or-later
import { FILTER_VALUES, type PageDef } from '@specdesk/spec/browser';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Input, NativeSelect } from '../components/fields.js';
import { t } from '../i18n-more.js';
import {
  chooseFilter,
  pageFilters,
  periodDays,
  resetFilters,
  type PageFilterModel,
} from '../model/page-filters.js';
import type { PickModel } from '../model/picks.js';
import { useApp } from './context.js';
import { LinkPicker, type Picked } from './link-picker.js';

const DAYS = '..';

/** The filters of a page: every choice goes to the address, and from there to all blocks. */
export function PageFilters({
  page,
  query,
  shown,
  onChange,
}: {
  page: PageDef;
  query: string;
  /** The filters as the blocks on screen have them, with the names of picked records. */
  shown: PageFilterModel[] | undefined;
  onChange: (query: string) => void;
}) {
  const { model, me, lang } = useApp();
  const o = { lang, roles: me.roles, userId: me.user.id };
  const [picked, setPicked] = useState<Picked>();
  const filters = pageFilters(model, page, query, o);
  if (!filters.length) return null;
  /** The values of a text are known when the blocks are; until then there is the chosen one. */
  const optionsOf = (f: PageFilterModel) => {
    if (f.kind !== 'value') return f.options ?? [];
    const known = shown?.find((x) => x.name === f.name)?.options ?? [];
    return !f.value || known.some((x) => x.value === f.value)
      ? known
      : [...known, { value: f.value, label: f.value }];
  };
  const nameOf = (f: PageFilterModel) =>
    !f.value
      ? ''
      : picked?.id === f.value
        ? picked.title
        : (shown?.find((x) => x.name === f.name && x.value === f.value)?.text ?? '');

  return (
    <div
      role="group"
      aria-label={t('filter.label', lang)}
      className="flex flex-wrap items-end gap-x-4 gap-y-2"
    >
      {filters.map((f) => {
        const id = `page-filter-${f.name}`;
        const choose = (value: string) => onChange(chooseFilter(page, query, f.name, value));
        return (
          <div key={f.name} className="flex min-w-0 flex-col gap-1 max-sm:w-full">
            <label htmlFor={id} className="text-xs text-muted">
              {f.label}
            </label>
            {f.kind === 'link' ? (
              <div className="w-60 max-sm:w-full">
                <LinkPicker
                  id={id}
                  target={f.to!}
                  value={f.value || null}
                  text={nameOf(f)}
                  placeholder={t('filter.all', lang)}
                  onPick={(p) => {
                    setPicked(p ?? undefined);
                    choose(p?.id ?? '');
                  }}
                  lang={lang}
                />
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <NativeSelect
                  id={id}
                  className="w-52 max-sm:w-full"
                  value={f.kind === 'period' && f.value.includes(DAYS) ? DAYS : f.value}
                  onChange={(e) => {
                    const { value } = e.target;
                    if (f.kind !== 'period' || value !== DAYS) return choose(value);
                    const { from, to } = periodDays(f.value, model, o);
                    choose(from + DAYS + to);
                  }}
                >
                  <option value="">{t('filter.all', lang)}</option>
                  {optionsOf(f).map((x) => (
                    <option key={x.value} value={x.value}>
                      {x.label}
                    </option>
                  ))}
                  {shown?.some((x) => x.name === f.name && x.more) ? (
                    <option disabled>{t('filter.most', lang, { n: FILTER_VALUES })}</option>
                  ) : null}
                  {f.kind === 'period' ? (
                    <option value={DAYS}>{t('filter.days', lang)}</option>
                  ) : null}
                </NativeSelect>
                {f.kind === 'period' && f.value.includes(DAYS) ? (
                  <Days label={f.label} value={f.value} onChange={choose} />
                ) : null}
              </div>
            )}
          </div>
        );
      })}
      {filters.some((f) => f.set) ? (
        <Button size="sm" variant="ghost" onClick={() => onChange(resetFilters(page, query))}>
          {t('filter.reset', lang)}
        </Button>
      ) : null}
    </div>
  );
}

/** Two days, both included. A day still being typed changes nothing. */
function Days({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { lang } = useApp();
  const [days, setDays] = useState(() => value.split(DAYS) as [string, string]);
  const [last, setLast] = useState(value);
  if (last !== value) {
    setLast(value);
    setDays(value.split(DAYS) as [string, string]);
  }
  const [from, to] = days;
  const next = from + DAYS + to;
  useEffect(() => {
    if (next === value || from < '1900' || to < '1900' || from > to) return;
    const h = setTimeout(() => onChange(next), 500);
    return () => clearTimeout(h);
  }, [next, value, from, to, onChange]);
  return (
    <>
      <Input
        type="date"
        className="w-40"
        aria-label={t('filter.from', lang, { filter: label })}
        value={from}
        max={to}
        onChange={(e) => setDays([e.target.value, to])}
      />
      <span aria-hidden="true">–</span>
      <Input
        type="date"
        className="w-40"
        aria-label={t('filter.to', lang, { filter: label })}
        value={to}
        min={from}
        onChange={(e) => setDays([from, e.target.value])}
      />
    </>
  );
}

/**
 * What part of a chart the page is narrowed to (faz-30/03). It is there before anything is chosen,
 * so that a choice does not move the chart from under the pointer, and stays in sight below.
 */
export function PickLine({ pick, onClear }: { pick: PickModel | undefined; onClear: () => void }) {
  const { lang } = useApp();
  return (
    <div
      className={cn(
        '-my-2 flex min-h-9 items-center gap-x-3 text-sm touch:min-h-11',
        pick && 'sticky top-2 z-10 rounded-sd bg-accent-soft px-3',
      )}
    >
      <span role="status" className={pick ? 'truncate font-medium' : 'text-xs text-muted'}>
        {pick ? (
          <>
            {/* A phone has room for the part alone. */}
            <span className="max-sm:sr-only">{t('pick.chosen', lang)} </span>
            {pick.text}
          </>
        ) : (
          t('pick.hint', lang)
        )}
      </span>
      {pick ? (
        <>
          <Link to={pick.href} className="sd-tap shrink-0 text-xs text-accent hover:underline">
            {t('dash.open', lang)}
          </Link>
          <Button size="sm" variant="ghost" className="ml-auto shrink-0" onClick={onClear}>
            {t('pick.clear', lang)}
          </Button>
        </>
      ) : null}
    </div>
  );
}
