// SPDX-License-Identifier: AGPL-3.0-or-later
/** CSV import from the list (D-107): dry run first, import only when it is clean. */
import type { ObjectDef } from '@specdesk/spec/browser';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../components/button.js';
import { Badge } from '../components/feedback.js';
import { NativeSelect } from '../components/fields.js';
import { Dialog } from '../components/overlays.js';
import { label, t, type Lang } from '../i18n.js';
import { SourceError, type ImportResult } from '../model/source.js';
import { useApp } from './context.js';

const readText = (file: Blob): Promise<string> =>
  typeof file.text === 'function'
    ? file.text()
    : new Promise((done, fail) => {
        const r = new FileReader();
        r.onload = () => done(String(r.result));
        r.onerror = () => fail(r.error);
        r.readAsText(file);
      });

/** Fields an upsert can find records by: the record number and unique fields. */
export function importKeys(def: ObjectDef): string[] {
  return ['record_name', ...def.fields.filter((f) => f.unique).map((f) => f.name)];
}

function fieldLabel(def: ObjectDef, name: string, lang: Lang): string {
  if (name === 'record_name') return t('import.recordName', lang);
  const f = def.fields.find((x) => x.name === name);
  return f ? label(f.label, lang) : name;
}

export function ImportDialog({
  def,
  open,
  onOpenChange,
}: {
  def: ObjectDef;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { source, lang } = useApp();
  const client = useQueryClient();
  const [file, setFile] = useState<{ name: string; text: string } | undefined>();
  const [key, setKey] = useState('');
  const [check, setCheck] = useState<ImportResult | undefined>();
  const [done, setDone] = useState<ImportResult | undefined>();
  const [error, setError] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const run = async (f: { name: string; text: string }, k: string, dryRun: boolean) => {
    setBusy(true);
    setError([]);
    try {
      const r = await source.importCsv!(def.name, f.text, {
        dryRun,
        file: f.name,
        ...(k ? { upsert: k } : {}),
      });
      if (dryRun || !r.ok) {
        setCheck(r);
      } else {
        setCheck(undefined);
        setDone(r);
        await client.invalidateQueries({ queryKey: ['list', def.name] });
      }
    } catch (e) {
      setCheck(undefined);
      setError(e instanceof SourceError ? e.lines() : [e instanceof Error ? e.message : String(e)]);
    } finally {
      setBusy(false);
    }
  };

  const choose = async (picked: File | undefined) => {
    setDone(undefined);
    setCheck(undefined);
    if (!picked) return setFile(undefined);
    const f = { name: picked.name, text: await readText(picked) };
    setFile(f);
    await run(f, key, true);
  };

  const changeKey = async (k: string) => {
    setKey(k);
    setDone(undefined);
    if (file) await run(file, k, true);
  };

  const reset = (o: boolean) => {
    if (!o) {
      setFile(undefined);
      setCheck(undefined);
      setDone(undefined);
      setError([]);
    }
    onOpenChange(o);
  };

  const ready = check?.ok && check.dryRun && check.rows > 0;
  return (
    <Dialog
      open={open}
      onOpenChange={reset}
      title={t('import.title', lang, { object: label(def.label, lang) })}
      footer={
        done ? (
          <Button onClick={() => reset(false)}>{t('action.close', lang)}</Button>
        ) : (
          <>
            <Button onClick={() => reset(false)}>{t('action.cancel', lang)}</Button>
            <Button
              variant="primary"
              disabled={!ready || busy}
              loading={busy && !!check}
              onClick={() => file && void run(file, key, false)}
            >
              {t('import.run', lang)}
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-3 text-sm">
        <label className="flex flex-col gap-1">
          <span className="font-medium">{t('import.file', lang)}</span>
          <input
            type="file"
            accept=".csv,text/csv"
            className="text-sm"
            onChange={(e) => void choose(e.target.files?.[0])}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-medium">{t('import.key', lang)}</span>
          <NativeSelect value={key} onChange={(e) => void changeKey(e.target.value)}>
            <option value="">{t('import.insertOnly', lang)}</option>
            {importKeys(def).map((k) => (
              <option key={k} value={k}>
                {t('import.matchBy', lang, { field: fieldLabel(def, k, lang) })}
              </option>
            ))}
          </NativeSelect>
        </label>
        {busy && !check ? <p className="text-muted">{t('import.checking', lang)}</p> : null}
        {error.length ? (
          <ul role="alert" className="text-danger">
            {error.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        ) : null}
        {check ? <Check def={def} result={check} lang={lang} /> : null}
        {done ? (
          <p role="status" className="text-success">
            {t('import.done', lang, { i: done.inserted, u: done.updated })}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}

function Check({ def, result, lang }: { def: ObjectDef; result: ImportResult; lang: Lang }) {
  return (
    <>
      <div className="max-h-48 overflow-auto rounded-sd-sm border border-border">
        <table className="w-full text-left" aria-label={t('import.field', lang)}>
          <thead className="bg-surface-2 text-xs text-muted">
            <tr>
              <th className="px-2 py-1">{t('import.column', lang)}</th>
              <th className="px-2 py-1">{t('import.field', lang)}</th>
            </tr>
          </thead>
          <tbody>
            {result.columns.map((c, i) => (
              <tr key={`${i}-${c.header}`} className="border-t border-border">
                <td className="px-2 py-1">{c.header}</td>
                <td className="px-2 py-1">
                  {c.field ? (
                    <span className="inline-flex items-center gap-2">
                      {fieldLabel(def, c.field, lang)}
                      {c.skipped ? <Badge>{t('import.skipped', lang)}</Badge> : null}
                    </span>
                  ) : (
                    <Badge tone="danger">{t('import.unknown', lang)}</Badge>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {result.ok ? (
        <p role="status" className={result.rows ? 'text-success' : 'text-warning'}>
          {result.rows
            ? t('import.ready', lang, { n: result.rows, i: result.inserted, u: result.updated })
            : t('import.empty', lang)}
        </p>
      ) : (
        <div role="alert" className="flex flex-col gap-1">
          <p className="font-medium text-danger">
            {t('import.problems', lang, { n: result.issues.length })}
          </p>
          <ul className="max-h-40 overflow-auto text-xs">
            {result.issues.map((s, i) => (
              <li key={i}>
                {t('import.line', lang, { line: s.line })} · {fieldLabel(def, s.target, lang)} ·{' '}
                <code>{s.code}</code> {s.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
