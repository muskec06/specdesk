// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from 'react';
import { Button } from '../components/button.js';
import { Spinner } from '../components/feedback.js';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { label, t } from '../i18n.js';
import {
  FIELD_TYPES,
  addFieldOps,
  editOps,
  headOps,
  moveOps,
  objectFields,
  objectHead,
  removeFieldOps,
  renameOps,
  settingOps,
  settingsOf,
  type FieldEdit,
  type FieldRow,
  type PatchOp,
} from '../model/object-editor.js';
import type { StudioDiagnostic } from '../model/studio.js';
import { useApp } from './context.js';
import { PermissionsEditor, WorkflowEditor } from './access-editor.js';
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
};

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
  const { lang, model } = useApp();
  const d = useStudioDraft(path, checked);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<string>('text');

  if (d.file.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (d.file.isError) return <p className="text-sm text-danger">{String(d.file.error)}</p>;

  const { rows, error } = objectFields(d.text ?? '', lang, d.diagnostics);
  const head = objectHead(d.text ?? '', lang);
  const saved = new Set(objectFields(d.file.data.text).rows.map((r) => r.name));
  const targets = model.objects.map((o) => o.name);
  const add = d.add;
  const edit = (row: FieldRow, e: FieldEdit) => add(editOps(row, e, lang));
  const rename = (row: FieldRow, to: string) => add(renameOps(rows, row, to, saved.has(row.name)));
  const addField = () => {
    const r = addFieldOps(rows, newName, newType);
    add(r);
    if (typeof r !== 'string') setNewName('');
  };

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
            </>
          )}
          <MenuButton item={path.replace(/^objects\/|\.yaml$/g, '')} />
        </div>
        <table className="w-full text-sm">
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
                key={`${r.name}/${d.version}`}
                row={r}
                targets={targets}
                onEdit={edit}
                onOps={add}
                onRename={rename}
              />
            ))}
          </tbody>
        </table>
        <div className="flex flex-wrap items-end gap-2">
          <Input
            aria-label={t('studio.newName', lang)}
            placeholder={t('studio.newName', lang)}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addField();
            }}
            className="w-48"
          />
          <NativeSelect
            aria-label={t('studio.newType', lang)}
            value={newType}
            onChange={(e) => setNewType(e.target.value)}
            className="w-36"
          >
            {FIELD_TYPES.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </NativeSelect>
          <Button variant="secondary" onClick={addField} disabled={!newName.trim()}>
            {t('studio.addField', lang)}
          </Button>
        </div>
      </section>
      {extend ? <PackageFields object={extend} skip={rows.map((r) => r.name)} /> : null}
      <PermissionsEditor d={d} />
      {extend ? null : <WorkflowEditor d={d} fields={rows} />}
    </div>
  );
}

const TEXT_FORMATS = ['email', 'phone', 'url'];

function FieldLine({
  row,
  targets,
  onEdit,
  onOps,
  onRename,
}: {
  row: FieldRow;
  /** Objects a link may point at. */
  targets: string[];
  onEdit: (row: FieldRow, e: FieldEdit) => void;
  onOps: (ops: PatchOp[]) => void;
  onRename: (row: FieldRow, to: string) => void;
}) {
  const { lang } = useApp();
  const [open, setOpen] = useState(false);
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
  ) => `${row.name} ${t(`studio.${k}`, lang)}`;
  const setting = (k: string) => `${row.name} ${k}`;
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
            className="min-w-28"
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
            className="min-w-32"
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
          <Checkbox
            aria-label={name('unique')}
            checked={row.unique}
            onCheckedChange={(v) => onEdit(row, { unique: v === true })}
          />
        </td>
        <td className="py-1 pr-2">
          <Input
            aria-label={name('default')}
            defaultValue={row.default}
            onBlur={(e) => onEdit(row, { default: e.target.value })}
            className="w-28 min-w-24"
          />
        </td>
        <td className="flex gap-1 py-1">
          <Button
            variant="ghost"
            size="sm"
            aria-label={name('settings')}
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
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
            {t('studio.remove', lang)}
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
              {settingsOf(row.type).map((k) => (
                <label key={k} className="flex flex-col gap-1">
                  {k}
                  {k === 'multiple' ? (
                    <NativeSelect
                      aria-label={setting(k)}
                      value={row.settings[k] ?? ''}
                      onChange={(e) => onOps(settingOps(row, k, e.target.value))}
                    >
                      <option value="">—</option>
                      <option value="true">true</option>
                      <option value="false">false</option>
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
                      className={
                        k === 'options' || k === 'computed' || k === 'filter' || k === 'accept'
                          ? 'w-64'
                          : 'w-24'
                      }
                    />
                  )}
                </label>
              ))}
              {row.renamedFrom ? (
                <p className="text-muted">
                  {t('studio.renamedFrom', lang, { name: row.renamedFrom })}
                </p>
              ) : null}
            </div>
          </td>
        </tr>
      ) : null}
      {row.problems.length ? (
        <tr>
          <td colSpan={7} className="pb-2 text-sm text-danger">
            {row.problems.map((p, i) => (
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
