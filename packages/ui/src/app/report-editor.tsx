// SPDX-License-Identifier: AGPL-3.0-or-later
import { parseMeasure, yearGroup, type Marks } from '@specdesk/spec/browser';
import { Button } from '../components/button.js';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { t } from '../i18n-studio.js';
import { condFields } from '../model/conditions.js';
import { allRows, type FarRow, type FieldRow, type PatchOp } from '../model/object-editor.js';
import { studioName } from '../model/studio-names.js';
import {
  GROUP_TYPES,
  GROUP_UNITS,
  groupRef,
  measureLabel,
  NUMBER_TYPES,
  REPORT_GROUPS_MAX,
  reportFooterOps,
  reportOps,
  reportSignOps,
  SIGN_MAX,
  type ReportGroupSetting,
  type ReportMeasureSetting,
  type ReportSettings,
} from '../model/view-editor-paper.js';
import { sortKeys, sortText } from '../model/view-editor.js';
import { ConditionEditor } from './condition-editor.js';
import { useApp } from './context.js';
import { WatchEditor } from './watch-editor.js';
import { MarksEditor } from './marks-editor.js';
import { MeasureEditor } from './measure-editor.js';
import { FieldList } from './field-list.js';
import { SortEditor } from './sort-editor.js';
import { HEAD, RowButton, STACK, useFieldName } from './studio-parts.js';

/** Without a limit there is nothing to be told of (VW020). */
const canWatch = (m: Marks | undefined): boolean =>
  !!(m?.danger ?? m?.warning ?? m?.below_peers ?? m?.above_peers);

/** Groups, measures, sort, filter, totals and chart of a report view (Phase 8/06b). */
export function ReportEditor({
  view,
  settings,
  rows,
  far,
  states,
  onOps,
}: {
  view: string;
  settings: ReportSettings;
  rows: FieldRow[];
  far: FarRow[];
  /** Of the workflow: the steps a funnel can have; none without one. */
  states: string[];
  onOps: (ops: PatchOp[]) => void;
}) {
  const { lang } = useApp();
  const text = useFieldName();
  /** A group or measure in words: `Sum: Price`, `Due: Month`. */
  const keyText = (key: string): string => {
    const own = m.find((x) => x.measure === key);
    if (own && labelText(own)) return labelText(own);
    const f = parseMeasure(key);
    if (!f || (f.where ?? f.of ?? f.minus)) return own ? key : text(key);
    return f.field
      ? `${studioName('fn', f.fn, lang)}: ${text(f.field)}`
      : studioName('fn', f.fn, lang);
  };
  // Columns of a child table count its rows (`lines.quantity`).
  const every = allRows(rows);
  const typeOf = (f: string) =>
    every.find((r) => r.ref === f)?.type ?? far.find((r) => r.ref === f)?.field.type ?? '';
  const groupable = [
    ...every.filter((r) => GROUP_TYPES.includes(r.type)),
    ...far.filter((r) => GROUP_TYPES.includes(r.field.type)),
  ].map((r) => r.ref);
  const numbers = every.filter((r) => NUMBER_TYPES.includes(r.type)).map((r) => r.ref);
  /** Of the record itself: a scatter chart has a dot for each. */
  const own = rows.filter((r) => NUMBER_TYPES.includes(r.type)).map((r) => r.ref);
  const conditions = condFields(rows, lang);
  const groups = (next: ReportGroupSetting[]) =>
    onOps(reportOps(view, settings, { groupBy: next }));
  const measures = (next: ReportMeasureSetting[]) =>
    onOps(reportOps(view, settings, { measures: next }));
  const withCur = (list: string[], cur: string) =>
    cur && !list.includes(cur) ? [cur, ...list] : list;
  const g = settings.groupBy;
  const m = settings.measures;
  const labelText = (x: ReportMeasureSetting) =>
    typeof x.label === 'object' ? (x.label[lang] ?? '') : (x.label ?? '');
  return (
    <div className="flex flex-col gap-3 text-sm">
      <fieldset className="flex flex-col gap-1">
        <legend className={HEAD}>{t('studio.groupBy', lang)}</legend>
        {g.map((x, i) => {
          const n = i + 1;
          const date = ['date', 'datetime'].includes(typeOf(x.field));
          return (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <NativeSelect
                aria-label={t('studio.groupField', lang, { n })}
                className="w-auto min-w-44"
                value={x.field}
                onChange={(e) =>
                  groups(g.map((y, j) => (j === i ? { field: e.target.value, by: '' } : y)))
                }
              >
                {withCur(groupable, x.field).map((f) => (
                  <option key={f} value={f}>
                    {text(f)}
                  </option>
                ))}
              </NativeSelect>
              {date ? (
                <NativeSelect
                  aria-label={t('studio.groupUnit', lang, { n })}
                  className="w-auto min-w-44"
                  value={x.by}
                  onChange={(e) =>
                    groups(g.map((y, j) => (j === i ? { ...y, by: e.target.value } : y)))
                  }
                >
                  <option value="">{t('studio.noUnit', lang)}</option>
                  {GROUP_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {studioName('value', u, lang)}
                    </option>
                  ))}
                </NativeSelect>
              ) : null}
              <RowButton
                does="remove"
                label={t('studio.removeReportGroup', lang, { n })}
                onClick={() => groups(g.filter((_, j) => j !== i))}
              />
            </div>
          );
        })}
        <div>
          <Button
            size="sm"
            variant="secondary"
            disabled={g.length >= REPORT_GROUPS_MAX || !groupable.length}
            onClick={() => {
              const f = groupable.find((x) => !g.some((y) => y.field === x)) ?? groupable[0]!;
              groups([
                ...g,
                { field: f, by: ['date', 'datetime'].includes(typeOf(f)) ? 'month' : '' },
              ]);
            }}
          >
            {t('studio.addReportGroup', lang)}
          </Button>
        </div>
      </fieldset>
      {g.length > 1 ? (
        <label className={STACK}>
          {t('studio.across', lang)}
          <NativeSelect
            value={settings.columns}
            onChange={(e) => onOps(reportOps(view, settings, { columns: e.target.value }))}
            className="w-auto min-w-40 self-start"
          >
            <option value="">{t('studio.acrossNone', lang)}</option>
            {g.map((x) => (
              <option key={`${x.field}:${x.by}`} value={groupRef(g, x)}>
                {groupRef(g, x) === x.field
                  ? text(x.field)
                  : `${text(x.field)} · ${studioName('value', x.by, lang)}`}
              </option>
            ))}
          </NativeSelect>
        </label>
      ) : null}
      <fieldset className="flex flex-col gap-1">
        <legend className={HEAD}>{t('studio.measures', lang)}</legend>
        {m.map((x, i) => {
          const n = i + 1;
          const set = (measure: string) =>
            measures(m.map((y, j) => (j === i ? { ...y, measure } : y)));
          return (
            <div key={`${i}-${x.measure}`} className="flex flex-wrap items-center gap-2">
              <MeasureEditor
                name={t('studio.measureFn', lang, { n })}
                fieldName={t('studio.measureField', lang, { n })}
                value={x.measure}
                numbers={numbers}
                conditions={conditions}
                onChange={set}
              />
              <Input
                aria-label={t('studio.measureLabel', lang, { n })}
                defaultValue={labelText(x)}
                placeholder={keyText(x.measure)}
                className="w-40"
                onBlur={(e) =>
                  e.target.value.trim() !== labelText(x) &&
                  measures(m.map((y, j) => (j === i ? measureLabel(y, e.target.value, lang) : y)))
                }
              />
              {/* Both go along months or quarters. */}
              {(['running', 'before'] as const).map((key) =>
                x[key] || yearGroup(g) >= 0 ? (
                  <label key={key} className="flex items-center gap-2 touch:min-h-11">
                    <Checkbox
                      checked={!!x[key]}
                      aria-label={`${t('studio.measureFn', lang, { n })}: ${t(`studio.${key}`, lang)}`}
                      onCheckedChange={(v) => {
                        const next = { ...x };
                        if (key === 'running') {
                          if (v === true) next.running = true;
                          else delete next.running;
                        } else if (v === true) next.before = 'year';
                        else delete next.before;
                        measures(m.map((y, j) => (j === i ? next : y)));
                      }}
                    />
                    {t(`studio.${key}`, lang)}
                  </label>
                ) : null,
              )}
              <RowButton
                does="remove"
                label={t('studio.removeMeasure', lang, { n })}
                disabled={m.length < 2}
                onClick={() => measures(m.filter((_, j) => j !== i))}
              />
              <MarksEditor
                name={t('studio.measureFn', lang, { n })}
                marks={x.marks}
                peers={!x.running}
                onChange={(marks) => {
                  const next = { ...x };
                  delete next.marks;
                  if (!canWatch(marks)) delete next.watch;
                  measures(
                    m.map((y, j) => (j === i ? { ...next, ...(marks ? { marks } : {}) } : y)),
                  );
                }}
              />
              {canWatch(x.marks) ? (
                <WatchEditor
                  name={t('studio.measureFn', lang, { n })}
                  watch={x.watch}
                  onChange={(watch) => {
                    const next = { ...x };
                    delete next.watch;
                    measures(
                      m.map((y, j) => (j === i ? { ...next, ...(watch ? { watch } : {}) } : y)),
                    );
                  }}
                />
              ) : null}
            </div>
          );
        })}
        <div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              measures([...m, { measure: numbers[0] ? `sum:${numbers[0]}` : 'count' }])
            }
          >
            {t('studio.addMeasure', lang)}
          </Button>
        </div>
      </fieldset>
      <SortEditor
        sort={sortKeys(settings.sort)}
        // A comma parts the sort keys, so a measure with one cannot be a key.
        fields={[...g.map((x) => x.field), ...m.map((x) => x.measure)].filter(
          (x) => !x.includes(','),
        )}
        system={false}
        show={keyText}
        onChange={(v) => onOps(reportOps(view, settings, { sort: sortText(v) }))}
      />
      <ConditionEditor
        label={t('studio.filter', lang)}
        value={settings.filter}
        fields={conditions}
        onChange={(filter) => onOps(reportOps(view, settings, { filter }))}
      />
      <label className="flex items-center gap-2">
        <Checkbox
          checked={settings.totals}
          onCheckedChange={(v) => onOps(reportOps(view, settings, { totals: v === true }))}
        />
        {t('studio.totals', lang)}
      </label>
      <label className={STACK}>
        {t('studio.reportFooter', lang)}
        <Input
          defaultValue={settings.footer.label}
          placeholder={settings.footer.labelFallback}
          onBlur={(e) => onOps(reportFooterOps(view, settings, e.target.value, lang))}
          className="w-80"
        />
      </label>
      <fieldset className="flex flex-wrap items-center gap-2">
        <legend className={HEAD}>{t('studio.reportSign', lang)}</legend>
        {[...settings.sign, undefined].slice(0, SIGN_MAX).map((s, i) => (
          <Input
            key={i}
            aria-label={t('studio.reportSignN', lang, { n: i + 1 })}
            defaultValue={s?.label ?? ''}
            placeholder={s ? s.labelFallback : t('studio.reportSignNew', lang)}
            onBlur={(e) => onOps(reportSignOps(view, settings, i, e.target.value, lang))}
            className="w-48"
          />
        ))}
      </fieldset>
      <label className={STACK}>
        {t('studio.chart', lang)}
        <NativeSelect
          value={settings.chart}
          onChange={(e) => {
            const chart = e.target.value;
            // A scatter chart is nothing without its numbers: two to begin with.
            const [x = '', y = x] = own;
            onOps(reportOps(view, settings, { chart, ...(chart === 'scatter' ? { x, y } : {}) }));
          }}
          className="w-auto min-w-40 self-start"
        >
          <option value="">{t('studio.noChart', lang)}</option>
          {['bar', 'line', 'donut', 'heat', 'funnel', 'scatter']
            .filter(
              (c) =>
                c === settings.chart ||
                (c === 'funnel' ? states.length : c === 'scatter' ? own.length : true),
            )
            .map((c) => (
              <option key={c} value={c}>
                {studioName('value', c, lang)}
              </option>
            ))}
        </NativeSelect>
      </label>
      {settings.chart === 'funnel' ? (
        <FieldList
          label={studioName('set', 'steps', lang)}
          name={studioName('set', 'steps', lang)}
          addLabel={`${studioName('set', 'steps', lang)}: ${t('studio.addColumn', lang)}`}
          addText={t('studio.addColumn', lang)}
          itemPrefix=""
          items={settings.steps}
          fields={states}
          show={(s) => s}
          onChange={(steps) => onOps(reportOps(view, settings, { steps }))}
        />
      ) : null}
      {settings.chart === 'scatter'
        ? (['x', 'y'] as const).map((k) => (
            <label key={k} className={STACK}>
              {studioName('set', k, lang)}
              <NativeSelect
                value={settings[k]}
                onChange={(e) => onOps(reportOps(view, settings, { [k]: e.target.value }))}
                className="w-auto min-w-40 self-start"
              >
                {withCur(own, settings[k]).map((f) => (
                  <option key={f} value={f}>
                    {text(f)}
                  </option>
                ))}
              </NativeSelect>
            </label>
          ))
        : null}
    </div>
  );
}
