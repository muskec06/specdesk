// SPDX-License-Identifier: AGPL-3.0-or-later
/** "Repeat" on a record (faz-23/03): its rhythm, end and what starts empty. */
import {
  REPEAT_EVERY,
  localDate,
  moveDate,
  type ObjectDef,
  type RepeatEvery,
} from '@specdesk/spec/browser';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/button.js';
import { ErrorState, Spinner } from '../components/feedback.js';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { Dialog } from '../components/overlays.js';
import { t } from '../i18n-more.js';
import { label } from '../i18n.js';
import { firstDays, repeatDate, rhythm, skippable } from '../model/repeats.js';
import { type RepeatInput } from '../model/source.js';
import { useApp } from './context.js';
import { sayProblems, sayStored } from '../model/say-error.js';

export function RepeatDialog(p: { def: ObjectDef; id: string; onClose: () => void }) {
  const { model, source, lang } = useApp();
  const { def, id } = p;
  const client = useQueryClient();
  const [draft, setDraft] = useState<Partial<RepeatInput>>({});
  const key = ['repeat', def.name, id];
  const q = useQuery({ queryKey: key, queryFn: () => source.repeat!(def.name, id) });
  const saved = q.data;
  const today = localDate(new Date(), model.app.timezone);
  const now: RepeatInput = {
    every: saved?.every ?? 'month',
    step: saved?.step ?? 1,
    next_on: saved?.next_on ?? moveDate(today, 1),
    ends_on: saved?.ends_on ?? null,
    skip: saved?.skip ?? [],
    ...draft,
  };
  const set = (more: Partial<RepeatInput>) => setDraft({ ...draft, ...more });
  const done = async () => {
    await client.invalidateQueries({ queryKey: ['repeat', def.name] });
    await client.invalidateQueries({ queryKey: ['repeats', def.name] });
    p.onClose();
  };
  const save = useMutation({
    mutationFn: () => source.setRepeat!(def.name, id, now),
    onSuccess: done,
  });
  const end = useMutation({
    mutationFn: () => source.endRepeat!(def.name, id),
    onSuccess: done,
  });
  const error = save.error ?? end.error ?? q.error;
  const days = firstDays(now, saved);
  const fields = skippable(def);

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) p.onClose();
      }}
      title={t('repeat.button', lang)}
      description={t('repeat.text', lang)}
      footer={
        <>
          {saved ? (
            <Button variant="danger-quiet" loading={end.isPending} onClick={() => end.mutate()}>
              {t('repeat.end', lang)}
            </Button>
          ) : null}
          <Button onClick={p.onClose}>{t('action.cancel', lang)}</Button>
          <Button
            variant="primary"
            loading={save.isPending}
            disabled={
              saved === undefined ||
              !days.length ||
              (!!saved && !saved.problem && !Object.keys(draft).length)
            }
            onClick={() => save.mutate()}
          >
            {t(saved ? 'action.save' : 'repeat.start', lang)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-sm">
        {q.isPending ? <Spinner label={t('state.loading', lang)} /> : null}
        {saved?.problem ? (
          <p role="alert" className="text-danger">
            {t('repeat.problem', lang, { why: sayStored(saved.problem, lang, model.objects) })}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <label className="flex min-w-40 flex-1 flex-col gap-1">
            {t('repeat.every', lang)}
            <NativeSelect
              value={now.every}
              onChange={(e) => set({ every: e.target.value as RepeatEvery })}
            >
              {REPEAT_EVERY.map((x) => (
                <option key={x} value={x}>
                  {rhythm({ every: x, step: now.step || 1 }, lang)}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="flex w-24 flex-col gap-1">
            {t('repeat.step', lang)}
            <Input
              type="number"
              min={1}
              max={99}
              value={now.step || ''}
              onChange={(e) => set({ step: Math.min(99, Math.trunc(Number(e.target.value))) })}
            />
          </label>
        </div>
        <div className="flex flex-wrap gap-3">
          <label className="flex min-w-40 flex-1 flex-col gap-1">
            {t('repeat.nextOn', lang)}
            <Input
              type="date"
              min={moveDate(today, 0, 1)}
              value={now.next_on}
              onChange={(e) => set({ next_on: e.target.value })}
            />
          </label>
          <label className="flex min-w-40 flex-1 flex-col gap-1">
            {t('repeat.endsOn', lang)}
            <Input
              type="date"
              min={now.next_on}
              value={now.ends_on ?? ''}
              onChange={(e) => set({ ends_on: e.target.value || null })}
            />
          </label>
        </div>
        {days.length ? (
          <p className="text-muted" role="status">
            {t('repeat.first', lang, { days: days.map((d) => repeatDate(d, lang)).join(' · ') })}
          </p>
        ) : null}
        {fields.length ? (
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1">{t('repeat.skip', lang)}</legend>
            <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
              {fields.map((f) => (
                <label key={f.name} className="flex items-center gap-2 touch:min-h-11">
                  <Checkbox
                    checked={now.skip.includes(f.name)}
                    onCheckedChange={(on) =>
                      set({
                        skip: on ? [...now.skip, f.name] : now.skip.filter((n) => n !== f.name),
                      })
                    }
                  />
                  {label(f.label, lang)}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        {error ? <ErrorState lang={lang} lines={sayProblems(error, lang, model.objects)} /> : null}
        <Link className="sd-tap text-accent hover:underline" to={`/${def.name}/_repeats`}>
          {t('repeat.all', lang)}
        </Link>
      </div>
    </Dialog>
  );
}
