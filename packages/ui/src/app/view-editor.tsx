// SPDX-License-Identifier: AGPL-3.0-or-later
import { yearGroup, humanize, parseGroupBy, parseMeasure } from '@specdesk/spec/browser';
import { cn } from '../cn.js';
import { studioName } from '../model/studio-names.js';
import { CARD, FieldNames, HEAD, RowButton, STACK, useFieldName } from './studio-parts.js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../components/button.js';
import { Spinner } from '../components/feedback.js';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { t } from '../i18n-studio.js';
import { allRows, farRows, modelRows, objectFields } from '../model/object-editor.js';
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
  selfLinks,
  treeParent,
  relatedLists,
  REPORT_GROUPS_MAX,
  reportOps,
  reportSettings,
  sectionOps,
  viewLabelOps,
  viewRoute,
  VIEW_KINDS,
  calendarSettings,
  ganttSettings,
  printSettings,
  type FormSection,
  type KanbanSettings,
  type ListSettings,
  GROUP_TYPES,
  NUMBER_TYPES,
  sortKeys,
  sortText,
  type ReportGroupSetting,
  type ReportMeasureSetting,
  type ReportSettings,
  type ViewKind,
} from '../model/view-editor.js';
import { condFields, type CondField } from '../model/conditions.js';
import type { FarRow, FieldRow, PatchOp } from '../model/object-editor.js';
import { SourceError } from '../model/source.js';
import { ConditionEditor } from './condition-editor.js';
import { useApp } from './context.js';
import { FieldList } from './field-list.js';
import { CalendarForm, FieldSelect, PrintForm } from './view-forms.js';
import { FormRules, RelatedLists } from './form-extras.js';
import { MeasureEditor } from './measure-editor.js';
import { SortEditor } from './sort-editor.js';
import { StudioPreview, useSpecModel, useStudioDraft } from './studio-draft.js';

/** Fields of `object` as its file has them, with a package's from the served model. */
function useObjectRows(object: string): FieldRow[] {
  const { source, lang } = useApp();
  const model = useSpecModel();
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
  const { source, lang, reloadModel } = useApp();
  const model = useSpecModel();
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
    <section
      aria-label={t('studio.views', lang)}
      className={cn(CARD, 'flex flex-col items-start gap-3')}
    >
      <h3 className="text-sm font-semibold">{t('studio.views', lang)}</h3>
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
  const { lang, model } = useApp();
  const d = useStudioDraft(path, checked);
  const [picked, setPicked] = useState<string | undefined>();
  const [newView, setNewView] = useState('');
  const rows = useObjectRows(object);
  const { views, error } = objectViews(d.text ?? '', lang, d.diagnostics);
  const current = views.find((v) => v.name === picked) ?? views.find((v) => v.type === 'list');
  const route = current ? viewRoute(object, current.name, current.type) : undefined;

  if (d.file.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (d.file.isError) return <p className="text-sm text-danger">{String(d.file.error)}</p>;
  const fields = rows.map((r) => r.name);
  const nameOf = (r: FieldRow) => r.label || r.labelFallback || humanize(r.name);
  const texts = new Map(allRows(rows).map((r) => [r.ref, nameOf(r)]));
  const far = farRows(
    rows.flatMap((r) =>
      r.type === 'link' ? [{ name: r.name, to: r.settings['to'] ?? '', text: nameOf(r) }] : [],
    ),
    model.objects,
    lang,
  );
  for (const f of far) texts.set(f.ref, f.text);
  const shown = ['record_name', ...fields, 'created_at', ...far.map((f) => f.ref)];
  const names = (f: string) => texts.get(f) ?? studioName('field', f, lang);
  const selects = rows.filter((r) => r.type === 'select');
  const formKey = current ? `${current.name}/${d.version}` : '';

  return (
    <FieldNames value={names}>
      <section aria-label={t('studio.views', lang)} className="flex flex-col gap-3">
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
              {v.text.label || v.text.labelFallback || humanize(v.name)}{' '}
              <span className="text-muted">
                (
                {(VIEW_KINDS as readonly string[]).includes(v.type)
                  ? t(`studio.viewType.${v.type as ViewKind}`, lang)
                  : v.type}
                )
              </span>
              {v.problems.length ? <span className="text-danger"> !</span> : null}
            </Button>
          ))}
          <Input
            aria-label={t('studio.newView', lang)}
            placeholder={t('studio.newView', lang)}
            value={newView}
            onChange={(e) => setNewView(e.target.value)}
            className="w-64"
          />
          <NativeSelect
            aria-label={t('studio.addView', lang)}
            value=""
            onChange={(e) => {
              const r = newViewOps(views, newView, e.target.value as ViewKind, rows, lang, object);
              d.add(r);
              if (typeof r === 'string') return;
              setPicked(r[0]!.at.slice('views.'.length));
              setNewView('');
            }}
            className="w-auto min-w-44"
          >
            <option value="">{t('studio.addView', lang)}</option>
            {VIEW_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`studio.viewType.${k}`, lang)}
              </option>
            ))}
          </NativeSelect>
        </div>
        {current ? (
          <>
            <div className={cn(CARD, 'flex flex-col gap-4')}>
              {current.problems.map((p, i) => (
                <p key={i} className="text-sm text-danger">
                  <span className="font-mono">{p.code}</span> {p.message}{' '}
                  <span className="text-muted">{p.hint}</span>
                </p>
              ))}
              <label className={cn(STACK, 'w-64')} key={`label/${formKey}`}>
                {t('studio.viewLabel', lang)}
                <Input
                  defaultValue={current.text.label}
                  placeholder={current.text.labelFallback || humanize(current.name)}
                  onBlur={(e) => d.add(viewLabelOps(current, e.target.value, lang))}
                />
              </label>
              {(VIEW_KINDS as readonly string[]).includes(current.type) ? (
                // Edits wait for the dry run of the last one: settings are read from its text.
                <fieldset disabled={d.pendingCheck} className="contents">
                  {current.type === 'tree' ? (
                    <FieldSelect
                      key={`${formKey}/parent`}
                      label={t('studio.parentField', lang)}
                      value={treeParent(d.text ?? '', current.name)}
                      fields={selfLinks(rows, object)}
                      onChange={(f) => d.add([{ at: `views.${current.name}.parent`, set: f }])}
                    />
                  ) : null}
                  {['list', 'master_detail', 'tree'].includes(current.type) ? (
                    <ListForm
                      key={formKey}
                      view={current.name}
                      settings={listSettings(d.text ?? '', current.name)}
                      columns={shown}
                      paged={current.type === 'list'}
                      groups={[
                        ...rows.map((r) => ({ name: r.name, type: r.type })),
                        ...SYSTEM_DATES,
                        ...far.map((f) => ({ name: f.ref, type: f.field.type })),
                      ].filter((f) => GROUP_TYPES.includes(f.type))}
                      filterFields={condFields(rows, lang)}
                      onOps={d.add}
                    />
                  ) : current.type === 'form' ? (
                    <div key={formKey} className="flex flex-col gap-4 text-sm">
                      <LayoutForm
                        view={current.name}
                        layout={formLayout(d.text ?? '', current.name, lang)}
                        fields={fields}
                        far={far.map((f) => f.ref)}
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
                  ) : current.type === 'calendar' || current.type === 'gantt' ? (
                    <CalendarForm
                      key={formKey}
                      view={current.name}
                      gantt={current.type === 'gantt'}
                      settings={(current.type === 'gantt' ? ganttSettings : calendarSettings)(
                        d.text ?? '',
                        current.name,
                      )}
                      rows={rows}
                      shown={shown}
                      onOps={d.add}
                    />
                  ) : current.type === 'print' ? (
                    <PrintForm
                      key={formKey}
                      view={current.name}
                      settings={printSettings(d.text ?? '', current.name, lang)}
                      rows={rows}
                      far={far}
                      onOps={d.add}
                    />
                  ) : current.type === 'report' ? (
                    <ReportForm
                      key={formKey}
                      view={current.name}
                      settings={reportSettings(d.text ?? '', current.name)}
                      rows={rows}
                      far={far}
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
                  variant="danger-quiet"
                  size="sm"
                  onClick={() => {
                    d.add(removeViewOps(current.name));
                    setPicked(undefined);
                  }}
                >
                  {t('studio.removeView', lang, {
                    name:
                      current.text.label || current.text.labelFallback || humanize(current.name),
                  })}
                </Button>
              </div>
            </div>
            <StudioPreview path={path} d={d} route={route} />
          </>
        ) : null}
      </section>
    </FieldNames>
  );
}

function ListForm({
  view,
  settings,
  columns,
  paged,
  groups,
  filterFields,
  onOps,
}: {
  view: string;
  settings: ListSettings;
  /** What a column can show. */
  columns: string[];
  /** Whether the view has a page size. */
  paged: boolean;
  /** What the list can stand in groups by. */
  groups: { name: string; type: string }[];
  /** What the filter can name. */
  filterFields: CondField[];
  onOps: (ops: ReturnType<typeof listOps>) => void;
}) {
  const { lang } = useApp();
  const group = parseGroupBy(settings.groupBy);
  const unitOf = (f: string) =>
    /^date/.test(groups.find((g) => g.name === f)?.type ?? '') ? 'month' : undefined;
  const setGroup = (f: string, by?: string, desc?: boolean) =>
    onOps(
      listOps(view, settings, {
        groupBy: f && `${desc ? '-' : ''}${f}${by ? `:${by}` : ''}`,
      }),
    );
  return (
    <div className="flex flex-col gap-3 text-sm">
      <FieldList
        label={t('studio.columns', lang)}
        addLabel={t('studio.addColumn', lang)}
        items={settings.columns}
        fields={columns}
        onChange={(next) => onOps(listOps(view, settings, { columns: next }))}
      />
      <SortEditor
        sort={settings.sort}
        fields={filterFields.filter((f) => f.type !== 'multiselect').map((f) => f.name)}
        onChange={(sort) => onOps(listOps(view, settings, { sort }))}
      />
      <div className="flex flex-wrap gap-3">
        <ConditionEditor
          label={t('studio.filter', lang)}
          value={settings.filter}
          fields={filterFields}
          onChange={(filter) => onOps(listOps(view, settings, { filter }))}
        />
        {paged ? (
          <FieldSelect
            label={t('studio.groupBy', lang)}
            value={group.field}
            fields={groups.map((g) => g.name)}
            optional
            onChange={(f) => setGroup(f, unitOf(f), false)}
          />
        ) : null}
        {paged && group.field ? (
          <>
            {group.by ? (
              <label className={STACK}>
                {t('studio.groupUnit', lang, { n: 1 })}
                <NativeSelect
                  value={group.by}
                  onChange={(e) => setGroup(group.field, e.target.value, group.desc)}
                  className="w-auto min-w-32"
                >
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {studioName('value', u, lang)}
                    </option>
                  ))}
                </NativeSelect>
              </label>
            ) : null}
            <label className="flex items-center gap-2 self-end py-2">
              <Checkbox
                checked={!!group.desc}
                onCheckedChange={(v) => setGroup(group.field, group.by, v === true)}
              />
              {t('studio.lastGroupFirst', lang)}
            </label>
          </>
        ) : null}
        {paged ? (
          <label className={STACK}>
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

/** What every record knows of itself, to group by. */
const SYSTEM_DATES = ['created_at', 'updated_at'].map((name) => ({ name, type: 'datetime' }));

/** Sections and tabs of a form view (Phase 7/04b). */
function LayoutForm({
  view,
  layout,
  fields,
  far,
  onOps,
}: {
  view: string;
  layout: FormSection[] | undefined;
  fields: string[];
  /** What can be shown of linked records. */
  far: string[];
  onOps: (ops: PatchOp[] | string) => void;
}) {
  const { lang } = useApp();
  const text = useFieldName();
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
            className="flex flex-col gap-2 rounded-sd-sm border border-border p-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <NativeSelect
                aria-label={`${name} ${t('studio.kind', lang)}`}
                value={s.kind}
                onChange={(e) => edit({ kind: e.target.value as FormSection['kind'] })}
                className="w-auto min-w-28"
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
                className="w-auto min-w-32"
              >
                <option value="">{t('studio.columnsDefault', lang)}</option>
                <option value="1">1</option>
                <option value="2">2</option>
                <option value="3">3</option>
              </NativeSelect>
              <RowButton
                does="up"
                label={`${name} ${t('studio.up', lang)}`}
                onClick={() => onOps(moveSectionOps(view, i, -1))}
              />
              <RowButton
                does="down"
                label={`${name} ${t('studio.down', lang)}`}
                onClick={() => onOps(moveSectionOps(view, i, 1))}
              />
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
              addText={t('studio.addFieldTo', lang)}
              items={s.fields}
              fields={[...fields, ...far].filter((f) => !placed.includes(f))}
              onChange={(next) => edit({ fields: next })}
              extra={(f) =>
                layout.length > 1 ? (
                  <NativeSelect
                    aria-label={`${text(f)} ${t('studio.moveTo', lang)}`}
                    value=""
                    onChange={(e) =>
                      e.target.value &&
                      onOps(moveFieldOps(view, layout, f, i, Number(e.target.value)))
                    }
                    className="w-auto min-w-40"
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
          className="w-auto min-w-28"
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
          className="w-auto min-w-48"
        >
          <option value="">{t('studio.newSectionField', lang)}</option>
          {fields.map((f) => (
            <option key={f} value={f}>
              {text(f)}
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
  const group = selects.find((r) => r.name === settings.groupBy);
  const options = (group?.settings['options'] ?? '').split('|').filter(Boolean);
  const optionText = (o: string) =>
    filterFields.find((f) => f.name === settings.groupBy)?.options?.find((x) => x.value === o)
      ?.label ?? o;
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
          <p className={HEAD}>{t('studio.limits', lang)}</p>
          <div className="flex flex-wrap gap-3">
            {options.map((o) => (
              <label key={o} className="flex items-center gap-2">
                <span title={o}>{optionText(o)}</span>
                <Input
                  aria-label={`${optionText(o)} ${t('studio.limit', lang)}`}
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

const UNITS = ['day', 'week', 'month', 'quarter', 'year'];
/** Groups, measures, sort, filter, totals and chart of a report view (Phase 8/06b). */
function ReportForm({
  view,
  settings,
  rows,
  far,
  onOps,
}: {
  view: string;
  settings: ReportSettings;
  rows: FieldRow[];
  far: FarRow[];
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
                  {UNITS.map((u) => (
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
              <option key={x.field} value={x.field}>
                {text(x.field)}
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
        {t('studio.chart', lang)}
        <NativeSelect
          value={settings.chart}
          onChange={(e) => onOps(reportOps(view, settings, { chart: e.target.value }))}
          className="w-auto min-w-40 self-start"
        >
          <option value="">{t('studio.noChart', lang)}</option>
          {['bar', 'line', 'donut'].map((c) => (
            <option key={c} value={c}>
              {studioName('value', c, lang)}
            </option>
          ))}
        </NativeSelect>
      </label>
    </div>
  );
}
