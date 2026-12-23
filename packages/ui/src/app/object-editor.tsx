// SPDX-License-Identifier: AGPL-3.0-or-later
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../components/button.js';
import { Badge, Spinner } from '../components/feedback.js';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { TONES, type OptionTone } from '@specdesk/spec/browser';
import { label, t, type MessageKey } from '../i18n.js';
import {
  FIELD_TYPES,
  FLAG_SETTINGS,
  addFieldOps,
  allRows,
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
  settingsOf,
  wasSaved,
  type FieldEdit,
  type FieldRow,
  type PatchOp,
} from '../model/object-editor.js';
import type { StudioDiagnostic } from '../model/studio.js';
import { condFields, refFields } from '../model/conditions.js';
import { ConditionEditor } from './condition-editor.js';
import { DeleteButton } from './delete-button.js';
import { useApp } from './context.js';
import { PermissionsEditor, WorkflowEditor } from './access-editor.js';
import { IconSelect } from './icon-select.js';
import { MenuButton } from './menu-editor.js';
import { useStudioDraft } from './studio-draft.js';

/**
 * Field table of one object file (Phase 7/03a). Edits collect as patch ops; every change runs a
 * dry run on the server, whose new text and check messages the table shows until Save.
 */
const PLACEHOLDERS: Record<string, string> = {
  options: 'a|b|c',
  accept: 'image/*|.pdf',
  max_size: '5MB',
  read: 'role|role',
  write: 'role|role',
  sample: 'a|b|c',
  fetch: 'link.field',
};
/** Settings that need a wide input. */
const WIDE = new Set(['options', 'computed', 'filter', 'accept', 'sample', 'description']);

/** A new select, link or table is not complete without its setting: show where it goes. */
const needsSetting = (r: FieldRow) =>
  (r.type.endsWith('select') && !r.settings['options']) ||
  (r.type === 'link' && !r.settings['to']) ||
  (r.type === 'table' && !r.children.length);

/** Fields and permissions of a package object, read-only (faz-10/05). */
export function PackageFields({ object, skip = [] }: { object: string; skip?: string[] }) {
  const { lang, model } = useApp();
  const def = model.objects.find((o) => o.name === object);
  if (!def) return null;
  const fields = def.fields.filter((f) => !skip.includes(f.name));
  return (
    <section aria-label={t('studio.packageFields', lang)} className="flex flex-col gap-2">
      <h3 className="font-semibold">{t('studio.packageFields', lang)}</h3>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-muted">
            <th className="py-1 pr-2">{t('studio.name', lang)}</th>
            <th className="py-1 pr-2">{t('studio.type', lang)}</th>
            <th className="py-1 pr-2">{t('studio.label', lang)}</th>
          </tr>
        </thead>
        <tbody>
          {fields.map((f) => (
            <tr key={f.name} className="border-t border-border">
              <td className="py-1 pr-2 font-mono">{f.name}</td>
              <td className="py-1 pr-2">{f.type}</td>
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
  const { lang, model, source } = useApp();
  const d = useStudioDraft(path, checked);
  // Kept here: a line starts over with every change, its open settings should not close.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const files = useQuery({
    queryKey: ['studio', 'files'],
    queryFn: () => source.studioFiles!(),
    enabled: Boolean(source.studioFiles),
  });

  if (d.file.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (d.file.isError) return <p className="text-sm text-danger">{String(d.file.error)}</p>;

  const { rows, error } = objectFields(d.text ?? '', lang, d.diagnostics);
  const head = objectHead(d.text ?? '', lang);
  const saved = new Set(allRows(objectFields(d.file.data.text).rows).map((r) => r.ref));
  // New objects are on disk before the running app knows them; `user` is built in.
  const written = (files.data ?? []).flatMap(
    (f) => /^objects\/([a-z][a-z0-9_]*)\.yaml$/.exec(f.path)?.[1] ?? [],
  );
  const targets = [...new Set([...model.objects.map((o) => o.name), ...written, 'user'])];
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
        <h3 className="font-semibold">{t('studio.fields', lang)}</h3>
        {d.bar}
        {error ? <p className="text-sm text-danger">{error}</p> : null}
        <div className="flex flex-wrap items-end gap-3" key={`head/${d.version}`}>
          {extend ? null : (
            <>
              <label className="flex flex-col gap-1 text-sm">
                {t('studio.objectLabel', lang)}
                <Input
                  defaultValue={head.label}
                  placeholder={head.labelFallback}
                  onBlur={(e) => add(headOps(head, { label: e.target.value }, lang))}
                  className="w-56"
                  {...(head.labelMissing
                    ? { 'aria-description': t('studio.missingLang', lang) }
                    : {})}
                />
                <MissingLang show={head.labelMissing} />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t('studio.titleField', lang)}
                <NativeSelect
                  value={head.titleField}
                  onChange={(e) => add(headOps(head, { titleField: e.target.value }, lang))}
                  className="w-48"
                >
                  <option value="">—</option>
                  {rows.map((r) => (
                    <option key={r.name} value={r.name}>
                      {r.name}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t('studio.icon', lang)}
                <IconSelect
                  label={t('studio.icon', lang)}
                  value={head.settings.icon}
                  onChange={(v) => add(objectSettingOps(head, 'icon', v))}
                />
              </label>
              {(['naming', 'search', 'description'] as const).map((k) => (
                <label key={k} className="flex flex-col gap-1 text-sm">
                  {t(`studio.object.${k}`, lang)}
                  <Input
                    defaultValue={head.settings[k]}
                    placeholder={HEAD_PLACEHOLDERS[k]}
                    onBlur={(e) => add(objectSettingOps(head, k, e.target.value))}
                    className="w-56"
                  />
                </label>
              ))}
              <label className="flex items-center gap-2 py-2 text-sm">
                <Checkbox
                  checked={head.settings.comments !== 'false'}
                  onCheckedChange={(v) =>
                    add(objectSettingOps(head, 'comments', v === true ? 'true' : 'false'))
                  }
                />
                {t('studio.object.comments', lang)}
              </label>
            </>
          )}
          <MenuButton item={objectName} />
        </div>
        <FieldsTable
          rows={rows}
          version={d.version}
          saved={saved}
          targets={targets}
          toggled={toggled}
          onToggle={(ref, o) => setToggled((x) => ({ ...x, [ref]: o }))}
          onOps={(ops) => add(withTitle(head, ops))}
        />
      </section>
      {extend ? <PackageFields object={extend} skip={rows.map((r) => r.name)} /> : null}
      <PermissionsEditor d={d} fields={every} />
      {extend ? null : <WorkflowEditor d={d} fields={rows} />}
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
  table?: FieldRow;
  version: string;
  /** Refs of the fields in the saved file: renaming one keeps its data. */
  saved: Set<string>;
  targets: string[];
  toggled: Record<string, boolean>;
  onToggle: (ref: string, open: boolean) => void;
  onOps: (ops: PatchOp[] | string) => void;
}) {
  const { lang } = useApp();
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<string>('text');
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
  const addField = () => {
    const r = addFieldOps(rows, newName, newType, table);
    onOps(r);
    if (typeof r === 'string') return;
    openFor(`${table ? `${table.ref}.` : ''}${newName.trim()}`, newType);
    setNewName('');
  };
  return (
    <>
      {table ? (
        <p className="font-medium">{t('studio.tableFields', lang, { name: table.name })}</p>
      ) : null}
      <table
        className="w-full text-sm"
        {...(table ? { 'aria-label': t('studio.tableFields', lang, { name: table.name }) } : {})}
      >
        <thead>
          <tr className="text-left text-muted">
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
              targets={targets}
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
      <div className="flex flex-wrap items-end gap-2">
        <Input
          aria-label={`${prefix}${t('studio.newName', lang)}`}
          placeholder={t('studio.newName', lang)}
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') addField();
          }}
          className="max-w-48"
        />
        <NativeSelect
          aria-label={`${prefix}${t('studio.newType', lang)}`}
          value={newType}
          onChange={(e) => setNewType(e.target.value)}
          className="max-w-36"
        >
          {FIELD_TYPES.filter((x) => !(table && x === 'table')).map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </NativeSelect>
        <Button
          variant="secondary"
          onClick={addField}
          disabled={!newName.trim()}
          {...(table ? { 'aria-label': `${prefix}${t('studio.addField', lang)}` } : {})}
        >
          {t('studio.addField', lang)}
        </Button>
      </div>
    </>
  );
}

const HEAD_PLACEHOLDERS = { naming: 'PO-{YYYY}-{#####}', search: 'field|field', description: '' };

const TEXT_FORMATS = ['email', 'phone', 'url'];

/** Label and color of every option of a select field (faz-19/02). */
function OptionsTable({ row, onOps }: { row: FieldRow; onOps: (ops: PatchOp[]) => void }) {
  const { lang } = useApp();
  const rows = optionRows(row, lang);
  if (!rows.length) return null;
  return (
    <table className="text-sm" aria-label={`${row.ref} ${t('studio.set.options', lang)}`}>
      <thead>
        <tr className="text-left text-muted">
          <th className="py-1 pr-2 font-medium">{t('studio.optionValue', lang)}</th>
          <th className="py-1 pr-2 font-medium">{t('studio.label', lang)}</th>
          <th className="py-1 pr-2 font-medium">{t('studio.tone', lang)}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((o, i) => (
          <tr key={o.value}>
            <td className="py-1 pr-2 font-mono">{o.value}</td>
            <td className="py-1 pr-2">
              <Input
                aria-label={`${row.ref} ${o.value} ${t('studio.label', lang)}`}
                defaultValue={o.label}
                placeholder={o.labelFallback}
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
                  className="w-36"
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
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function FieldLine({
  row,
  siblings,
  targets,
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
  /** Objects a link may point at. */
  targets: string[];
  /** Whether the settings below the line show. */
  open: boolean;
  onOpen: (open: boolean) => void;
  onEdit: (row: FieldRow, e: FieldEdit) => void;
  onOps: (ops: PatchOp[]) => void;
  onRename: (row: FieldRow, to: string) => void;
  /** The table of a child table's columns. */
  columns: React.ReactNode;
}) {
  const { lang, model } = useApp();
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
  const setting = (k: string) => `${row.ref} ${k}`;
  const to = row.settings['to'];
  const linked = model.objects.find((o) => o.name === to);
  const target = linked ? condFields(modelRows(linked, lang), lang) : [];
  // The link filter has its own editor where the linked object is known; users take none.
  const shownSettings = settingsOf(row.type, row.ref !== row.name).filter(
    (k) => k !== 'filter' || !(target.length || (to === 'user' && !row.settings['filter'])),
  );
  const types: string[] = FIELD_TYPES.includes(row.type as (typeof FIELD_TYPES)[number])
    ? [...FIELD_TYPES]
    : [row.type, ...FIELD_TYPES];
  return (
    <>
      <tr className="border-t border-border align-top">
        <td className="py-1 pr-2 font-mono">{row.name}</td>
        <td className="py-1 pr-2">
          <NativeSelect
            aria-label={name('type')}
            className="min-w-24"
            value={row.type}
            onChange={(e) => onEdit(row, { type: e.target.value })}
          >
            {types.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </NativeSelect>
        </td>
        <td className="py-1 pr-2">
          <Input
            aria-label={name('label')}
            className="min-w-28"
            defaultValue={row.label}
            placeholder={row.labelFallback}
            onBlur={(e) => onEdit(row, { label: e.target.value })}
            {...(row.labelMissing ? { 'aria-description': t('studio.missingLang', lang) } : {})}
          />
          <MissingLang show={row.labelMissing} />
        </td>
        <td className="py-1 pr-2">
          <Checkbox
            aria-label={name('required')}
            checked={row.required}
            onCheckedChange={(v) => onEdit(row, { required: v === true })}
          />
        </td>
        <td className="py-1 pr-2">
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
            <Input
              aria-label={name('default')}
              defaultValue={row.default}
              onBlur={(e) => onEdit(row, { default: e.target.value })}
              className="w-28 min-w-24"
            />
          ) : null}
        </td>
        <td className="flex gap-1 py-1">
          <Button
            variant="ghost"
            size="sm"
            aria-label={name('settings')}
            aria-expanded={open}
            onClick={() => onOpen(!open)}
          >
            {t('studio.settings', lang)}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={name('up')}
            onClick={() => onOps(moveOps(row, -1))}
          >
            ↑
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={name('down')}
            onClick={() => onOps(moveOps(row, 1))}
          >
            ↓
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={name('remove')}
            onClick={() => onOps(removeFieldOps(row))}
          >
            ×
          </Button>
        </td>
      </tr>
      {open ? (
        <tr>
          <td colSpan={7} className="pb-2">
            <div className="flex flex-wrap items-end gap-3 rounded-sd-sm bg-surface-2 p-2 text-sm">
              <label className="flex flex-col gap-1">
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
                <label key={k} className="flex flex-col gap-1">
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
                  ) : k === 'format' || k === 'to' ? (
                    <NativeSelect
                      aria-label={setting(k)}
                      value={row.settings[k] ?? ''}
                      onChange={(e) => onOps(settingOps(row, k, e.target.value))}
                    >
                      <option value="">—</option>
                      {[
                        ...new Set([
                          ...(k === 'to' ? targets : TEXT_FORMATS),
                          row.settings[k] ?? '',
                        ]),
                      ]
                        .filter(Boolean)
                        .map((x) => (
                          <option key={x} value={x}>
                            {x}
                          </option>
                        ))}
                    </NativeSelect>
                  ) : (
                    <Input
                      aria-label={setting(k)}
                      defaultValue={row.settings[k] ?? ''}
                      placeholder={PLACEHOLDERS[k] ?? ''}
                      onBlur={(e) => onOps(settingOps(row, k, e.target.value))}
                      className={WIDE.has(k) ? 'w-64' : 'w-28'}
                    />
                  )}
                </label>
              ))}
              {row.renamedFrom ? (
                <p className="text-muted">
                  {t('studio.renamedFrom', lang, { name: row.renamedFrom })}
                </p>
              ) : null}
              {row.type.endsWith('select') ? <OptionsTable row={row} onOps={onOps} /> : null}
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
