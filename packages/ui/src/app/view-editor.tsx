// SPDX-License-Identifier: AGPL-3.0-or-later
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../components/button.js';
import { Spinner } from '../components/feedback.js';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { t, type MessageKey } from '../i18n.js';
import { objectFields } from '../model/object-editor.js';
import type { StudioDiagnostic } from '../model/studio.js';
import {
  addListViewOps,
  addReportViewOps,
  addSectionOps,
  formLayout,
  kanbanOps,
  kanbanSettings,
  listOps,
  listSettings,
  measureLabel,
  moveFieldOps,
  moveSectionOps,
  newLayoutOps,
  objectViews,
  removeSectionOps,
  removeViewOps,
  REPORT_GROUPS_MAX,
  reportOps,
  reportSettings,
  sectionOps,
  viewLabelOps,
  viewRoute,
  type FormSection,
  type KanbanSettings,
  type ListSettings,
  type ReportGroupSetting,
  type ReportMeasureSetting,
  type ReportSettings,
  type SortKey,
} from '../model/view-editor.js';
import type { PatchOp } from '../model/object-editor.js';
import { useApp } from './context.js';
import { useStudioDraft } from './studio-draft.js';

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
  const { source, lang } = useApp();
  const d = useStudioDraft(path, checked);
  const [picked, setPicked] = useState<string | undefined>();
  const [newView, setNewView] = useState('');
  const objectFile = useQuery({
    queryKey: ['studio', 'file', `objects/${object}.yaml`],
    queryFn: () => source.studioFile!(`objects/${object}.yaml`),
  });
  const { views, error } = objectViews(d.text ?? '', lang, d.diagnostics);
  const current = views.find((v) => v.name === picked) ?? views.find((v) => v.type === 'list');
  const route = current ? viewRoute(object, current.name, current.type) : undefined;
  const preview = useQuery({
    queryKey: ['studio', 'preview', path, d.file.data?.tag, JSON.stringify(d.ops), route],
    queryFn: () => source.studioPreview!(path, d.ops, route!),
    enabled: Boolean(route && source.studioPreview && d.file.data),
    placeholderData: (prev) => prev,
  });

  if (d.file.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (d.file.isError) return <p className="text-sm text-danger">{String(d.file.error)}</p>;
  const rows = objectFields(objectFile.data?.text ?? '').rows;
  const fields = rows.map((r) => r.name);
  const selects = rows.filter((r) => r.type === 'select').map((r) => r.name);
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
        <Button
          variant="secondary"
          size="sm"
          disabled={!newView.trim()}
          onClick={() => {
            const r = addListViewOps(views, newView, fields.slice(0, 4));
            d.add(r);
            if (typeof r !== 'string') {
              setPicked(newView.trim());
              setNewView('');
            }
          }}
        >
          {t('studio.addView', lang)}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={!newView.trim()}
          onClick={() => {
            const group = rows.find((r) => r.type === 'select' || r.type === 'link')?.name ?? '';
            const r = addReportViewOps(views, newView, group);
            d.add(r);
            if (typeof r !== 'string') {
              setPicked(newView.trim());
              setNewView('');
            }
          }}
        >
          {t('studio.addReport', lang)}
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
          {['list', 'form', 'kanban', 'report'].includes(current.type) ? (
            // Edits wait for the dry run of the last one: settings are read from its text.
            <fieldset disabled={d.pendingCheck} className="contents">
              {current.type === 'list' ? (
                <ListForm
                  key={formKey}
                  view={current.name}
                  settings={listSettings(d.text ?? '', current.name)}
                  fields={fields}
                  onOps={d.add}
                />
              ) : current.type === 'form' ? (
                <LayoutForm
                  key={formKey}
                  view={current.name}
                  layout={formLayout(d.text ?? '', current.name, lang)}
                  fields={fields}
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
                  fields={fields}
                  selects={selects}
                  onOps={d.add}
                />
              )}
            </fieldset>
          ) : (
            <p className="text-sm text-muted">{t('studio.viewSoon', lang)}</p>
          )}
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
          {route && source.studioPreview ? (
            <figure className="flex flex-col gap-1">
              <figcaption className="text-sm font-medium">
                {t('studio.preview', lang)} <code className="text-muted">{route}</code>
              </figcaption>
              <pre
                aria-label={t('studio.preview', lang)}
                className="overflow-auto rounded-sd-sm bg-surface-2 p-2 text-xs"
              >
                {preview.data?.text ?? (preview.isError ? String(preview.error) : '…')}
              </pre>
            </figure>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function ListForm({
  view,
  settings,
  fields,
  onOps,
}: {
  view: string;
  settings: ListSettings;
  fields: string[];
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
        fields={fields}
        onChange={(columns) => onOps(listOps(view, settings, { columns }))}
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
        <label className="flex flex-col gap-1">
          {t('studio.filter', lang)}
          <Input
            defaultValue={settings.filter}
            placeholder="active=true"
            onBlur={(e) => onOps(listOps(view, settings, { filter: e.target.value }))}
            className="w-64"
          />
        </label>
        <label className="flex flex-col gap-1">
          {t('studio.pageSize', lang)}
          <Input
            defaultValue={settings.pageSize}
            onBlur={(e) => onOps(listOps(view, settings, { pageSize: e.target.value }))}
            className="w-24"
          />
        </label>
      </div>
    </div>
  );
}

const moved = (items: string[], i: number, by: number) => {
  const next = [...items];
  const [c] = next.splice(i, 1);
  next.splice(Math.max(0, Math.min(next.length, i + by)), 0, c!);
  return next;
};

/** An ordered field list with up/down/remove buttons and an "add" select. */
function FieldList({
  label,
  addLabel,
  items,
  fields,
  onChange,
  extra,
}: {
  label: string;
  addLabel: string;
  items: string[];
  fields: string[];
  onChange: (items: string[]) => void;
  /** More controls after each field's buttons. */
  extra?: (field: string) => React.ReactNode;
}) {
  const { lang } = useApp();
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1">
      <p className="font-medium">{label}</p>
      <ol className="flex flex-col gap-1">
        {items.map((c, i) => (
          <li key={c} className="flex items-center gap-1">
            <span className="w-40 font-mono">{c}</span>
            <Button
              variant="ghost"
              size="sm"
              aria-label={`${c} ${t('studio.up', lang)}`}
              onClick={() => onChange(moved(items, i, -1))}
            >
              ↑
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label={`${c} ${t('studio.down', lang)}`}
              onClick={() => onChange(moved(items, i, 1))}
            >
              ↓
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label={`${c} ${t('studio.remove', lang)}`}
              onClick={() => onChange(items.filter((x) => x !== c))}
            >
              ×
            </Button>
            {extra?.(c)}
          </li>
        ))}
      </ol>
      <NativeSelect
        aria-label={addLabel}
        value=""
        onChange={(e) => e.target.value && onChange([...items, e.target.value])}
        className="w-56"
      >
        <option value="">{addLabel}</option>
        {fields
          .filter((f) => !items.includes(f))
          .map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
      </NativeSelect>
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
  onOps,
}: {
  view: string;
  settings: KanbanSettings;
  fields: string[];
  selects: string[];
  onOps: (ops: PatchOp[]) => void;
}) {
  const { lang } = useApp();
  const groups = selects.includes(settings.groupBy) ? selects : [settings.groupBy, ...selects];
  return (
    <div className="flex flex-col gap-3 text-sm">
      <label className="flex flex-col gap-1">
        {t('studio.groupBy', lang)}
        <NativeSelect
          value={settings.groupBy}
          onChange={(e) => onOps(kanbanOps(view, settings, { groupBy: e.target.value }))}
          className="w-56"
        >
          {groups.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </NativeSelect>
      </label>
      <FieldList
        label={t('studio.card', lang)}
        addLabel={t('studio.addCard', lang)}
        items={settings.card}
        fields={fields}
        onChange={(card) => onOps(kanbanOps(view, settings, { card }))}
      />
      <label className="flex flex-col gap-1">
        {t('studio.filter', lang)}
        <Input
          defaultValue={settings.filter}
          placeholder="active=true"
          onBlur={(e) => onOps(kanbanOps(view, settings, { filter: e.target.value }))}
          className="w-64"
        />
      </label>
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
  rows: { name: string; type: string }[];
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
      <label className="flex flex-col gap-1">
        {t('studio.filter', lang)}
        <Input
          defaultValue={settings.filter}
          placeholder="status[ne]=cancelled"
          onBlur={(e) => onOps(reportOps(view, settings, { filter: e.target.value }))}
          className="w-64"
        />
      </label>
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
