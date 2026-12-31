// SPDX-License-Identifier: AGPL-3.0-or-later
/** Settings of calendar and print views in the studio (faz-19/03b). */
import { RowButton, STACK, useFieldName } from './studio-parts.js';
import { Button } from '../components/button.js';
import { Input, NativeSelect, Textarea } from '../components/fields.js';
import { t } from '../i18n-studio.js';
import { condFields } from '../model/conditions.js';
import { addressFields } from '../model/email-editor.js';
import type { FarRow, FieldRow, PatchOp } from '../model/object-editor.js';
import {
  addPrintSectionOps,
  movePrintSectionOps,
  printOps,
  printSectionOps,
  NEW_SIZE,
  printSendOps,
  printSizeOps,
  type PrintSize,
  printTableOps,
  removePrintSectionOps,
  type PrintSettings,
} from '../model/view-editor-paper.js';
import { calendarOps, ganttOps, type CalendarSettings } from '../model/view-editor.js';
import { ConditionEditor } from './condition-editor.js';
import { useApp } from './context.js';
import { FieldList } from './field-list.js';
import { useSpecModel } from './studio-draft.js';

type OnOps = (ops: PatchOp[] | string) => void;

/** Picks one field; a value the object does not have (anymore) stays visible. */
export function FieldSelect({
  label,
  value,
  fields,
  optional = false,
  onChange,
}: {
  label: string;
  value: string;
  fields: string[];
  optional?: boolean;
  onChange: (field: string) => void;
}) {
  const text = useFieldName();
  const all = fields.includes(value) || !value ? fields : [value, ...fields];
  return (
    <label className={STACK}>
      {label}
      <NativeSelect
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-auto min-w-56"
      >
        {optional || !value ? <option value="">—</option> : null}
        {all.map((f) => (
          <option key={f} value={f}>
            {text(f)}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
}

export function CalendarForm({
  view,
  gantt = false,
  settings,
  rows,
  shown,
  onOps,
}: {
  view: string;
  /** A time line has a second date for sure, and groups. */
  gantt?: boolean;
  settings: CalendarSettings;
  rows: FieldRow[];
  /** What an entry can say, also over links. */
  shown: string[];
  onOps: OnOps;
}) {
  const { lang } = useApp();
  const of = (...types: string[]) => rows.filter((r) => types.includes(r.type)).map((r) => r.name);
  const dates = of('date', 'datetime');
  const edit = (next: Partial<CalendarSettings>) =>
    onOps((gantt ? ganttOps : calendarOps)(view, settings, next));
  return (
    <div className="flex flex-wrap gap-3 text-sm">
      <FieldSelect
        label={t(gantt ? 'studio.startField' : 'studio.dateField', lang)}
        value={settings.date}
        fields={dates}
        onChange={(date) => edit({ date })}
      />
      <FieldSelect
        label={t('studio.endField', lang)}
        value={settings.end}
        fields={dates.filter((f) => f !== settings.date)}
        optional={!gantt}
        onChange={(end) => edit({ end })}
      />
      {gantt ? (
        <FieldSelect
          label={t('studio.groupBy', lang)}
          value={settings.groupBy ?? ''}
          fields={of('select', 'link')}
          optional
          onChange={(groupBy) => edit({ groupBy })}
        />
      ) : null}
      <FieldSelect
        label={t('studio.colorBy', lang)}
        value={settings.colorBy}
        fields={of('select')}
        optional
        onChange={(colorBy) => edit({ colorBy })}
      />
      {gantt ? null : (
        <FieldList
          label={t('studio.entry', lang)}
          addLabel={t('studio.addEntry', lang)}
          items={settings.show ?? []}
          fields={shown}
          onChange={(show) => edit({ show })}
        />
      )}
      <ConditionEditor
        label={t('studio.filter', lang)}
        value={settings.filter}
        fields={condFields(rows, lang)}
        onChange={(filter) => edit({ filter })}
      />
    </div>
  );
}

export function PrintForm({
  view,
  settings,
  rows,
  far,
  states,
  onOps,
}: {
  view: string;
  settings: PrintSettings;
  rows: FieldRow[];
  far: FarRow[];
  /** Of the workflow. */
  states: string[];
  onOps: OnOps;
}) {
  const { lang } = useApp();
  const fields = rows.filter((r) => r.type !== 'table').map((r) => r.name);
  const text = useFieldName();
  const tables = rows.filter((r) => r.type === 'table');
  const numbers = rows
    .filter((r) => ['int', 'decimal', 'money'].includes(r.type))
    .map((r) => r.name);
  const placed = settings.sections.flatMap((s) => s.fields);
  const free = fields.filter((f) => !placed.includes(f));
  const away = far.map((f) => f.ref);
  // A label has no room for these: they are shown there only to take them out.
  const page = settings.size.kind === 'page';
  const line = (k: 'title' | 'footer') => (
    <label className={STACK}>
      {t(k === 'title' ? 'studio.printTitle' : 'studio.printFooter', lang)}
      <Input
        defaultValue={settings[k].label}
        placeholder={settings[k].labelFallback}
        onBlur={(e) => onOps(printOps(view, settings, { [k]: e.target.value }, lang))}
        className="w-80"
      />
    </label>
  );
  return (
    <div className="flex flex-col gap-4 text-sm">
      <SizeForm view={view} size={settings.size} onOps={onOps} />
      {line('title')}
      <FieldList
        label={t('studio.printHeader', lang)}
        addLabel={t('studio.addPrintHeader', lang)}
        items={settings.header}
        fields={[...fields, ...away]}
        onChange={(header) => onOps(printOps(view, settings, { header }))}
      />
      {settings.sections.map((s, i) => {
        const name = t('studio.sectionN', lang, { n: i + 1 });
        return (
          <div
            key={i}
            role="group"
            aria-label={name}
            className="flex flex-col gap-2 rounded-sd-sm border border-border p-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Input
                aria-label={`${name} ${t('studio.sectionLabel', lang)}`}
                defaultValue={s.label.label}
                placeholder={s.label.labelFallback || t('studio.sectionLabel', lang)}
                onBlur={(e) => onOps(printSectionOps(view, i, s, { label: e.target.value }, lang))}
                className="w-48"
              />
              <RowButton
                does="up"
                label={`${name} ${t('studio.up', lang)}`}
                onClick={() => onOps(movePrintSectionOps(view, i, -1))}
              />
              <RowButton
                does="down"
                label={`${name} ${t('studio.down', lang)}`}
                onClick={() => onOps(movePrintSectionOps(view, i, 1))}
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onOps(removePrintSectionOps(view, settings, i))}
              >
                {t('studio.removeSection', lang, { name })}
              </Button>
            </div>
            <FieldList
              label={`${name} ${t('studio.fieldsOf', lang)}`}
              addLabel={`${name} ${t('studio.addFieldTo', lang)}`}
              addText={t('studio.addFieldTo', lang)}
              items={s.fields}
              fields={[...free, ...away.filter((f) => !placed.includes(f))]}
              onChange={(next) => onOps(printSectionOps(view, i, s, { fields: next }))}
            />
          </div>
        );
      })}
      {free.length ? (
        <NativeSelect
          aria-label={t('studio.newSectionField', lang)}
          value=""
          onChange={(e) =>
            e.target.value && onOps(addPrintSectionOps(view, settings, e.target.value))
          }
          className="w-auto min-w-64 self-start"
        >
          <option value="">{t('studio.newPrintSection', lang)}</option>
          {free.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </NativeSelect>
      ) : null}
      {(page ? tables : tables.filter((x) => settings.tables[x.name]?.length)).map((x) => (
        <FieldList
          key={x.name}
          label={t('studio.tableFields', lang, { name: text(x.name) })}
          addLabel={`${text(x.name)} ${t('studio.addColumn', lang)}`}
          addText={t('studio.addColumn', lang)}
          items={settings.tables[x.name] ?? []}
          fields={x.children.map((c) => c.name)}
          show={(f) => text(`${x.name}.${f}`)}
          onChange={(cols) => onOps(printTableOps(view, settings, x.name, cols))}
        />
      ))}
      {page || settings.totals.length ? (
        <FieldList
          label={t('studio.printTotals', lang)}
          addLabel={t('studio.addPrintTotal', lang)}
          items={settings.totals}
          fields={numbers}
          onChange={(totals) => onOps(printOps(view, settings, { totals }))}
        />
      ) : null}
      {page || settings.footer.label ? line('footer') : null}
      {states.length && (page || settings.draft.length) ? (
        <FieldList
          label={t('studio.printDraft', lang)}
          addLabel={t('studio.addState', lang)}
          items={settings.draft}
          fields={states}
          ordered={false}
          onChange={(draft) => onOps(printOps(view, settings, { draft }))}
        />
      ) : null}
      {page || settings.draftWhere ? (
        <ConditionEditor
          label={t('studio.printDraftWhere', lang)}
          value={settings.draftWhere}
          fields={condFields(rows, lang)}
          like={false}
          placeholder="total[gt]=300"
          onChange={(draftWhere) => onOps(printOps(view, settings, { draftWhere }))}
        />
      ) : null}
      {page || settings.send.to.length ? (
        <SendForm view={view} settings={settings.send} rows={rows} onOps={onOps} />
      ) : null}
    </div>
  );
}

/** Pages, one label, or a sheet of labels (faz-32/05). */
function SizeForm({ view, size, onOps }: { view: string; size: PrintSize; onOps: OnOps }) {
  const { lang } = useApp();
  const set = (next: PrintSize) => onOps(printSizeOps(view, size, next));
  const number = (key: string, value: number, put: (n: number) => PrintSize) => {
    const name = t(key as 'studio.width', lang);
    return (
      <label key={key} className={STACK}>
        {name}
        <Input
          key={value}
          type="number"
          min={0}
          step="any"
          defaultValue={value}
          onBlur={(e) => {
            const n = Number(e.target.value);
            if (e.target.value && Number.isFinite(n)) set(put(n));
          }}
          className="w-28"
        />
      </label>
    );
  };
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className={STACK}>
        {t('studio.printSize', lang)}
        <NativeSelect
          value={size.kind}
          onChange={(e) => set(NEW_SIZE[e.target.value as PrintSize['kind']])}
          className="w-auto min-w-48"
        >
          <option value="page">{t('studio.sizePage', lang)}</option>
          <option value="paper">{t('studio.sizeLabel', lang)}</option>
          <option value="sheet">{t('studio.sizeSheet', lang)}</option>
        </NativeSelect>
      </label>
      {size.kind === 'paper'
        ? [
            number('studio.width', size.width, (width) => ({ ...size, width })),
            number('studio.height', size.height, (height) => ({ ...size, height })),
          ]
        : null}
      {size.kind === 'sheet'
        ? [
            number('studio.sheetColumns', size.columns, (columns) => ({ ...size, columns })),
            number('studio.sheetRows', size.rows, (rows) => ({ ...size, rows })),
            number('studio.marginY', size.margin[0], (n) => ({
              ...size,
              margin: [n, size.margin[1]],
            })),
            number('studio.marginX', size.margin[1], (n) => ({
              ...size,
              margin: [size.margin[0], n],
            })),
            number('studio.gapY', size.gap[0], (n) => ({ ...size, gap: [n, size.gap[1]] })),
            number('studio.gapX', size.gap[1], (n) => ({ ...size, gap: [size.gap[0], n] })),
          ]
        : null}
    </div>
  );
}

/** Where a print goes by email, and with which words (faz-25/05b). */
function SendForm({
  view,
  settings,
  rows,
  onOps,
}: {
  view: string;
  settings: PrintSettings['send'];
  rows: FieldRow[];
  onOps: OnOps;
}) {
  const { lang } = useApp();
  const model = useSpecModel();
  const to = settings.to.join(', ');
  const all = addressFields(rows, model);
  const words = (k: 'subject' | 'text') => ({
    defaultValue: settings[k].label,
    placeholder: settings[k].labelFallback,
    onBlur: (e: { target: { value: string } }) =>
      onOps(printSendOps(view, settings, { [k]: e.target.value }, lang)),
  });
  return (
    <div
      role="group"
      aria-label={t('studio.send', lang)}
      className="flex flex-col gap-3 rounded-sd-sm border border-border p-3"
    >
      <label className={STACK}>
        {t('studio.sendTo', lang)}
        <NativeSelect
          value={to}
          onChange={(e) => onOps(printSendOps(view, settings, { to: e.target.value }))}
          className="w-auto min-w-56"
        >
          <option value="">{t('studio.sendNot', lang)}</option>
          {(to && !all.includes(to) ? [to, ...all] : all).map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </NativeSelect>
      </label>
      {to ? (
        <>
          <label className={STACK}>
            {t('studio.sendSubject', lang)}
            <Input data-text="template" {...words('subject')} className="w-80" />
          </label>
          <label className={STACK}>
            {t('studio.sendText', lang)}
            <Textarea data-text="template" rows={5} {...words('text')} className="max-w-xl" />
          </label>
          <p className="text-xs text-muted">{t('studio.sendHint', lang)}</p>
        </>
      ) : null}
    </div>
  );
}
