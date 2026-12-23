// SPDX-License-Identifier: AGPL-3.0-or-later
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../components/button.js';
import { Spinner } from '../components/feedback.js';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { t, type MessageKey } from '../i18n.js';
import { modelRows, objectFields } from '../model/object-editor.js';
import type { StudioDiagnostic } from '../model/studio.js';
import {
  addSectionOps,
  formLayout,
  formRules,
  kanbanOps,
  kanbanSettings,
  listOps,
  listSettings,
  measureLabel,
  moveFieldOps,
  moveSectionOps,
  newLayoutOps,
  newViewOps,
  newViewsFile,
  objectViews,
  removeSectionOps,
  removeViewOps,
  relatedLists,
  REPORT_GROUPS_MAX,
  reportOps,
  reportSettings,
  sectionOps,
  viewLabelOps,
  viewRoute,
  VIEW_KINDS,
  calendarSettings,
  printSettings,
  type FormSection,
  type KanbanSettings,
  type ListSettings,
  type ReportGroupSetting,
  type ReportMeasureSetting,
  type ReportSettings,
  type SortKey,
  type ViewKind,
} from '../model/view-editor.js';
import { condFields, type CondField } from '../model/conditions.js';
import type { FieldRow, PatchOp } from '../model/object-editor.js';
import { SourceError } from '../model/source.js';
import { ConditionEditor } from './condition-editor.js';
import { useApp } from './context.js';
import { FieldList } from './field-list.js';
import { CalendarForm, FieldSelect, PrintForm } from './view-forms.js';
import { FormRules, RelatedLists } from './form-extras.js';
import { StudioPreview, useStudioDraft } from './studio-draft.js';

/** Fields of `object` as its file has them, with a package's from the served model. */
function useObjectRows(object: string): FieldRow[] {
  const { source, lang, model } = useApp();
  const file = useQuery({
    queryKey: ['studio', 'file', `objects/${object}.yaml`],
    queryFn: () => source.studioFile!(`objects/${object}.yaml`),
    retry: false,
  });
  if (file.isPending) return [];
  const text = file.data?.text ?? '';
  const own = objectFields(text, lang).rows;
  if (text && !/^extend:/m.test(text)) return own;
  const def = model.objects.find((o) => o.name === object);
  const names = new Set(own.map((r) => r.name));
  return [...(def ? modelRows(def, lang).filter((r) => !names.has(r.name)) : []), ...own];
}

/** An object without a views file (faz-19/03b): the app shows its list and form by default. */
export function FirstViews({ path, object }: { path: string; object: string }) {
  const { source, lang, model, reloadModel } = useApp();
  const client = useQueryClient();
  const rows = useObjectRows(object);
  const [error, setError] = useState('');
  // A package may bring a view of that name (VW005).
  const taken = model.views?.some((v) => v.object === object && v.name === 'list');
  const name = taken ? 'app_list' : 'list';
  const start = async () => {
    setError('');
    try {
      // The empty tag: only when nobody made the file meanwhile.
      await source.studioWrite!(path, newViewsFile(object, rows, name), {
        dryRun: false,
        base: '',
      });
      await reloadModel();
      await client.invalidateQueries({ queryKey: ['studio'] });
    } catch (e) {
      setError(e instanceof SourceError ? (e.issues[0]?.message ?? e.message) : String(e));
    }
  };
  return (
    <section aria-label={t('studio.views', lang)} className="flex flex-col items-start gap-3">
      <h3 className="font-semibold">{t('studio.views', lang)}</h3>
      <p className="text-sm text-muted">{t('studio.noViews', lang)}</p>
      <Button variant="secondary" disabled={!rows.length} onClick={() => void start()}>
        {t('studio.startViews', lang)}
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </section>
  );
}

/** Views of one object (Phase 7/04a): list view settings and a text preview with sample data. */
export function ViewEditor({
  path,
  object,
  checked,
}: {
  path: string;
  object: string;
  checked: StudioDiagnostic[];
}) {
  const { lang } = useApp();
  const d = useStudioDraft(path, checked);
  const [picked, setPicked] = useState<string | undefined>();
  const [newView, setNewView] = useState('');
  const [newType, setNewType] = useState<ViewKind>('list');
  const rows = useObjectRows(object);
  const { views, error } = objectViews(d.text ?? '', lang, d.diagnostics);
  const current = views.find((v) => v.name === picked) ?? views.find((v) => v.type === 'list');
  const route = current ? viewRoute(object, current.name, current.type) : undefined;

  if (d.file.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (d.file.isError) return <p className="text-sm text-danger">{String(d.file.error)}</p>;
  const fields = rows.map((r) => r.name);
  const shown = ['record_name', ...fields, 'created_at'];
  const selects = rows.filter((r) => r.type === 'select');
  const formKey = current ? `${current.name}/${d.version}` : '';

  return (
    <section aria-label={t('studio.views', lang)} className="flex flex-col gap-3">
      <h3 className="font-semibold">{t('studio.views', lang)}</h3>
      {d.bar}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <div className="flex flex-wrap items-center gap-2" role="tablist">
        {views.map((v) => (
          <Button
            key={v.name}
            role="tab"
            aria-selected={v.name === current?.name}
            variant={v.name === current?.name ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setPicked(v.name)}
          >
            {v.name} <span className="text-muted">({v.type})</span>
            {v.problems.length ? <span className="text-danger"> !</span> : null}
          </Button>
        ))}
        <Input
          aria-label={t('studio.newView', lang)}
          placeholder={t('studio.newView', lang)}
          value={newView}
          onChange={(e) => setNewView(e.target.value)}
          className="w-36"
        />
        <NativeSelect
          aria-label={t('studio.newViewType', lang)}
          value={newType}
          onChange={(e) => setNewType(e.target.value as ViewKind)}
          className="w-44"
        >
          {VIEW_KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`studio.viewType.${k}`, lang)}
            </option>
          ))}
        </NativeSelect>
        <Button
          variant="secondary"
          size="sm"
          disabled={!newView.trim()}
          onClick={() => {
            const r = newViewOps(views, newView, newType, rows);
            d.add(r);
            if (typeof r !== 'string') {
              setPicked(newView.trim());
              setNewView('');
            }
          }}
        >
          {t('studio.addView', lang)}
        </Button>
      </div>
      {current ? (
        <div className="flex flex-col gap-3">
          {current.problems.map((p, i) => (
            <p key={i} className="text-sm text-danger">
              <span className="font-mono">{p.code}</span> {p.message}{' '}
              <span className="text-muted">{p.hint}</span>
            </p>
          ))}
          <label className="flex w-64 flex-col gap-1 text-sm" key={`label/${formKey}`}>
            {t('studio.viewLabel', lang)}
            <Input
              defaultValue={current.text.label}
              placeholder={current.text.labelFallback || current.name}
              onBlur={(e) => d.add(viewLabelOps(current, e.target.value, lang))}
            />
          </label>
          {(VIEW_KINDS as readonly string[]).includes(current.type) ? (
            // Edits wait for the dry run of the last one: settings are read from its text.
            <fieldset disabled={d.pendingCheck} className="contents">
              {current.type === 'list' || current.type === 'master_detail' ? (
                <ListForm
                  key={formKey}
                  view={current.name}
                  settings={listSettings(d.text ?? '', current.name)}
                  fields={fields}
                  columns={shown}
                  paged={current.type === 'list'}
                  filterFields={condFields(rows, lang)}
                  onOps={d.add}
                />
              ) : current.type === 'form' ? (
                <div key={formKey} className="flex flex-col gap-4 text-sm">
                  <LayoutForm
                    view={current.name}
                    layout={formLayout(d.text ?? '', current.name, lang)}
                    fields={fields}
                    onOps={d.add}
                  />
                  <FormRules
                    view={current.name}
                    rules={formRules(d.text ?? '', current.name)}
                    fields={fields}
                    conditionFields={condFields(rows, lang, false)}
                    onOps={d.add}
                  />
                  <RelatedLists
                    view={current.name}
                    lists={relatedLists(d.text ?? '', current.name)}
                    object={object}
                    rows={rows}
                    onOps={d.add}
                  />
                </div>
              ) : current.type === 'calendar' ? (
                <CalendarForm
                  key={formKey}
                  view={current.name}
                  settings={calendarSettings(d.text ?? '', current.name)}
                  rows={rows}
                  onOps={d.add}
                />
              ) : current.type === 'print' ? (
                <PrintForm
                  key={formKey}
                  view={current.name}
                  settings={printSettings(d.text ?? '', current.name, lang)}
                  rows={rows}
                  onOps={d.add}
                />
              ) : current.type === 'report' ? (
                <ReportForm
                  key={formKey}
                  view={current.name}
                  settings={reportSettings(d.text ?? '', current.name)}
                  rows={rows}
                  onOps={d.add}
                />
              ) : (
                <KanbanForm
                  key={formKey}
                  view={current.name}
                  settings={kanbanSettings(d.text ?? '', current.name)}
                  fields={shown}
                  selects={selects}
                  filterFields={condFields(rows, lang)}
                  onOps={d.add}
                />
              )}
            </fieldset>
          ) : null}
          <div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                d.add(removeViewOps(current.name));
                setPicked(undefined);
              }}
            >
              {t('studio.removeView', lang, { name: current.name })}
            </Button>
          </div>
          <StudioPreview path={path} d={d} route={route} />
        </div>
      ) : null}
    </section>
  );
}

function ListForm({
  view,
  settings,
  fields,
  columns,
  paged,
  filterFields,
  onOps,
}: {
  view: string;
  settings: ListSettings;
  fields: string[];
  /** What a column can show. */
  columns: string[];
  /** Whether the view has a page size. */
  paged: boolean;
  /** What the filter can name. */
  filterFields: CondField[];
  onOps: (ops: ReturnType<typeof listOps>) => void;
}) {
  const { lang } = useApp();
  const setSort = (sort: SortKey[]) => onOps(listOps(view, settings, { sort }));
  return (
    <div className="flex flex-col gap-3 text-sm">
      <FieldList
        label={t('studio.columns', lang)}
        addLabel={t('studio.addColumn', lang)}
        items={settings.columns}
        fields={columns}
        onChange={(next) => onOps(listOps(view, settings, { columns: next }))}
      />
      <div role="group" aria-label={t('studio.sort', lang)} className="flex flex-col gap-1">
        <p className="font-medium">{t('studio.sort', lang)}</p>
        {settings.sort.map((k, i) => (
          <div key={k.field} className="flex items-center gap-2">
            <span className="w-40 font-mono">{k.field}</span>
            <label className="flex items-center gap-1">
              <Checkbox
                aria-label={`${k.field} ${t('studio.descending', lang)}`}
                checked={k.desc}
                onCheckedChange={(v) =>
                  setSort(settings.sort.map((x, j) => (j === i ? { ...x, desc: v === true } : x)))
                }
              />
              {t('studio.descending', lang)}
            </label>
            <Button
              variant="ghost"
              size="sm"
              aria-label={`${k.field} ${t('studio.removeSort', lang)}`}
              onClick={() => setSort(settings.sort.filter((_, j) => j !== i))}
            >
              ×
            </Button>
          </div>
        ))}
        <NativeSelect
          aria-label={t('studio.addSort', lang)}
          value=""
          onChange={(e) =>
            e.target.value && setSort([...settings.sort, { field: e.target.value, desc: false }])
          }
          className="w-56"
        >
          <option value="">{t('studio.addSort', lang)}</option>
          {['record_name', 'created_at', 'updated_at', ...fields]
            .filter((f) => !settings.sort.some((k) => k.field === f))
            .map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
        </NativeSelect>
      </div>
      <div className="flex flex-wrap gap-3">
        <ConditionEditor
          label={t('studio.filter', lang)}
          value={settings.filter}
          fields={filterFields}
          onChange={(filter) => onOps(listOps(view, settings, { filter }))}
        />
        {paged ? (
          <label className="flex flex-col gap-1">
            {t('studio.pageSize', lang)}
            <Input
              defaultValue={settings.pageSize}
              onBlur={(e) => onOps(listOps(view, settings, { pageSize: e.target.value }))}
              className="w-24"
            />
          </label>
        ) : null}
      </div>
    </div>
  );
}

/** Sections and tabs of a form view (Phase 7/04b). */
function LayoutForm({
  view,
  layout,
  fields,
  onOps,
}: {
  view: string;
  layout: FormSection[] | undefined;
  fields: string[];
  onOps: (ops: PatchOp[] | string) => void;
}) {
  const { lang } = useApp();
  const [kind, setKind] = useState<'section' | 'tab'>('section');
  const [label, setLabel] = useState('');
  const [field, setField] = useState('');
  if (!layout)
    return (
      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted">{t('studio.noLayout', lang)}</span>
        <Button variant="secondary" size="sm" onClick={() => onOps(newLayoutOps(view, fields))}>
          {t('studio.addLayout', lang)}
        </Button>
      </div>
    );
  const placed = layout.flatMap((s) => s.fields);
  return (
    <div className="flex flex-col gap-3 text-sm">
      {layout.map((s, i) => {
        const name = t('studio.sectionN', lang, { n: i + 1 });
        const edit = (next: Partial<FormSection>) => onOps(sectionOps(view, i, s, next, lang));
        return (
          <div
            key={i}
            role="group"
            aria-label={name}
            className="flex flex-col gap-2 rounded-sd-sm border border-border p-2"
          >
            <div className="flex flex-wrap items-center gap-2">
              <NativeSelect
                aria-label={`${name} ${t('studio.kind', lang)}`}
                value={s.kind}
                onChange={(e) => edit({ kind: e.target.value as FormSection['kind'] })}
                className="w-28"
              >
                <option value="section">{t('studio.kindSection', lang)}</option>
                <option value="tab">{t('studio.kindTab', lang)}</option>
              </NativeSelect>
              <Input
                aria-label={`${name} ${t('studio.sectionLabel', lang)}`}
                defaultValue={s.label}
                placeholder={t('studio.sectionLabel', lang)}
                onBlur={(e) => edit({ label: e.target.value })}
                className="w-48"
              />
              <NativeSelect
                aria-label={`${name} ${t('studio.sectionColumns', lang)}`}
                value={s.columns}
                onChange={(e) => edit({ columns: e.target.value })}
                className="w-32"
              >
                <option value="">{t('studio.columnsDefault', lang)}</option>
                <option value="1">1</option>
                <option value="2">2</option>
                <option value="3">3</option>
              </NativeSelect>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`${name} ${t('studio.up', lang)}`}
                onClick={() => onOps(moveSectionOps(view, i, -1))}
              >
                ↑
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`${name} ${t('studio.down', lang)}`}
                onClick={() => onOps(moveSectionOps(view, i, 1))}
              >
                ↓
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onOps(removeSectionOps(view, layout, i))}
              >
                {t('studio.removeSection', lang, { name })}
              </Button>
            </div>
            <FieldList
              label={`${name} ${t('studio.fieldsOf', lang)}`}
              addLabel={`${name} ${t('studio.addFieldTo', lang)}`}
              items={s.fields}
              fields={fields.filter((f) => !placed.includes(f))}
              onChange={(next) => edit({ fields: next })}
              extra={(f) =>
                layout.length > 1 ? (
                  <NativeSelect
                    aria-label={`${f} ${t('studio.moveTo', lang)}`}
                    value=""
                    onChange={(e) =>
                      e.target.value &&
                      onOps(moveFieldOps(view, layout, f, i, Number(e.target.value)))
                    }
                    className="w-40"
                  >
                    <option value="">{t('studio.moveTo', lang)}</option>
                    {layout.map((o, j) =>
                      j === i ? null : (
                        <option key={j} value={j}>
                          {o.label || t('studio.sectionN', lang, { n: j + 1 })}
                        </option>
                      ),
                    )}
                  </NativeSelect>
                ) : null
              }
            />
          </div>
        );
      })}
      <div
        role="group"
        aria-label={t('studio.newSection', lang)}
        className="flex flex-wrap items-center gap-2"
      >
        <NativeSelect
          aria-label={t('studio.newSectionKind', lang)}
          value={kind}
          onChange={(e) => setKind(e.target.value as 'section' | 'tab')}
          className="w-28"
        >
          <option value="section">{t('studio.kindSection', lang)}</option>
          <option value="tab">{t('studio.kindTab', lang)}</option>
        </NativeSelect>
        <Input
          aria-label={t('studio.newSectionLabel', lang)}
          placeholder={t('studio.sectionLabel', lang)}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className="w-48"
        />
        <NativeSelect
          aria-label={t('studio.newSectionField', lang)}
          value={field}
          onChange={(e) => setField(e.target.value)}
          className="w-48"
        >
          <option value="">{t('studio.newSectionField', lang)}</option>
          {fields.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </NativeSelect>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => onOps(addSectionOps(view, layout, kind, label, field))}
        >
          {t('studio.addSection', lang)}
        </Button>
      </div>
    </div>
  );
}

/** Group field, card fields and filter of a kanban view (Phase 7/04b). */
function KanbanForm({
  view,
  settings,
  fields,
  selects,
  filterFields,
  onOps,
}: {
  view: string;
  settings: KanbanSettings;
  fields: string[];
  selects: FieldRow[];
  /** What the filter can name. */
  filterFields: CondField[];
  onOps: (ops: PatchOp[] | string) => void;
}) {
  const { lang } = useApp();
  const names = selects.map((r) => r.name);
  const options = (selects.find((r) => r.name === settings.groupBy)?.settings['options'] ?? '')
    .split('|')
    .filter(Boolean);
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex flex-wrap gap-3">
        <FieldSelect
          label={t('studio.groupBy', lang)}
          value={settings.groupBy}
          fields={names}
          onChange={(groupBy) => onOps(kanbanOps(view, settings, { groupBy }))}
        />
        <FieldSelect
          label={t('studio.colorBy', lang)}
          value={settings.colorBy}
          fields={names}
          optional
          onChange={(colorBy) => onOps(kanbanOps(view, settings, { colorBy }))}
        />
      </div>
      {options.length ? (
        <div role="group" aria-label={t('studio.limits', lang)} className="flex flex-col gap-1">
          <p className="font-medium">{t('studio.limits', lang)}</p>
          <div className="flex flex-wrap gap-3">
            {options.map((o) => (
              <label key={o} className="flex items-center gap-2">
                <span className="font-mono">{o}</span>
                <Input
                  aria-label={`${o} ${t('studio.limit', lang)}`}
                  inputMode="numeric"
                  defaultValue={settings.limits[o] ?? ''}
                  onBlur={(e) =>
                    onOps(kanbanOps(view, settings, { limit: { option: o, text: e.target.value } }))
                  }
                  className="w-16"
                />
              </label>
            ))}
          </div>
        </div>
      ) : null}
      <FieldList
        label={t('studio.card', lang)}
        addLabel={t('studio.addCard', lang)}
        items={settings.card}
        fields={fields}
        onChange={(card) => onOps(kanbanOps(view, settings, { card }))}
      />
      <ConditionEditor
        label={t('studio.filter', lang)}
        value={settings.filter}
        fields={filterFields}
        onChange={(filter) => onOps(kanbanOps(view, settings, { filter }))}
      />
    </div>
  );
}

const GROUP_TYPES = ['text', 'select', 'bool', 'link', 'int', 'date', 'datetime'];
const NUMBER_TYPES = ['int', 'decimal', 'money'];
const UNITS = ['day', 'week', 'month', 'quarter', 'year'];
const FNS = ['count', 'sum', 'avg', 'min', 'max'];

/** Groups, measures, sort, filter, totals and chart of a report view (Phase 8/06b). */
function ReportForm({
  view,
  settings,
  rows,
  onOps,
}: {
  view: string;
  settings: ReportSettings;
  rows: FieldRow[];
  onOps: (ops: PatchOp[]) => void;
}) {
  const { lang } = useApp();
  const typeOf = (f: string) => rows.find((r) => r.name === f)?.type ?? '';
  const groupable = rows.filter((r) => GROUP_TYPES.includes(r.type)).map((r) => r.name);
  const numbers = rows.filter((r) => NUMBER_TYPES.includes(r.type)).map((r) => r.name);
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
        <legend className="font-medium">{t('studio.groupBy', lang)}</legend>
        {g.map((x, i) => {
          const n = i + 1;
          const date = ['date', 'datetime'].includes(typeOf(x.field));
          return (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <NativeSelect
                aria-label={t('studio.groupField', lang, { n })}
                className="w-44"
                value={x.field}
                onChange={(e) =>
                  groups(g.map((y, j) => (j === i ? { field: e.target.value, by: '' } : y)))
                }
              >
                {withCur(groupable, x.field).map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </NativeSelect>
              {date ? (
                <NativeSelect
                  aria-label={t('studio.groupUnit', lang, { n })}
                  className="w-44"
                  value={x.by}
                  onChange={(e) =>
                    groups(g.map((y, j) => (j === i ? { ...y, by: e.target.value } : y)))
                  }
                >
                  <option value="">{t('studio.noUnit', lang)}</option>
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {t(`dash.period.${u}` as MessageKey, lang)}
                    </option>
                  ))}
                </NativeSelect>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('studio.removeReportGroup', lang, { n })}
                onClick={() => groups(g.filter((_, j) => j !== i))}
              >
                ×
              </Button>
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
      <fieldset className="flex flex-col gap-1">
        <legend className="font-medium">{t('studio.measures', lang)}</legend>
        {m.map((x, i) => {
          const n = i + 1;
          const [fn = 'count', field = ''] = x.measure.split(':');
          const set = (measure: string) =>
            measures(m.map((y, j) => (j === i ? { ...y, measure } : y)));
          return (
            <div key={`${i}-${x.measure}`} className="flex flex-wrap items-center gap-2">
              {/* Conditions and shares have no pickers: their text is edited as it is. */}
              {x.measure.includes(' ') ? (
                <Input
                  aria-label={t('studio.measureText', lang, { n })}
                  defaultValue={x.measure}
                  className="w-72 font-mono"
                  onBlur={(e) => {
                    const text = e.target.value.trim();
                    if (text && text !== x.measure) set(text);
                  }}
                />
              ) : (
                <>
                  <NativeSelect
                    aria-label={t('studio.measureFn', lang, { n })}
                    className="w-44"
                    value={fn}
                    onChange={(e) =>
                      set(
                        e.target.value === 'count'
                          ? 'count'
                          : `${e.target.value}:${field || numbers[0] || ''}`,
                      )
                    }
                  >
                    {FNS.map((f) => (
                      <option key={f} value={f} disabled={f !== 'count' && !numbers.length}>
                        {f}
                      </option>
                    ))}
                  </NativeSelect>
                  {fn !== 'count' ? (
                    <NativeSelect
                      aria-label={t('studio.measureField', lang, { n })}
                      className="w-44"
                      value={field}
                      onChange={(e) => set(`${fn}:${e.target.value}`)}
                    >
                      {withCur(numbers, field).map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : null}
                </>
              )}
              <Input
                aria-label={t('studio.measureLabel', lang, { n })}
                defaultValue={labelText(x)}
                placeholder={x.measure}
                className="w-40"
                onBlur={(e) =>
                  e.target.value.trim() !== labelText(x) &&
                  measures(m.map((y, j) => (j === i ? measureLabel(y, e.target.value, lang) : y)))
                }
              />
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('studio.removeMeasure', lang, { n })}
                disabled={m.length < 2}
                onClick={() => measures(m.filter((_, j) => j !== i))}
              >
                ×
              </Button>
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
      <label className="flex flex-col gap-1">
        {t('studio.reportSort', lang)}
        <Input
          defaultValue={settings.sort}
          placeholder={m[0] ? `-${m[0].measure}` : ''}
          onBlur={(e) => onOps(reportOps(view, settings, { sort: e.target.value }))}
          className="w-64"
        />
      </label>
      <ConditionEditor
        label={t('studio.filter', lang)}
        value={settings.filter}
        fields={condFields(rows, lang)}
        onChange={(filter) => onOps(reportOps(view, settings, { filter }))}
      />
      <label className="flex items-center gap-2">
        <Checkbox
          checked={settings.totals}
          onCheckedChange={(v) => onOps(reportOps(view, settings, { totals: v === true }))}
        />
        {t('studio.totals', lang)}
      </label>
      <label className="flex flex-col gap-1">
        {t('studio.chart', lang)}
        <NativeSelect
          value={settings.chart}
          onChange={(e) => onOps(reportOps(view, settings, { chart: e.target.value }))}
          className="w-40"
        >
          <option value="">{t('studio.noChart', lang)}</option>
          {['bar', 'line', 'donut'].map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </NativeSelect>
      </label>
    </div>
  );
}
