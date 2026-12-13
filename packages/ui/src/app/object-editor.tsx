// SPDX-License-Identifier: AGPL-3.0-or-later
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../components/button.js';
import { Spinner } from '../components/feedback.js';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { t } from '../i18n.js';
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
import { SourceError } from '../model/source.js';
import type { StudioDiagnostic } from '../model/studio.js';
import { useApp } from './context.js';

/**
 * Field table of one object file (Phase 7/03a). Edits collect as patch ops; every change runs a
 * dry run on the server, whose new text and check messages the table shows until Save.
 */
export function ObjectEditor({ path, checked }: { path: string; checked: StudioDiagnostic[] }) {
  const { source, lang, model } = useApp();
  const client = useQueryClient();
  const [ops, setOps] = useState<PatchOp[]>([]);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<string>('text');
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);

  const file = useQuery({
    queryKey: ['studio', 'file', path],
    queryFn: () => source.studioFile!(path),
  });
  const tag = file.data?.tag;
  const preview = useQuery({
    queryKey: ['studio', 'preview', path, tag, JSON.stringify(ops)],
    queryFn: () => source.studioPatch!(path, ops, { dryRun: true, ...(tag ? { base: tag } : {}) }),
    enabled: ops.length > 0 && tag !== undefined,
    placeholderData: (prev) => prev,
  });

  if (file.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (file.isError) return <p className="text-sm text-danger">{String(file.error)}</p>;

  const draft = ops.length && preview.data ? preview.data : undefined;
  const diagnostics = draft ? draft.diagnostics.filter((d) => d.file === path) : checked;
  const { rows, error } = objectFields(draft?.text ?? file.data.text, lang, diagnostics);
  const head = objectHead(draft?.text ?? file.data.text, lang);
  const saved = new Set(objectFields(file.data.text).rows.map((r) => r.name));
  const targets = model.objects.map((o) => o.name);
  const previewError =
    ops.length && preview.isError
      ? preview.error instanceof SourceError && preview.error.status === 409
        ? t('studio.conflict', lang)
        : String(preview.error)
      : undefined;

  const add = (more: PatchOp[]) => {
    if (!more.length) return;
    setNotice(null);
    setOps((o) => [...o, ...more]);
  };
  const edit = (row: FieldRow, e: FieldEdit) => add(editOps(row, e, lang));
  const opsOr = (r: PatchOp[] | string) =>
    typeof r === 'string' ? setNotice({ tone: 'error', text: r }) : add(r);
  const rename = (row: FieldRow, to: string) =>
    opsOr(renameOps(rows, row, to, saved.has(row.name)));

  const save = async () => {
    setSaving(true);
    try {
      const r = await source.studioPatch!(path, ops, {
        dryRun: false,
        ...(tag ? { base: tag } : {}),
      });
      setOps([]);
      setNotice({
        tone: r.ok ? 'ok' : 'error',
        text: r.ok ? t('studio.saved', lang) : t('studio.savedErrors', lang),
      });
      await client.invalidateQueries({ queryKey: ['studio'] });
    } catch (e) {
      if (e instanceof SourceError && e.status === 409) setConflict(true);
      else setNotice({ tone: 'error', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
  };
  const reload = async () => {
    setOps([]);
    setConflict(false);
    setNotice(null);
    await client.invalidateQueries({ queryKey: ['studio'] });
  };
  const addField = () => {
    const r = addFieldOps(rows, newName, newType);
    if (typeof r === 'string') return setNotice({ tone: 'error', text: r });
    add(r);
    setNewName('');
  };

  return (
    <section aria-label={t('studio.fields', lang)} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">{t('studio.fields', lang)}</h3>
        {ops.length ? (
          <span className="text-sm text-muted">{t('studio.pending', lang, { n: ops.length })}</span>
        ) : null}
        <span className="flex-1" />
        <Button variant="ghost" disabled={!ops.length || saving} onClick={() => setOps([])}>
          {t('studio.discard', lang)}
        </Button>
        <Button
          disabled={!ops.length || conflict || preview.isFetching}
          loading={saving}
          onClick={() => void save()}
        >
          {t('action.save', lang)}
        </Button>
      </div>
      {conflict || previewError ? (
        <div role="alert" className="flex items-center gap-2 text-sm text-danger">
          <span>{conflict ? t('studio.conflict', lang) : previewError}</span>
          <Button variant="secondary" size="sm" onClick={() => void reload()}>
            {t('studio.reload', lang)}
          </Button>
        </div>
      ) : null}
      {notice ? (
        <p
          role="status"
          className={notice.tone === 'ok' ? 'text-sm text-success' : 'text-sm text-danger'}
        >
          {notice.text}
        </p>
      ) : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <div className="flex flex-wrap items-end gap-3" key={`head/${draft?.tag ?? tag}`}>
        <label className="flex flex-col gap-1 text-sm">
          {t('studio.objectLabel', lang)}
          <Input
            defaultValue={head.label}
            onBlur={(e) => add(headOps(head, { label: e.target.value }, lang))}
            className="w-56"
          />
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
              key={`${r.name}/${draft?.tag ?? tag}`}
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
            defaultValue={row.label}
            onBlur={(e) => onEdit(row, { label: e.target.value })}
          />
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
            className="w-28"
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
                  {k === 'format' || k === 'to' ? (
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
                      placeholder={k === 'options' ? 'a|b|c' : ''}
                      onBlur={(e) => onOps(settingOps(row, k, e.target.value))}
                      className={
                        k === 'options' || k === 'computed' || k === 'filter' ? 'w-64' : 'w-24'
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
