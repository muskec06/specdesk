// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ObjectDef } from '@specdesk/spec/browser';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../components/button.js';
import { NativeSelect } from '../components/fields.js';
import { Dialog } from '../components/overlays.js';
import { label } from '../i18n.js';
import { t } from '../i18n-more.js';
import { copyHref } from '../model/form-view.js';
import { runBulk, type BulkResult, type ListViewModel } from '../model/list-view.js';
import { keepText } from '../model/trash.js';
import { BulkPrint } from './bulk-print.js';
import { useApp } from './context.js';
import { useUndo } from './undo.js';
import { Widget, toApi } from './widgets.js';
import { sayProblem } from '../model/say-error.js';

/**
 * Actions on the selected rows: delete, or set one field (D-056). One request per row;
 * the result lists rows that failed with their error.
 */
export function BulkBar({
  def,
  vm,
  ids,
  onDone,
}: {
  def: ObjectDef;
  vm: ListViewModel;
  ids: string[];
  onDone: () => void;
}) {
  const { source, model, lang } = useApp();
  const undo = useUndo();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [field, setField] = useState('');
  const [value, setValue] = useState<unknown>(null);
  const [transition, setTransition] = useState('');
  const [title, setTitle] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BulkResult>();
  const fdef = def.fields.find((f) => f.name === field);
  const rows = vm.rows
    .filter((r) => ids.includes(r.id))
    .map((r) => ({ id: r.id, version: r.version, name: r.cells[0]?.text || r.id }));

  async function run(action: Parameters<typeof runBulk>[3]) {
    setBusy(true);
    const r = await runBulk(source, def.name, rows, action, (e) => sayProblem(e, lang, model));
    setBusy(false);
    setConfirm(false);
    // The notice with "Undo" says how many were deleted; here only what failed.
    const gone = action.kind === 'delete' && !!source.restore;
    setResult(gone && !r.failed.length ? undefined : r);
    if (gone) undo.deleted(def.name, r.ok);
    setField('');
    setValue(null);
    setTransition('');
    onDone();
    await client.invalidateQueries({ queryKey: ['list', def.name] });
  }

  const report = result ? (
    <div role="status" className="text-sm">
      <p>{t('bulk.result', lang, { done: result.done, failed: result.failed.length })}</p>
      {result.failed.length ? (
        <ul className="text-xs text-danger">
          {result.failed.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      ) : null}
    </div>
  ) : null;
  if (!rows.length) return report;

  return (
    <div className="flex flex-col gap-2">
      <div
        role="toolbar"
        aria-label={t('bulk.toolbar', lang)}
        className="flex flex-wrap items-center gap-2 rounded-sd border border-border bg-surface-2 px-pad py-1.5 text-sm max-sm:sticky max-sm:bottom-0 max-sm:z-20"
      >
        <span>{t('list.selected', lang, { n: rows.length })}</span>
        {vm.canCreate && rows.length === 1 ? (
          <Button
            size="sm"
            icon="files"
            onClick={() => void navigate(copyHref(def.name, rows[0]!.id))}
          >
            {t('action.copy', lang)}
          </Button>
        ) : null}
        {source.printMany ? <BulkPrint object={def.name} ids={rows.map((r) => r.id)} /> : null}
        {vm.bulk.length ? (
          <>
            <NativeSelect
              aria-label={t('bulk.field', lang)}
              value={field}
              onChange={(e) => {
                setField(e.target.value);
                setValue(null);
                setTitle('');
              }}
            >
              <option value="">{t('bulk.field', lang)}</option>
              {vm.bulk.map((n) => {
                const f = def.fields.find((x) => x.name === n)!;
                return (
                  <option key={n} value={n}>
                    {label(f.label, lang)}
                  </option>
                );
              })}
            </NativeSelect>
            {fdef ? (
              <>
                <div className="w-56 max-sm:w-full">
                  <Widget
                    id="bulk-value"
                    field={fdef}
                    label={label(fdef.label, lang)}
                    ariaLabel={t('bulk.value', lang)}
                    value={value}
                    text={title}
                    options={fdef.options?.map((o) => ({
                      value: o.value,
                      label: label(o.label, lang),
                    }))}
                    onChange={setValue}
                    onTitle={(_id, x) => setTitle(x)}
                    lang={lang}
                  />
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  loading={busy}
                  onClick={() => void run({ kind: 'set', field, value: toApi(fdef.type, value) })}
                >
                  {t('bulk.apply', lang)}
                </Button>
              </>
            ) : null}
          </>
        ) : null}
        {vm.transitions.length ? (
          <>
            <NativeSelect
              aria-label={t('bulk.transition', lang)}
              value={transition}
              onChange={(e) => setTransition(e.target.value)}
            >
              <option value="">{t('bulk.transition', lang)}</option>
              {vm.transitions.map((tr) => (
                <option key={tr.name} value={tr.name}>
                  {tr.label}
                </option>
              ))}
            </NativeSelect>
            {transition ? (
              <Button
                size="sm"
                variant="primary"
                loading={busy}
                onClick={() => void run({ kind: 'transition', name: transition })}
              >
                {t('bulk.run', lang)}
              </Button>
            ) : null}
          </>
        ) : null}
        {vm.canDelete ? (
          <Button
            size="sm"
            variant="danger-quiet"
            icon="trash"
            className="ml-auto"
            onClick={() => setConfirm(true)}
          >
            {t('bulk.delete', lang)}
          </Button>
        ) : null}
      </div>
      {report}
      <Dialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('bulk.deleteTitle', lang, { n: rows.length })}
        description={`${t('bulk.deleteText', lang)} ${keepText(model, lang)}`}
        footer={
          <>
            <Button onClick={() => setConfirm(false)}>{t('action.cancel', lang)}</Button>
            <Button variant="danger" loading={busy} onClick={() => void run({ kind: 'delete' })}>
              {t('action.delete', lang)}
            </Button>
          </>
        }
      />
    </div>
  );
}
