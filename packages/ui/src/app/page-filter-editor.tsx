// SPDX-License-Identifier: AGPL-3.0-or-later
import { humanize } from '@specdesk/spec/browser';
import { Input, NativeSelect } from '../components/fields.js';
import { cn } from '../cn.js';
import { t } from '../i18n-studio.js';
import type { PatchOp } from '../model/object-editor.js';
import type { PageInfo } from '../model/page-editor.js';
import {
  addFilterOps,
  filterableObjects,
  filterField,
  filterLabelOps,
  followFields,
  followOps,
  moveFilterOps,
  newFilters,
  removeFilterOps,
  startOps,
  startValues,
  type FilterRow,
} from '../model/page-filter-editor.js';
import { studioName } from '../model/studio-names.js';
import { Choice } from './choice.js';
import { useApp } from './context.js';
import { ItemButtons } from './item-buttons.js';
import { useObjectNames } from './new-fields.js';
import { useSpecModel } from './studio-draft.js';
import { CARD, HEAD, STACK } from './studio-parts.js';

/** The filters of a page: what they are called, start with and read in each object (faz-30/02b). */
export function FiltersEditor({
  info,
  add,
}: {
  info: PageInfo;
  add: (ops: PatchOp[] | string) => void;
}) {
  const { lang } = useApp();
  const model = useSpecModel();
  const objectName = useObjectNames();
  const offered = newFilters(info.blocks, info.filters, model.objects, lang, model.app.signals);
  if (!offered.length && !info.filters.length) return null;
  const name = t('studio.filters', lang);
  const more = t('studio.filter.add', lang);
  return (
    <div role="group" aria-label={name} className={cn(CARD, 'flex flex-col gap-3 text-sm')}>
      <div>
        <p className={HEAD} title="filters">
          {name}
        </p>
        <p className="text-xs text-muted">{t('studio.filters.hint', lang)}</p>
      </div>
      {info.filters.map((f) => (
        <FilterCard key={f.name} row={f} info={info} add={add} />
      ))}
      {offered.length ? (
        <NativeSelect
          aria-label={more}
          value=""
          onChange={(e) => {
            const f = offered.find((x) => x.name === e.target.value);
            if (f) add(addFilterOps(info.name, info.filters, f));
          }}
          className="w-auto min-w-56 self-start"
        >
          <option value="">{more}</option>
          {offered.map((f) => (
            <option key={f.name} value={f.name}>
              {f.text} ({Object.keys(f.set.on).map(objectName).join(', ')})
            </option>
          ))}
        </NativeSelect>
      ) : null}
    </div>
  );
}

function FilterCard({
  row,
  info,
  add,
}: {
  row: FilterRow;
  info: PageInfo;
  add: (ops: PatchOp[] | string) => void;
}) {
  const { lang } = useApp();
  const { objects, app } = useSpecModel();
  const objectName = useObjectNames();
  const field = filterField(row, objects, lang);
  const starts = startValues(field, lang);
  // Also objects the file names and no block shows, so that they can be taken out.
  const names = [
    ...new Set([
      ...filterableObjects(info.blocks, objects, app.signals).map((x) => x.def.name),
      ...row.on.map(([o]) => o),
    ]),
  ];
  const shown = row.text.label || row.text.labelFallback || field?.label || humanize(row.name);
  return (
    <div
      role="group"
      aria-label={shown}
      className="flex flex-col gap-2 border-t border-border pt-3"
    >
      <div className="flex items-center gap-2">
        <span className="flex-1 font-semibold">
          {shown} <code className="text-xs font-normal text-muted">?{row.name}=</code>
        </span>
        <ItemButtons
          name={shown}
          lang={lang}
          onMove={(by) => add(moveFilterOps(info.name, row.name, by))}
          onRemove={() => add(removeFilterOps(info.name, info.filters, row.name))}
        />
      </div>
      {row.problems.map((p, i) => (
        <p key={i} className="text-danger">
          <span className="font-mono">{p.code}</span> {p.message}{' '}
          <span className="text-muted">{p.hint}</span>
        </p>
      ))}
      <div className="flex flex-wrap items-start gap-3">
        <label className={STACK}>
          {studioName('set', 'label', lang)}
          <Input
            aria-label={`${shown} ${studioName('set', 'label', lang)}`}
            defaultValue={row.text.label}
            placeholder={row.text.labelFallback || field?.label || humanize(row.name)}
            onBlur={(e) => add(filterLabelOps(info.name, row, e.target.value, lang))}
            className="w-44"
          />
        </label>
        {starts.length || row.default ? (
          <label className={STACK}>
            {t('studio.filter.start', lang)}
            <Choice
              name={`${shown} ${t('studio.filter.start', lang)}`}
              value={row.default}
              options={starts.map((x) => x.value)}
              show={(v) => starts.find((x) => x.value === v)?.label ?? v}
              empty="—"
              onChange={(v) => add(startOps(info.name, row, v, field))}
            />
          </label>
        ) : null}
        {names.map((object) => {
          const value = row.on.find(([o]) => o === object)?.[1] ?? '';
          const fields = followFields(row, object, objects, lang);
          return fields.length || value ? (
            <label key={object} className={STACK}>
              {objectName(object)}
              <Choice
                name={`${shown} ${objectName(object)}`}
                value={value}
                options={fields.map((f) => f.name)}
                show={(v) => fields.find((f) => f.name === v)?.label ?? v}
                empty={t('studio.filter.not', lang)}
                onChange={(v) => add(followOps(info.name, row, object, v, objects, lang))}
              />
            </label>
          ) : null;
        })}
      </div>
    </div>
  );
}
