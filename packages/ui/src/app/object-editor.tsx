// SPDX-License-Identifier: AGPL-3.0-or-later
import { CODES, CODE_NAMES } from './code-choice.js';
import { studioName } from '../model/studio-names.js';
import { CARD, HEAD, NAME, RowButton, STACK } from './studio-parts.js';
import { Fragment, useState } from 'react';
import { cn } from '../cn.js';
import { Button, IconButton } from '../components/button.js';
import { Icon } from '../components/icon.js';
import { Badge, Spinner } from '../components/feedback.js';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { humanize, SEARCH_TYPES, TONES, type OptionTone } from '@specdesk/spec/browser';
import { Picks } from '../components/picks.js';
import { label } from '../i18n.js';
import { t, type MessageKey } from '../i18n-studio.js';
import {
  acceptText,
  FIELD_TEXT_FORMS,
  FIELD_TYPES,
  FILE_KINDS,
  fileKinds,
  type FileKind,
  FLAG_SETTINGS,
  newFieldsOps,
  type NewField,
  currencyFieldOps,
  currencyOps,
  editOps,
  hasColumn,
  headOps,
  withTitle,
  modelRows,
  moveOps,
  objectFields,
  objectHead,
  objectSettingOps,
  optionOps,
  optionRows,
  ownProblems,
  removeFieldOps,
  renameOps,
  settingOps,
  labelOps,
  isFormula,
  optionListOps,
  optionValue,
  renameOptionOps,
  savedNames,
  countable,
  countOps,
  fetchable,
  settingsOf,
  wasSaved,
  type FieldEdit,
  type FieldRow,
  type OptionsOwner,
  type PatchOp,
  keepOf,
  remindersOf,
} from '../model/object-editor.js';
import { emailsOf, followEmails } from '../model/email-editor.js';
import { followRules, followUnique, rulesOf } from '../model/check-editor.js';
import type { StudioDiagnostic } from '../model/studio.js';
import { condFields, refFields } from '../model/conditions.js';
import { Choice } from './choice.js';
import { FieldList } from './field-list.js';
import { ConditionEditor } from './condition-editor.js';
import { DeleteButton } from './delete-button.js';
import { useApp } from './context.js';
import { NewFields, TEXT_FORMATS, useObjectNames, useTargets } from './new-fields.js';
import { PermissionsEditor, WorkflowEditor } from './access-editor.js';
import { KeepEditor } from './keep-editor.js';
import { EmailsEditor } from './emails-editor.js';
import { ChecksEditor } from './checks-editor.js';
import { UniqueEditor } from './unique-editor.js';
import { RemindersEditor } from './reminders-editor.js';
import { IconSelect } from './icon-select.js';
import { MenuButton } from './menu-editor.js';
import { RolePicks } from './role-picks.js';
import { useSpecModel, useSpecRoles, useStudioDraft } from './studio-draft.js';

/**
 * Field table of one object file (Phase 7/03a). Edits collect as patch ops; every change runs a
 * dry run on the server, whose new text and check messages the table shows until Save.
 */
const PLACEHOLDERS: Record<string, string> = { max_size: '5MB', pattern: '[A-Z]{2}-\\d{4}' };
/** Settings that need a wide input. */
const WIDE = new Set(['computed', 'filter', 'description', 'pattern']);

/** A new select, link or table is not complete without its setting: show where it goes. */
const needsSetting = (r: FieldRow) =>
  (r.type.endsWith('select') && !r.settings['options']) ||
  (r.type === 'link' && !r.settings['to']) ||
  (r.type === 'table' && !r.children.length);

/** Fields and permissions of a package object, read-only (faz-10/05). */
export function PackageFields({ object, skip = [] }: { object: string; skip?: string[] }) {
  const { lang } = useApp();
  const model = useSpecModel();
  const def = model.objects.find((o) => o.name === object);
  if (!def) return null;
  const fields = def.fields.filter((f) => !skip.includes(f.name));
  return (
    <section
      aria-label={t('studio.packageFields', lang)}
      className={cn(CARD, 'flex flex-col gap-2')}
    >
      <h3 className="text-sm font-semibold">{t('studio.packageFields', lang)}</h3>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted">
            <th className="py-1 pr-2">{t('studio.name', lang)}</th>
            <th className="py-1 pr-2">{t('studio.type', lang)}</th>
            <th className="py-1 pr-2">{t('studio.label', lang)}</th>
          </tr>
        </thead>
        <tbody>
          {fields.map((f) => (
            <tr key={f.name} className="border-t border-border">
              <td className="py-1 pr-2 font-mono">{f.name}</td>
              <td className="py-1 pr-2">{studioName('type', f.type, lang)}</td>
              <td className="py-1 pr-2">{label(f.label, lang)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function ObjectEditor({
  path,
  checked,
  extend,
}: {
  path: string;
  checked: StudioDiagnostic[];
  /** The package object this `extend:` file adds to: no label, title or workflow here. */
  extend?: string | undefined;
}) {
  const { lang, source } = useApp();
  const model = useSpecModel();
  const d = useStudioDraft(path, checked);
  // Kept here: a line starts over with every change, its open settings should not close.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const targets = useTargets();
  // Rules that went with their field, until the file is saved.
  const [lost, setLost] = useState<{ tag: string; names: string[] }>({ tag: '', names: [] });

  if (d.file.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (d.file.isError) return <p className="text-sm text-danger">{String(d.file.error)}</p>;

  const { rows, error } = objectFields(d.text ?? '', lang, d.diagnostics);
  const head = objectHead(d.text ?? '', lang);
  const saved = savedNames(objectFields(d.file.data.text).rows);
  const add = d.add;
  const objectName = path.replace(/^objects\/|\.yaml$/g, '');
  // A package object's own fields are not in the file that extends it.
  const def = extend ? model.objects.find((o) => o.name === extend) : undefined;
  const every = [
    ...rows,
    ...(def ? modelRows(def, lang).filter((r) => !rows.some((x) => x.name === r.name)) : []),
  ];

  return (
    <div className="flex flex-col gap-6">
      <section aria-label={t('studio.fields', lang)} className="flex flex-col gap-3">
        {d.bar}
        {error ? <p className="text-sm text-danger">{error}</p> : null}
        <div className={cn(CARD, 'flex flex-wrap items-start gap-3')} key={`head/${d.version}`}>
          {extend ? null : (
            <>
              <label className={STACK}>
                {t('studio.objectLabel', lang)}
                <Input
                  defaultValue={head.label}
                  placeholder={head.labelFallback || humanize(objectName)}
                  onBlur={(e) => add(headOps(head, { label: e.target.value }, lang))}
                  className="w-56"
                  {...(head.labelMissing
                    ? { 'aria-description': t('studio.missingLang', lang) }
                    : {})}
                />
                <MissingLang show={head.labelMissing} />
              </label>
              <label className={STACK}>
                {t('studio.titleField', lang)}
                <NativeSelect
                  value={head.titleField}
                  onChange={(e) => add(headOps(head, { titleField: e.target.value }, lang))}
                  className="w-auto min-w-48"
                >
                  <option value="">—</option>
                  {rows.map((r) => (
                    <option key={r.name} value={r.name}>
                      {r.name}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <label className={STACK}>
                {t('studio.icon', lang)}
                <IconSelect
                  label={t('studio.icon', lang)}
                  value={head.settings.icon}
                  onChange={(v) => add(objectSettingOps(head, 'icon', v))}
                />
              </label>
              {(['naming', 'description'] as const).map((k) => (
                <label key={k} className={STACK}>
                  {t(`studio.object.${k}`, lang)}
                  <Input
                    data-text={FIELD_TEXT_FORMS[k]}
                    defaultValue={head.settings[k]}
                    placeholder={HEAD_PLACEHOLDERS[k]}
                    onBlur={(e) => add(objectSettingOps(head, k, e.target.value))}
                    className="w-56"
                  />
                </label>
              ))}
              {model.app.currencies || head.currency.field ? (
                <>
                  <label className={STACK}>
                    {t('studio.object.currency', lang)}
                    <Choice
                      name={t('studio.object.currency', lang)}
                      value={head.currency.field}
                      options={[
                        ...rows.filter((r) => r.type === 'select').map((r) => r.name),
                        ...(rows.some((r) => r.name === 'currency') ? [] : [NEW_CURRENCY]),
                      ]}
                      empty={t('studio.object.oneCurrency', lang)}
                      show={(x) => (x === NEW_CURRENCY ? t('studio.object.newCurrency', lang) : x)}
                      onChange={(v) =>
                        add(
                          v === NEW_CURRENCY
                            ? currencyFieldOps(model.app.currency ?? '', model.app.currencies ?? [])
                            : currencyOps(head, 'field', v),
                        )
                      }
                    />
                  </label>
                  {head.currency.field ? (
                    <label className={STACK}>
                      {t('studio.object.rateDay', lang)}
                      <Choice
                        name={t('studio.object.rateDay', lang)}
                        value={head.currency.date}
                        options={rows
                          .filter((r) => r.type === 'date' || r.type === 'datetime')
                          .map((r) => r.name)}
                        empty={t('studio.object.dayMade', lang)}
                        onChange={(v) => add(currencyOps(head, 'date', v))}
                      />
                    </label>
                  ) : null}
                </>
              ) : null}
              <div className="text-sm">
                <FieldList
                  label={t('studio.object.search', lang)}
                  addLabel={t('studio.addSearch', lang)}
                  itemPrefix={`${t('studio.object.search', lang)} `}
                  items={head.settings.search.split('|').filter(Boolean)}
                  fields={[
                    ...(head.settings.naming ? ['record_name'] : []),
                    ...rows
                      .filter((r) => (SEARCH_TYPES as readonly string[]).includes(r.type))
                      .map((r) => r.name),
                  ]}
                  onChange={(v) => add(objectSettingOps(head, 'search', v.join('|')))}
                />
              </div>
              <label className="flex items-center gap-2 self-end py-2 text-sm">
                <Checkbox
                  checked={head.settings.comments !== 'false'}
                  onCheckedChange={(v) =>
                    add(objectSettingOps(head, 'comments', v === true ? 'true' : 'false'))
                  }
                />
                {t('studio.object.comments', lang)}
              </label>
              <label className="flex items-center gap-2 self-end py-2 text-sm">
                <Checkbox
                  checked={head.settings.repeat === 'true'}
                  onCheckedChange={(v) => add(objectSettingOps(head, 'repeat', v ? 'true' : ''))}
                />
                {t('studio.object.repeat', lang)}
              </label>
            </>
          )}
          <span className="self-end">
            <MenuButton item={objectName} />
          </span>
        </div>
        <div className={cn(CARD, 'flex flex-col gap-3')}>
          <h3 className="text-sm font-semibold">{t('studio.fields', lang)}</h3>
          <FieldsTable
            rows={rows}
            object={extend ?? path.replace(/^.*\/|\.ya?ml$/g, '')}
            version={d.version}
            saved={saved}
            targets={targets}
            toggled={toggled}
            onToggle={(ref, o) => setToggled((x) => ({ ...x, [ref]: o }))}
            onOps={(ops) => {
              const text = d.text ?? '';
              const all = withTitle(head, ops, remindersOf(text), keepOf(text));
              if (typeof all === 'string') return add(all);
              const rules = followRules(rulesOf(text), all);
              const together = followUnique(text, all);
              const gone = [...rules.lost, ...together.lost];
              const tag = d.file.data?.tag ?? '';
              if (gone.length)
                setLost((x) => ({
                  tag,
                  names: [...(x.tag === tag ? x.names : []), ...gone],
                }));
              add([...all, ...followEmails(emailsOf(text), all), ...rules.ops, ...together.ops]);
            }}
          />
        </div>
      </section>
      {extend ? <PackageFields object={extend} skip={rows.map((r) => r.name)} /> : null}
      {extend ? null : (
        <ChecksEditor
          d={d}
          path={path}
          fields={rows}
          lost={d.file.data.tag === lost.tag ? lost.names : []}
        />
      )}
      {extend ? null : <UniqueEditor d={d} path={path} fields={rows} />}
      <PermissionsEditor d={d} fields={every} />
      {extend ? null : <WorkflowEditor d={d} object={objectName} fields={rows} />}
      {extend ? null : <RemindersEditor d={d} fields={rows} />}
      {extend ? null : <EmailsEditor d={d} object={objectName} fields={rows} />}
      {extend ? null : <KeepEditor d={d} fields={rows} />}
      {extend || !source.studioDeleteObject ? null : (
        <div>
          <DeleteButton
            name={objectName}
            hint={t('studio.deleteObjectHint', lang)}
            onDelete={() => source.studioDeleteObject!(objectName)}
          />
        </div>
      )}
    </div>
  );
}

/** The fields of the object, or the columns of its child table `table` (faz-19/03a). */
function FieldsTable({
  rows,
  outer = [],
  object,
  table,
  version,
  saved,
  targets,
  toggled,
  onToggle,
  onOps,
}: {
  rows: FieldRow[];
  /** Fields of the record a child table is in. */
  outer?: FieldRow[];
  object: string;
  table?: FieldRow;
  version: string;
  /** Fields and options in the saved file (`savedNames`): renaming a field keeps its data. */
  saved: Set<string>;
  targets: string[];
  toggled: Record<string, boolean>;
  onToggle: (ref: string, open: boolean) => void;
  onOps: (ops: PatchOp[] | string) => void;
}) {
  const { lang } = useApp();
  const [fresh, setFresh] = useState<NewField[]>([]);
  const siblings = [...rows, ...outer.filter((o) => !rows.some((r) => r.name === o.name))];
  const prefix = table ? `${table.name} ` : '';
  // Such a field opens for its setting, and stays open once that is given.
  const openFor = (ref: string, type: string) => {
    if (['select', 'multiselect', 'link', 'table'].includes(type)) onToggle(ref, true);
  };
  const edit = (row: FieldRow, e: FieldEdit) => {
    if (e.type) openFor(row.ref, e.type);
    onOps(editOps(row, e, lang));
  };
  const rename = (row: FieldRow, to: string) =>
    onOps(renameOps(rows, row, to, wasSaved(saved, row, table)));
  const addFields = () => {
    const r = newFieldsOps(rows, fresh, lang, table);
    onOps(r);
    if (typeof r === 'string') return;
    for (const o of r)
      if ((o.set as { type: string }).type === 'table') onToggle(o.at.split('.').at(-1)!, true);
    setFresh([]);
  };
  return (
    <>
      {table ? <p className={HEAD}>{t('studio.tableFields', lang, { name: table.name })}</p> : null}
      <table
        className="w-full text-sm"
        {...(table ? { 'aria-label': t('studio.tableFields', lang, { name: table.name }) } : {})}
      >
        <thead>
          <tr className="text-left text-xs text-muted">
            <th className="py-1 pr-2">{t('studio.name', lang)}</th>
            <th className="py-1 pr-2">{t('studio.type', lang)}</th>
            <th className="py-1 pr-2">{t('studio.label', lang)}</th>
            <th className="py-1 pr-2">{t('studio.required', lang)}</th>
            <th className="py-1 pr-2">{t('studio.unique', lang)}</th>
            <th className="py-1 pr-2">{t('studio.default', lang)}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <FieldLine
              key={`${r.name}/${version}`}
              row={r}
              siblings={siblings}
              object={object}
              targets={targets}
              savedOptions={r.optionItems
                .map(optionValue)
                .filter((v) =>
                  saved.has(
                    `${table?.renamedFrom || table?.name || ''}.${r.renamedFrom || r.name}=${v}`,
                  ),
                )}
              open={toggled[r.ref] ?? needsSetting(r)}
              onOpen={(o) => onToggle(r.ref, o)}
              onEdit={edit}
              onOps={onOps}
              onRename={rename}
              columns={
                r.type === 'table' && !table ? (
                  <FieldsTable
                    rows={r.children}
                    outer={rows}
                    object={object}
                    table={r}
                    version={version}
                    saved={saved}
                    targets={targets}
                    toggled={toggled}
                    onToggle={onToggle}
                    onOps={onOps}
                  />
                ) : null
              }
            />
          ))}
        </tbody>
      </table>
      <div className="flex flex-col items-start gap-2">
        <NewFields
          prefix={prefix}
          fields={fresh}
          tables={!table}
          onChange={setFresh}
          onEnter={addFields}
        />
        <Button
          variant="secondary"
          onClick={addFields}
          disabled={!fresh.some((f) => f.label.trim())}
          {...(table ? { 'aria-label': `${prefix}${t('studio.addField', lang)}` } : {})}
        >
          {t('studio.addField', lang)}
        </Button>
      </div>
    </>
  );
}

/** Choice of a field that does not exist yet; no field name has a `+`. */
const NEW_CURRENCY = '+currency';
const HEAD_PLACEHOLDERS = { naming: 'PO-{YYYY}-{#####}', description: '' };

/**
 * The options of a select field: value, label, color and order (faz-19/02, faz-20/05b). The
 * value of a saved option stays: records hold it, and what people read is its label.
 */
export function OptionsTable({
  row,
  saved,
  onOps,
}: {
  row: OptionsOwner;
  /** Values in the saved file. */
  saved: readonly string[];
  onOps: (ops: PatchOp[] | string) => void;
}) {
  const { lang } = useApp();
  const [fresh, setFresh] = useState('');
  const rows = optionRows(row, lang);
  const items = row.optionItems;
  const add = () => {
    const more = fresh.split(/[,|]/).flatMap((x) => x.trim() || []);
    if (more.length) onOps(optionListOps(row, [...items, ...more]));
  };
  const move = (i: number, by: number) => {
    const next = items.filter((_, j) => j !== i);
    next.splice(Math.max(0, i + by), 0, items[i]);
    onOps(optionListOps(row, next));
  };
  const button = (o: string, k: 'up' | 'down' | 'remove', onClick: () => void) => (
    <RowButton does={k} label={`${row.ref} ${o} ${t(`studio.${k}`, lang)}`} onClick={onClick} />
  );
  return (
    <div className="flex w-full flex-col items-start gap-2">
      {rows.length ? (
        <table className="text-sm" aria-label={`${row.ref} ${t('studio.set.options', lang)}`}>
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1 pr-2 font-medium">{t('studio.optionValue', lang)}</th>
              <th className="py-1 pr-2 font-medium">{t('studio.label', lang)}</th>
              <th className="py-1 pr-2 font-medium">{t('studio.tone', lang)}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((o, i) => (
              <tr key={o.value}>
                <td className="py-1 pr-2 font-mono">
                  {saved.includes(o.value) ? (
                    o.value
                  ) : (
                    <Input
                      aria-label={`${row.ref} ${o.value} ${t('studio.optionValue', lang)}`}
                      defaultValue={o.value}
                      onBlur={(e) => onOps(renameOptionOps(row, i, e.target.value))}
                      className="w-36"
                    />
                  )}
                </td>
                <td className="py-1 pr-2">
                  <Input
                    aria-label={`${row.ref} ${o.value} ${t('studio.label', lang)}`}
                    defaultValue={o.label}
                    placeholder={o.labelFallback === o.value ? humanize(o.value) : o.labelFallback}
                    onBlur={(e) => onOps(optionOps(row, i, { label: e.target.value }, lang))}
                    className="w-48"
                  />
                </td>
                <td className="py-1 pr-2">
                  <span className="flex items-center gap-2">
                    <NativeSelect
                      aria-label={`${row.ref} ${o.value} ${t('studio.tone', lang)}`}
                      value={o.tone}
                      onChange={(e) => onOps(optionOps(row, i, { tone: e.target.value }, lang))}
                      className="w-auto min-w-36"
                    >
                      <option value="">{t('studio.toneAuto', lang)}</option>
                      {TONES.map((x) => (
                        <option key={x} value={x}>
                          {t(`studio.tone.${x}`, lang)}
                        </option>
                      ))}
                    </NativeSelect>
                    {(TONES as readonly string[]).includes(o.tone) ? (
                      <Badge tone={o.tone as OptionTone}>{o.label || o.labelFallback}</Badge>
                    ) : null}
                  </span>
                </td>
                <td className="whitespace-nowrap">
                  {button(o.value, 'up', () => move(i, -1))}
                  {button(o.value, 'down', () => move(i, 1))}
                  {button(o.value, 'remove', () =>
                    onOps(
                      optionListOps(
                        row,
                        items.filter((_, j) => j !== i),
                      ),
                    ),
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <span className="flex items-center gap-2">
        <Input
          aria-label={`${row.ref} ${t('studio.newOption', lang)}`}
          data-text="names"
          placeholder={t('studio.optionsHint', lang)}
          value={fresh}
          onChange={(e) => setFresh(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') add();
          }}
          className="w-56"
        />
        <Button
          variant="secondary"
          size="sm"
          aria-label={`${row.ref} ${t('studio.addOption', lang)}`}
          disabled={!fresh.trim()}
          onClick={add}
        >
          {t('studio.addOption', lang)}
        </Button>
      </span>
    </div>
  );
}

/** The files an attachment takes: kinds to tick, other types typed (faz-21/05). */
function FileTypes({
  name,
  value,
  onChange,
}: {
  name: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { lang } = useApp();
  const { kinds, rest } = fileKinds(value);
  return (
    <div className="flex flex-col gap-1">
      {t('studio.set.accept', lang)}
      <Picks
        name={name}
        prefix={`${name} `}
        options={(Object.keys(FILE_KINDS) as FileKind[]).map((k) => ({
          value: k,
          label: t(`studio.files.${k}`, lang),
        }))}
        value={kinds}
        onChange={(v) => onChange(acceptText(v as FileKind[], rest))}
      >
        <Input
          aria-label={`${name} ${t('studio.files.other', lang)}`}
          data-text="files"
          defaultValue={rest}
          placeholder={t('studio.files.other', lang)}
          onBlur={(e) => onChange(acceptText(kinds, e.target.value))}
          className="w-40"
        />
      </Picks>
      {value ? null : <span className="text-muted">{t('studio.files.any', lang)}</span>}
    </div>
  );
}

/** Values the sample data takes, a line each; the last line is always empty (faz-21/05). */
function SampleValues({
  name,
  values,
  onChange,
}: {
  name: string;
  values: string[];
  onChange: (values: string[]) => void;
}) {
  const { lang } = useApp();
  return (
    <div role="group" aria-label={name} className="flex flex-col gap-1">
      {t('studio.set.sample', lang)}
      {[...values, ''].map((v, i) => (
        <Input
          key={i}
          aria-label={`${name} ${i + 1}`}
          defaultValue={v}
          onBlur={(e) => {
            // The input shows a value of several lines as one: left alone it stays as it is.
            const next = e.target.value.trim();
            if (next !== v.replace(/[\r\n]/g, '').trim())
              onChange([...values.slice(0, i), next, ...values.slice(i + 1)].filter(Boolean));
          }}
          className="w-64"
        />
      ))}
    </div>
  );
}

/** The default of a field: picked where the values are known, typed otherwise. */
function DefaultValue({
  row,
  name,
  onChange,
}: {
  row: FieldRow;
  name: string;
  onChange: (value: string) => void;
}) {
  const { lang } = useApp();
  const options = optionRows(row, lang);
  if (row.type === 'multiselect')
    return (
      <Picks
        name={name}
        prefix={`${name} `}
        options={options.map((o) => ({ value: o.value, label: o.label || o.labelFallback }))}
        value={row.default.split('|')}
        onChange={(v) => onChange(v.join('|'))}
        className="flex-col items-start"
      />
    );
  if ((row.type === 'select' && !isFormula(row.default)) || row.type === 'bool')
    return (
      <Choice
        name={name}
        value={row.default}
        options={row.type === 'bool' ? ['true', 'false'] : options.map((o) => o.value)}
        show={(v) =>
          row.type === 'bool'
            ? studioName('value', v, lang)
            : options.find((o) => o.value === v)?.label || humanize(v)
        }
        empty="—"
        onChange={onChange}
        className="w-36"
      />
    );
  return (
    <Input
      aria-label={name}
      data-text="default"
      defaultValue={row.default}
      title={row.default}
      placeholder={row.type === 'date' ? '= start + 14' : undefined}
      onBlur={(e) => onChange(e.target.value)}
      className="w-24"
    />
  );
}

function FieldLine({
  row,
  siblings,
  object,
  targets,
  savedOptions,
  open,
  onOpen,
  onEdit,
  onOps,
  onRename,
  columns,
}: {
  row: FieldRow;
  /** Fields a link filter can refer to: of the row, then of the record. */
  siblings: FieldRow[];
  /** The object of the file. */
  object: string;
  /** Objects a link may point at. */
  targets: string[];
  /** Options of the field in the saved file. */
  savedOptions: readonly string[];
  /** Whether the settings below the line show. */
  open: boolean;
  onOpen: (open: boolean) => void;
  onEdit: (row: FieldRow, e: FieldEdit) => void;
  onOps: (ops: PatchOp[] | string) => void;
  onRename: (row: FieldRow, to: string) => void;
  /** The table of a child table's columns. */
  columns: React.ReactNode;
}) {
  const { lang } = useApp();
  const model = useSpecModel();
  const roles = useSpecRoles();
  const objectName = useObjectNames();
  const name = (
    k:
      | 'type'
      | 'label'
      | 'required'
      | 'unique'
      | 'default'
      | 'remove'
      | 'settings'
      | 'up'
      | 'down'
      | 'rename',
  ) => `${row.ref} ${t(`studio.${k}`, lang)}`;
  const problems = open ? ownProblems(row) : row.problems;
  const setting = (k: string) => `${row.ref} ${t(`studio.set.${k}` as MessageKey, lang)}`;
  const to = row.settings['to'];
  const linked = model.objects.find((o) => o.name === to);
  const target = linked ? condFields(modelRows(linked, lang), lang) : [];
  // Counts and sums of the records that link here; only where there are some.
  const over = countable(row, object, model.objects);
  const counted = over.counted ? condFields(modelRows(over.counted, lang), lang) : [];
  // The link filter has its own editor where the linked object is known; users take none.
  const shownSettings = settingsOf(row.type, row.ref !== row.name).filter(
    (k) =>
      !['options', 'read', 'write', 'accept', 'sample', 'pattern_message'].includes(k) &&
      (!(k === 'count' || k === 'sum') || over[k].length || row.settings[k]) &&
      (k !== 'via' || over.via.length > 1 || row.settings[k]) &&
      (k !== 'live' || row.settings['fetch'] || row.settings[k]) &&
      (k !== 'where' || (row.settings[k] && !counted.length)) &&
      (k !== 'currency' || model.app.currencies || row.settings[k]) &&
      (k !== 'filter' || !(target.length || (to === 'user' && !row.settings['filter']))),
  );
  const lastOver = shownSettings.filter((k) => k === 'count' || k === 'sum' || k === 'via').at(-1);
  const types: string[] = FIELD_TYPES.includes(row.type as (typeof FIELD_TYPES)[number])
    ? [...FIELD_TYPES]
    : [row.type, ...FIELD_TYPES];
  return (
    <>
      <tr className="border-t border-border align-top">
        <td className={cn('py-2.5 pr-2', NAME, 'min-w-24 text-xs')}>{row.name}</td>
        <td className="py-1 pr-2">
          <NativeSelect
            aria-label={name('type')}
            className="w-max max-w-none"
            value={row.type}
            onChange={(e) => onEdit(row, { type: e.target.value })}
          >
            {types.map((x) => (
              <option key={x} value={x}>
                {studioName('type', x, lang)}
              </option>
            ))}
          </NativeSelect>
        </td>
        <td className="py-1 pr-2">
          <Input
            aria-label={name('label')}
            className="min-w-24"
            defaultValue={row.label}
            placeholder={row.labelFallback || humanize(row.name)}
            onBlur={(e) => onEdit(row, { label: e.target.value })}
            {...(row.labelMissing ? { 'aria-description': t('studio.missingLang', lang) } : {})}
          />
          <MissingLang show={row.labelMissing} />
        </td>
        <td className="py-2 pr-2">
          <Checkbox
            aria-label={name('required')}
            checked={row.required}
            onCheckedChange={(v) => onEdit(row, { required: v === true })}
          />
        </td>
        <td className="py-2 pr-2">
          {row.unique || hasColumn(row.type, 'unique') ? (
            <Checkbox
              aria-label={name('unique')}
              checked={row.unique}
              onCheckedChange={(v) => onEdit(row, { unique: v === true })}
            />
          ) : null}
        </td>
        <td className="py-1 pr-2">
          {row.default || hasColumn(row.type, 'default') ? (
            <DefaultValue
              row={row}
              name={name('default')}
              onChange={(v) => onEdit(row, { default: v })}
            />
          ) : null}
        </td>
        <td className="w-px py-1 text-right whitespace-nowrap">
          <IconButton
            size="sm"
            className={cn(
              'w-7',
              open ? 'bg-accent-soft text-accent' : 'text-muted hover:text-text',
            )}
            icon={<Icon name="settings" />}
            title={t('studio.settings', lang)}
            aria-label={name('settings')}
            aria-expanded={open}
            onClick={() => onOpen(!open)}
          />
          <RowButton does="up" label={name('up')} onClick={() => onOps(moveOps(row, -1))} />
          <RowButton does="down" label={name('down')} onClick={() => onOps(moveOps(row, 1))} />
          <RowButton
            does="remove"
            label={name('remove')}
            onClick={() => onOps(removeFieldOps(row))}
          />
        </td>
      </tr>
      {open ? (
        <tr>
          <td colSpan={7} className="pb-2">
            <div className="flex flex-wrap items-start gap-3 rounded-sd-sm bg-surface-2 p-3 text-sm">
              <label className={STACK}>
                {t('studio.rename', lang)}
                <Input
                  aria-label={name('rename')}
                  defaultValue={row.name}
                  onBlur={(e) => onRename(row, e.target.value)}
                  className="w-40"
                />
              </label>
              {'filter' in row.settings && row.settings['to'] && target.length ? (
                <ConditionEditor
                  label={t('studio.set.filter', lang)}
                  name={setting('filter')}
                  value={row.settings['filter'] ?? ''}
                  fields={target}
                  refs={refFields(siblings, row.name, lang)}
                  placeholder="active=true"
                  onChange={(v) => onOps(settingOps(row, 'filter', v))}
                />
              ) : null}
              {shownSettings.map((k) => (
                <Fragment key={k}>
                  <label className={STACK}>
                    {t(`studio.set.${k}` as MessageKey, lang)}
                    {FLAG_SETTINGS.has(k) ? (
                      <NativeSelect
                        aria-label={setting(k)}
                        value={row.settings[k] ?? ''}
                        onChange={(e) => onOps(settingOps(row, k, e.target.value))}
                      >
                        <option value="">—</option>
                        <option value="true">{t('value.yes', lang)}</option>
                        <option value="false">{t('value.no', lang)}</option>
                      </NativeSelect>
                    ) : k === 'currency' ? (
                      <Choice
                        name={setting(k)}
                        value={row.settings[k] ?? ''}
                        options={['app']}
                        empty={t('studio.set.ofRecord', lang)}
                        show={() => t('studio.set.ofApp', lang)}
                        onChange={(v) => onOps(settingOps(row, k, v))}
                      />
                    ) : k === 'count' || k === 'sum' || k === 'via' ? (
                      <Choice
                        name={setting(k)}
                        value={row.settings[k] ?? ''}
                        options={over[k]}
                        {...(k === 'count' ? { show: objectName } : {})}
                        empty="—"
                        onChange={(v) =>
                          onOps(k === 'via' ? settingOps(row, k, v) : countOps(row, k, v))
                        }
                      />
                    ) : k === 'fetch' || k === 'widget' ? (
                      <Choice
                        name={setting(k)}
                        value={row.settings[k] ?? ''}
                        options={
                          k === 'fetch'
                            ? fetchable(row, siblings, model.objects)
                            : (model.components ?? []).filter((c) => c.view).map((c) => c.name)
                        }
                        empty="—"
                        onChange={(v) => onOps(settingOps(row, k, v))}
                      />
                    ) : k === 'format' || k === 'code' || k === 'to' ? (
                      <NativeSelect
                        aria-label={setting(k)}
                        value={row.settings[k] ?? ''}
                        onChange={(e) => onOps(settingOps(row, k, e.target.value))}
                      >
                        <option value="">—</option>
                        {[
                          ...new Set([
                            ...(k === 'to'
                              ? targets
                              : k === 'code'
                                ? CODES
                                : row.type === 'decimal'
                                  ? ['percent']
                                  : TEXT_FORMATS),
                            row.settings[k] ?? '',
                          ]),
                        ]
                          .filter(Boolean)
                          .map((x) => (
                            <option key={x} value={x}>
                              {k === 'to'
                                ? objectName(x)
                                : k === 'code'
                                  ? CODE_NAMES[x]
                                  : studioName('type', x, lang)}
                            </option>
                          ))}
                      </NativeSelect>
                    ) : (
                      <Input
                        aria-label={setting(k)}
                        data-text={FIELD_TEXT_FORMS[k]}
                        defaultValue={row.settings[k] ?? ''}
                        placeholder={PLACEHOLDERS[k] ?? ''}
                        onBlur={(e) => onOps(settingOps(row, k, e.target.value))}
                        className={WIDE.has(k) ? 'w-64' : 'w-28'}
                      />
                    )}
                  </label>
                  {k === 'pattern' && row.settings[k] ? (
                    <label className={STACK}>
                      {t('studio.set.pattern_message', lang)}
                      <Input
                        aria-label={setting('pattern_message')}
                        defaultValue={row.patternWords.label}
                        placeholder={row.patternWords.labelFallback}
                        maxLength={200}
                        onBlur={(e) =>
                          onOps(
                            labelOps(
                              `${row.path}.pattern_message`,
                              row.patternWords,
                              e.target.value,
                              lang,
                            ),
                          )
                        }
                        className="w-64"
                      />
                    </label>
                  ) : null}
                  {k === lastOver && counted.length ? (
                    <ConditionEditor
                      label={t('studio.set.where', lang)}
                      name={setting('where')}
                      value={row.settings['where'] ?? ''}
                      fields={counted}
                      placeholder="status=confirmed"
                      onChange={(v) => onOps(settingOps(row, 'where', v))}
                    />
                  ) : null}
                </Fragment>
              ))}
              {row.renamedFrom ? (
                <p className="text-muted">
                  {t('studio.renamedFrom', lang, { name: row.renamedFrom })}
                </p>
              ) : null}
              {(['read', 'write'] as const).map((k) => {
                const on = (row.settings[k] ?? '').split('|').filter(Boolean);
                return (
                  <RolePicks
                    key={k}
                    legend={t(`studio.set.${k}`, lang)}
                    className="w-full"
                    name={setting(k)}
                    hint={t('studio.everyone', lang)}
                    roles={[...new Set([...roles, ...on])]}
                    value={on}
                    onChange={(v) => onOps(settingOps(row, k, v.join('|')))}
                  />
                );
              })}
              {row.type === 'attachment' ? (
                <FileTypes
                  name={setting('accept')}
                  value={row.settings['accept'] ?? ''}
                  onChange={(v) => onOps(settingOps(row, 'accept', v))}
                />
              ) : null}
              {settingsOf(row.type).includes('sample') ? (
                <SampleValues
                  name={setting('sample')}
                  values={(row.settings['sample'] ?? '').split('|').filter(Boolean)}
                  onChange={(v) => onOps(settingOps(row, 'sample', v.join('|')))}
                />
              ) : null}
              {row.type.endsWith('select') ? (
                <OptionsTable row={row} saved={savedOptions} onOps={onOps} />
              ) : null}
              {columns ? <div className="flex w-full flex-col gap-2">{columns}</div> : null}
            </div>
          </td>
        </tr>
      ) : null}
      {problems.length ? (
        <tr>
          <td colSpan={7} className="pb-2 text-sm text-danger">
            {problems.map((p, i) => (
              <span key={i} className="block">
                <span className="font-mono">{p.code}</span> {p.message}{' '}
                <span className="text-muted">{p.hint}</span>
              </span>
            ))}
          </td>
        </tr>
      ) : null}
    </>
  );
}

/** Marks a label that has no text in the current language (D-116). */
function MissingLang({ show }: { show: boolean }) {
  const { lang } = useApp();
  if (!show) return null;
  return (
    <span className="text-xs text-warning" data-missing-lang={lang}>
      {t('studio.missingLang', lang)}
    </span>
  );
}
