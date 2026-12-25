// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Objects from sheets (faz-25/03b): choose files, look through what is proposed, then create the
 * objects, migrate the database and bring the rows in. Nothing is written before the button.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { t } from '../i18n-studio.js';
import {
  draftObjects,
  isTaken,
  omit,
  sheetColumns,
  sheetSpecs,
  typesFor,
  withType,
  type DraftField,
  type DraftObject,
  type SheetObject,
} from '../model/sheet-objects.js';
import { studioName } from '../model/studio-names.js';
import { useApp } from './context.js';
import { readImport, type ImportedFile } from './read-import.js';
import { RolePicks } from './role-picks.js';
import { useSpecRoles } from './studio-draft.js';
import { CARD } from './studio-parts.js';
import { sayIssue, sayProblems } from '../model/say-error.js';

export function FromSheet() {
  const { source, model, me, lang, reloadModel } = useApp();
  const roles = useSpecRoles();
  const client = useQueryClient();
  const [files, setFiles] = useState<ImportedFile[]>([]);
  const [found, setFound] = useState<SheetObject[]>([]);
  const [drafts, setDrafts] = useState<DraftObject[]>([]);
  const [change, setChange] = useState<string[]>([]);
  const [unread, setUnread] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  /** Names of the objects written, in the order of the drafts taken; empty before. */
  const [made, setMade] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, number>>({});
  const read = roles.filter((r) => !unread.includes(r));
  const taken = drafts.filter(isTaken);
  const mine = change.some((r) => me.roles.includes(r));
  const total = taken.reduce((n, o) => n + o.rows, 0);

  const choose = async (list: FileList | null) => {
    setErrors([]);
    setMade([]);
    setRows({});
    setFound([]);
    setDrafts([]);
    if (!list?.length) return;
    setBusy(true);
    try {
      const read = await Promise.all([...list].map(readImport));
      const objects = await source.studioPropose!(read);
      setFiles(read);
      setFound(objects);
      setDrafts(draftObjects(objects));
    } catch (e) {
      setErrors(sayProblems(e, lang, model.objects));
    } finally {
      setBusy(false);
    }
  };

  const setObject = (o: DraftObject, next: Partial<DraftObject>) =>
    setDrafts(drafts.map((x) => (x === o ? { ...x, ...next } : x)));
  const setField = (o: DraftObject, f: DraftField, next: DraftField) =>
    setObject(o, { fields: o.fields.map((x) => (x === f ? next : x)) });

  /** The rows of every object written that has none yet; stops at the first problem. */
  const bring = async (names: string[]) => {
    const got = { ...rows };
    for (const [i, o] of taken.entries()) {
      const name = names[i]!;
      if (got[name] !== undefined) continue;
      const file = files[o.file]!;
      const r = await source.importFile!(name, file.data, {
        dryRun: false,
        file: file.name,
        columns: sheetColumns(o),
        ...(o.sheet === undefined ? {} : { sheet: o.sheet }),
      });
      if (!r.ok) {
        setErrors([
          t('studio.sheet.noRows', lang, { object: o.label }),
          ...r.issues
            .slice(0, 10)
            .map(
              (x) =>
                `${t('import.line', lang, { line: x.line })} · ${x.target} · ${sayIssue(x, lang)}`,
            ),
        ]);
        return;
      }
      got[name] = r.inserted;
      setRows({ ...got });
    }
  };

  const create = async () => {
    setBusy(true);
    setErrors([]);
    try {
      let names = made;
      if (!names.length) {
        const waiting = await source.studioPlan!();
        if (waiting.pending || !waiting.ok) return setErrors([t('studio.sheet.waiting', lang)]);
        names = (
          await source.studioCreateObjects!(sheetSpecs(drafts, found), {
            change,
            read: read.filter((r) => !change.includes(r)),
          })
        ).names;
        setMade(names);
      }
      const plan = await source.studioPlan!();
      if (plan.pending) {
        const r = await source.studioApply!(false);
        if (!r.applied) return setErrors([t('studio.applyFailed', lang), ...r.lines]);
      }
      // First the model, then the rows: a link shows with its rows and must have a page by then.
      await reloadModel();
      await bring(names);
    } catch (e) {
      setErrors(sayProblems(e, lang, model.objects));
    } finally {
      await client.invalidateQueries();
      setBusy(false);
    }
  };

  const done = made.length > 0 && made.every((n) => rows[n] !== undefined);
  return (
    <form
      aria-label={t('studio.sheet.title', lang)}
      className={cn(CARD, 'flex flex-col items-start gap-3')}
      onSubmit={(e) => {
        e.preventDefault();
        if (taken.length && mine && !done) void create();
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">{t('studio.sheet.title', lang)}</span>
        <span className="text-muted">{t('studio.sheet.hint', lang)}</span>
        <input
          type="file"
          multiple
          accept=".xlsx,.csv,text/csv"
          className="mt-1 text-sm"
          disabled={busy}
          onChange={(e) => void choose(e.target.files)}
        />
      </label>
      {made.length ? (
        <ul className="flex flex-col gap-1 text-sm">
          {taken.map((o, i) => (
            <li key={made[i]!}>
              {rows[made[i]!] === undefined ? (
                <span className="text-muted">{o.label}</span>
              ) : (
                <>
                  <Link className="text-accent underline" to={`/${made[i]!}`}>
                    {o.label}
                  </Link>{' '}
                  {t('studio.sheet.rows', lang, { n: rows[made[i]!]! })}
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        drafts.map((o, i) => (
          <Sheet
            key={found[i]!.name}
            object={o}
            targets={drafts}
            onChange={(next) => setObject(o, next)}
            onField={(f, next) => setField(o, f, next)}
          />
        ))
      )}
      {drafts.length && !made.length ? (
        <div className="flex w-full flex-col gap-1">
          <RolePicks
            legend={t('studio.mayChange', lang)}
            name={t('studio.mayChange', lang)}
            hint={t('studio.pickRole', lang)}
            roles={roles}
            value={change}
            onChange={setChange}
          />
          <RolePicks
            legend={t('studio.mayRead', lang)}
            name={t('studio.mayRead', lang)}
            roles={roles}
            value={read}
            fixed={change}
            onChange={(on) => setUnread(roles.filter((r) => !on.includes(r)))}
          />
          {change.length && !mine ? (
            <p className="text-sm text-warning">{t('studio.sheet.ownRole', lang)}</p>
          ) : null}
        </div>
      ) : null}
      {errors.length ? (
        <ul role="alert" className="text-sm text-danger">
          {errors.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      ) : null}
      {done ? (
        <p role="status" className="text-sm text-success">
          {t('studio.sheet.done', lang)}
        </p>
      ) : drafts.length ? (
        <Button
          type="submit"
          variant="primary"
          loading={busy}
          disabled={!taken.length || !mine || taken.some((o) => !o.label.trim())}
        >
          {made.length
            ? t('studio.sheet.again', lang)
            : t('studio.sheet.create', lang, { n: taken.length, rows: total })}
        </Button>
      ) : null}
    </form>
  );
}

/** One proposed object: its name and a line for each column. */
function Sheet({
  object: o,
  targets,
  onChange,
  onField,
}: {
  object: DraftObject;
  targets: DraftObject[];
  onChange: (next: Partial<DraftObject>) => void;
  onField: (f: DraftField, next: DraftField) => void;
}) {
  const { lang } = useApp();
  const target = (name: string) => targets.find((x) => x.name === name)?.label ?? name;
  return (
    <fieldset className="flex w-full min-w-0 flex-col gap-2 rounded-sd-sm border border-border p-3">
      <legend className="px-1 text-sm text-muted">
        {t('studio.sheet.rows', lang, { n: o.rows })}
      </legend>
      <div className="flex items-center gap-2">
        <Checkbox
          aria-label={t('studio.sheet.take', lang, { name: o.label })}
          checked={o.on}
          onCheckedChange={(on) => onChange({ on })}
        />
        <Input
          aria-label={t('studio.objectName', lang)}
          value={o.label}
          disabled={!o.on}
          onChange={(e) => onChange({ label: e.target.value })}
          className="w-64 max-w-full"
        />
      </div>
      {o.on ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" aria-label={o.label}>
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-1 pr-2 font-medium">{t('import.column', lang)}</th>
                <th className="py-1 pr-2 font-medium">{t('studio.type', lang)}</th>
                <th className="py-1 font-medium">{t('studio.required', lang)}</th>
              </tr>
            </thead>
            <tbody>
              {o.fields.map((f) => (
                <tr key={f.name} className="border-t border-border">
                  <td className="py-1 pr-2">
                    <label className="flex items-center gap-2">
                      <Checkbox
                        aria-label={t('studio.sheet.take', lang, { name: f.header })}
                        checked={f.on}
                        onCheckedChange={(on) => onField(f, { ...f, on })}
                      />
                      <span className={f.on ? '' : 'text-muted line-through'}>{f.header}</span>
                    </label>
                  </td>
                  <td className="py-1 pr-2">
                    <span className="flex flex-wrap items-center gap-2">
                      <NativeSelect
                        aria-label={`${f.header} ${t('studio.type', lang)}`}
                        value={f.type}
                        disabled={!f.on}
                        onChange={(e) =>
                          onField(f, withType(f, e.target.value as DraftField['type']))
                        }
                        className="w-36 sm:w-auto sm:min-w-40"
                      >
                        {typesFor(f).map((x) => (
                          <option key={x} value={x}>
                            {studioName(
                              'type',
                              (x === f.proposed.type && f.proposed.format) || x,
                              lang,
                            )}
                            {x === 'link' && f.proposed.to ? ` → ${target(f.proposed.to)}` : ''}
                          </option>
                        ))}
                      </NativeSelect>
                      {f.options ? (
                        <span className="text-xs text-muted">
                          {f.options.map((x) => x.label).join(', ')}
                        </span>
                      ) : null}
                    </span>
                  </td>
                  <td className="py-1">
                    <Checkbox
                      aria-label={`${f.header} ${t('studio.required', lang)}`}
                      checked={!!f.required}
                      disabled={!f.on}
                      onCheckedChange={(on) => {
                        const rest = omit(f, 'required');
                        onField(f, on ? { ...rest, required: true } : rest);
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {o.on && o.left.length ? (
        <p className="text-xs text-muted">
          {t('studio.sheet.left', lang, { names: o.left.map((l) => l.header || '–').join(', ') })}
        </p>
      ) : null}
    </fieldset>
  );
}
