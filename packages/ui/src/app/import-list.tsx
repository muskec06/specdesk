// SPDX-License-Identifier: AGPL-3.0-or-later
/** The imports into an object (faz-25/02b), and taking one back after a question. */
import type { Field, ObjectDef } from '@specdesk/spec/browser';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/button.js';
import { t } from '../i18n-more.js';
import { label } from '../i18n.js';
import { formatValue } from '../model/format.js';
import { type ImportEntry } from '../model/source.js';
import { inZone } from '../model/views.js';
import { useApp } from './context.js';
import { sayIssue, sayProblem } from '../model/say-error.js';

const AT = { name: 'at', type: 'datetime', label: {}, required: false } as unknown as Field;
/** Entries shown before "Show all". */
const FIRST = 3;

export function ImportList({ def }: { def: ObjectDef }) {
  const { model, source, lang } = useApp();
  const client = useQueryClient();
  const [ask, setAsk] = useState<string>();
  const [all, setAll] = useState(false);
  const queryKey = ['list', def.name, '_imports'];
  const q = useQuery({ queryKey, queryFn: () => source.imports!(def.name) });
  const undo = useMutation({
    mutationFn: (id: string) => source.undoImport!(def.name, id),
    onSuccess: async (r) => {
      setAsk(undefined);
      // Its records are gone or have other values: nothing kept of them holds.
      if (r.ok) {
        client.removeQueries({ queryKey: ['form', def.name], type: 'inactive' });
        await client.invalidateQueries({ queryKey: ['list', def.name] });
      }
    },
  });
  if (!q.data?.length) return null;
  const count = (i: ImportEntry) =>
    t('import.counts', lang, { i: i.inserted, u: i.updated }).trim();
  const at = (iso: string) => formatValue(AT, iso, inZone(model, { lang }));
  const shown = all ? q.data : q.data.slice(0, FIRST);
  return (
    <section aria-label={t('import.earlier', lang)} className="flex flex-col gap-1">
      <h3 className="font-medium">{t('import.earlier', lang)}</h3>
      <ul className="max-h-60 divide-y divide-line overflow-auto">
        {shown.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-2 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate">{i.file}</p>
              <p className="text-xs text-muted">
                {[count(i), i.by?.name, at(i.at)].filter(Boolean).join(' · ')}
              </p>
              {i.undone_at ? (
                <p className="text-xs text-muted">
                  {t('import.undone', lang, {
                    at: at(i.undone_at),
                    name: i.undone_by?.name ?? t('activity.system', lang),
                  })}
                </p>
              ) : null}
            </div>
            {i.undone_at ? null : ask === i.id ? (
              <div
                role="group"
                aria-label={t('import.undoAsk', lang, { file: i.file })}
                className="flex w-full flex-wrap items-center gap-2 rounded-sd-sm bg-surface-2 p-2"
              >
                <p className="min-w-0 flex-1 text-xs">{t('import.undoText', lang)}</p>
                <Button size="sm" onClick={() => setAsk(undefined)}>
                  {t('action.cancel', lang)}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  loading={undo.isPending}
                  onClick={() => undo.mutate(i.id)}
                >
                  {t('import.undo', lang)}
                </Button>
              </div>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('import.undoOf', lang, { file: i.file })}
                onClick={() => {
                  undo.reset();
                  setAsk(i.id);
                }}
              >
                {t('import.undo', lang)}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {q.data.length > shown.length ? (
        <Button size="sm" variant="ghost" className="self-start" onClick={() => setAll(true)}>
          {t('import.all', lang, { n: q.data.length })}
        </Button>
      ) : null}
      {undo.error ? (
        <p role="alert" className="text-danger">
          {sayProblem(undo.error, lang, model.objects)}
        </p>
      ) : null}
      {undo.data?.ok ? (
        <p role="status" className="text-success">
          {t('import.undoDone', lang, { d: undo.data.deleted, r: undo.data.reset })}
        </p>
      ) : undo.data ? (
        <div role="alert" className="flex flex-col gap-1">
          <p className="font-medium text-danger">
            {t('import.undoRefused', lang, { object: label(def.label, lang) })}
          </p>
          <ul className="max-h-40 overflow-auto text-xs">
            {undo.data.problems.map((p) => (
              <li key={p.id}>
                <Link to={`/${def.name}/${p.id}`} className="underline">
                  {p.title}
                </Link>{' '}
                ·{' '}
                {p.code === 'DA021'
                  ? t('import.changed', lang)
                  : sayIssue({ ...p, target: def.name }, lang, model.objects)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
