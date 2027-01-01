// SPDX-License-Identifier: AGPL-3.0-or-later
/** Import from the list (D-107): CSV or Excel: dry run first, import only when it is clean. */
import type { ObjectDef } from '@specdesk/spec/browser';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Button } from '../components/button.js';
import { Badge } from '../components/feedback.js';
import { NativeSelect } from '../components/fields.js';
import { Dialog } from '../components/overlays.js';
import { t } from '../i18n-more.js';
import { label, type Lang } from '../i18n.js';
import type { ImportResult } from '../model/source.js';
import { useApp } from './context.js';
import { ImportList } from './import-list.js';
import { readImport, type ImportedFile } from './read-import.js';
import { sayIssue, sayProblems } from '../model/say-error.js';

/** Fields an upsert can find records by: the record number and unique fields. */
export function importKeys(def: ObjectDef): string[] {
  return ['record_name', ...def.fields.filter((f) => f.unique).map((f) => f.name)];
}

function fieldLabel(def: ObjectDef, name: string, lang: Lang): string {
  if (name === 'record_name') return t('import.recordName', lang);
  const f = def.fields.find((x) => x.name === name);
  return f ? label(f.label, lang) : name;
}

/** The choice "Leave out"; no field is called so. */
const LEFT = '-';

interface Choices {
  columns: Record<string, string | null>;
  values: Record<string, Record<string, string>>;
}
const NONE: Choices = { columns: {}, values: {} };

/** The choices of the last import into this object, kept on this device for each person. */
function remembered(key: string): Choices {
  try {
    const c = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<Choices>;
    return { columns: { ...c.columns }, values: { ...c.values } };
  } catch {
    return NONE;
  }
}
function remember(key: string, c: Choices): void {
  try {
    const old = remembered(key);
    localStorage.setItem(
      key,
      JSON.stringify({
        columns: { ...old.columns, ...c.columns },
        values: { ...old.values, ...c.values },
      }),
    );
  } catch {
    // Without storage they are chosen again.
  }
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
  const { source, model, lang, me } = useApp();
  const memory = `specdesk.import.${me.user.id}.${def.name}`;
  const client = useQueryClient();
  const [file, setFile] = useState<ImportedFile | undefined>();
  const [key, setKey] = useState('');
  const [underWay, setUnderWay] = useState(false);
  const [choices, setChoices] = useState<Choices>(NONE);
  const [check, setCheck] = useState<ImportResult | undefined>();
  const [done, setDone] = useState<ImportResult | undefined>();
  const [error, setError] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const turn = useRef(0);

  const run = async (
    f: ImportedFile,
    k: string,
    dryRun: boolean,
    using: Choices = choices,
    propose = false,
    along = underWay,
  ): Promise<void> => {
    const mine = ++turn.current;
    setBusy(true);
    setError([]);
    try {
      const r = await source.importFile!(def.name, f.data, {
        dryRun,
        file: f.name,
        ...(k ? { upsert: k } : {}),
        ...(along && !k ? { underWay: true } : {}),
        ...(Object.keys(using.columns).length ? { columns: using.columns } : {}),
        ...(Object.keys(using.values).length ? { values: using.values } : {}),
      });
      // A choice made meanwhile asks again: only the last answer counts.
      if (dryRun && mine !== turn.current) return;
      const close = r.columns.flatMap((c) => (c.suggested ? [[c.header, c.suggested]] : []));
      if (propose && close.length) {
        // Close names are taken over at once, to be seen and changed before anything is written.
        const next = { ...using, columns: { ...using.columns, ...Object.fromEntries(close) } };
        setChoices(next);
        return await run(f, k, dryRun, next, false, along);
      }
      if (dryRun || !r.ok) {
        setCheck(r);
      } else {
        setCheck(undefined);
        setDone(r);
        remember(memory, using);
        await client.invalidateQueries({ queryKey: ['list', def.name] });
      }
    } catch (e) {
      if (mine !== turn.current) return;
      setCheck(undefined);
      setError(sayProblems(e, lang, model));
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  };

  const choose = async (picked: File | undefined) => {
    setDone(undefined);
    setCheck(undefined);
    if (!picked) return setFile(undefined);
    const f = await readImport(picked);
    setFile(f);
    const before = remembered(memory);
    setChoices(before);
    await run(f, key, true, before, true);
  };

  const changeKey = async (k: string) => {
    setKey(k);
    setDone(undefined);
    if (file) await run(file, k, true);
  };

  const chooseColumn = async (header: string, field: string | null) => {
    const next = { ...choices, columns: { ...choices.columns, [header]: field } };
    setChoices(next);
    if (file) await run(file, key, true, next);
  };
  const chooseValue = async (field: string, text: string, option: string) => {
    const others = Object.entries(choices.values[field] ?? {}).filter(([x]) => x !== text);
    const of = Object.fromEntries(option ? [...others, [text, option]] : others);
    const next = { ...choices, values: { ...choices.values, [field]: of } };
    setChoices(next);
    if (file) await run(file, key, true, next);
  };

  const reset = (o: boolean) => {
    if (!o) {
      setFile(undefined);
      setCheck(undefined);
      setDone(undefined);
      setError([]);
      setUnderWay(false);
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
            accept=".xlsx,.csv,text/csv"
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
        {!file && source.imports && source.undoImport ? <ImportList def={def} /> : null}
        {busy && !check ? <p className="text-muted">{t('import.checking', lang)}</p> : null}
        {error.length ? (
          <ul role="alert" className="text-danger">
            {error.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        ) : null}
        {check ? (
          <Check
            def={def}
            result={check}
            lang={lang}
            choices={choices}
            onColumn={(h, f) => void chooseColumn(h, f)}
            onValue={(f, v, o) => void chooseValue(f, v, o)}
          />
        ) : null}
        {check && !key && (underWay || check.columns.some((c) => c.could)) ? (
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={underWay}
              onChange={(e) => {
                setUnderWay(e.target.checked);
                if (file) void run(file, key, true, choices, false, e.target.checked);
              }}
            />
            <span>
              {t('import.underWay', lang)}
              <span className="block text-muted">{t('import.underWayHint', lang)}</span>
            </span>
          </label>
        ) : null}
        {done ? (
          <p role="status" className="text-success">
            {t('import.done', lang, { i: done.inserted, u: done.updated })}
            {unchanged(done, lang)}
          </p>
        ) : null}
        {done && source.imports && source.undoImport ? <ImportList def={def} /> : null}
      </div>
    </Dialog>
  );
}

const unchanged = (r: ImportResult, lang: Lang): string =>
  r.unchanged ? t('import.same', lang, { n: r.unchanged }) : '';

function Check({
  def,
  result,
  lang,
  choices,
  onColumn,
  onValue,
}: {
  def: ObjectDef;
  result: ImportResult;
  lang: Lang;
  choices: Choices;
  onColumn: (header: string, field: string | null) => void;
  onValue: (field: string, text: string, option: string) => void;
}) {
  const { model } = useApp();
  const fields = def.fields.filter(
    (f) => !f.readonly && !f.computed && f.type !== 'table' && f.type !== 'attachment',
  );
  const used = new Set(result.columns.map((c) => c.field));
  // What was matched stays in the list, so that it can be changed.
  const texts = [
    ...Object.entries(choices.values)
      .filter(([f]) => used.has(f))
      .flatMap(([field, m]) => Object.keys(m).map((value) => ({ field, value }))),
    ...(result.unmatched ?? []).filter((x) => choices.values[x.field]?.[x.value] === undefined),
  ];
  return (
    <>
      <div className="max-h-72 overflow-auto rounded-sd-sm border border-border">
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
                  <span className="flex items-center gap-2">
                    <NativeSelect
                      aria-label={t('import.fieldOf', lang, { column: c.header })}
                      aria-invalid={!c.field && !c.left}
                      value={c.left ? LEFT : (c.field ?? '')}
                      onChange={(e) =>
                        onColumn(c.header, e.target.value === LEFT ? null : e.target.value)
                      }
                    >
                      {c.field || c.left ? null : (
                        <option value="" disabled>
                          {t('import.unknown', lang)}
                        </option>
                      )}
                      <option value={LEFT}>{t('import.leave', lang)}</option>
                      {c.field && !fields.some((f) => f.name === c.field) ? (
                        <option value={c.field}>{fieldLabel(def, c.field, lang)}</option>
                      ) : null}
                      {fields.map((f) => (
                        <option key={f.name} value={f.name}>
                          {label(f.label, lang)}
                        </option>
                      ))}
                    </NativeSelect>
                    {c.skipped ? <Badge>{t('import.skipped', lang)}</Badge> : null}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {texts.length ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-medium">{t('import.values', lang)}</legend>
          {texts.map(({ field, value }) => (
            <label key={`${field}-${value}`} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">
                {fieldLabel(def, field, lang)}: {value}
              </span>
              <NativeSelect
                className="w-1/2"
                value={choices.values[field]?.[value] ?? ''}
                onChange={(e) => onValue(field, value, e.target.value)}
              >
                <option value="">{t('import.choose', lang)}</option>
                {def.fields
                  .find((f) => f.name === field)
                  ?.options?.map((o) => (
                    <option key={o.value} value={o.value}>
                      {label(o.label, lang)}
                    </option>
                  ))}
              </NativeSelect>
            </label>
          ))}
        </fieldset>
      ) : null}
      {result.ok && result.differs?.length ? (
        <div role="status" className="flex flex-col gap-1">
          <p className="font-medium text-warning">{t('import.differs', lang)}</p>
          <ul className="max-h-40 overflow-auto text-xs">
            {result.differs.map((d) => (
              <li key={d.field}>
                {fieldLabel(def, d.field, lang)} ({d.rows}):{' '}
                {d.first
                  .map((x) => t('import.differsAt', lang, { ...x, record: x.record || '—' }))
                  .join('; ')}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {result.ok ? (
        <p role="status" className={result.rows ? 'text-success' : 'text-warning'}>
          {result.rows
            ? t('import.ready', lang, { n: result.rows, i: result.inserted, u: result.updated }) +
              unchanged(result, lang)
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
                {sayIssue({ ...s, target: `${def.name}.${s.target}` }, lang, model)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
