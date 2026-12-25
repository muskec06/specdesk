// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Field, SpecModel } from '@specdesk/spec/browser';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../components/button.js';
import { Input } from '../components/fields.js';
import { Dialog } from '../components/overlays.js';
import { t } from '../i18n-more.js';
import { label, type Lang } from '../i18n.js';
import { formatValue } from '../model/format.js';
import { type CalendarAddress } from '../model/source.js';
import { inZone } from '../model/views.js';
import { useApp } from './context.js';
import { usePhone } from './phone.js';
import { sayProblem } from '../model/say-error.js';

const AT = { name: 'at', type: 'datetime', label: {}, required: false } as unknown as Field;

const titleOf = (model: SpecModel, c: CalendarAddress, lang: Lang): string => {
  const v = model.views?.find((x) => x.object === c.object && x.name === c.view);
  const o = model.objects.find((x) => x.name === c.object);
  return v && o ? `${label(o.label, lang)} · ${label(v.label, lang)}` : `${c.object}.${c.view}`;
};

/** "Subscribe" on a calendar (faz-24/05): an address for calendar programs, and one's own. */
export function CalendarFeedButton(p: { object: string; view: string; query: string }) {
  const { model, source, lang } = useApp();
  const phone = usePhone();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const key = ['calendars'];
  const q = useQuery({ queryKey: key, queryFn: () => source.calendars!(), enabled: open });
  const done = () => client.invalidateQueries({ queryKey: key });
  const add = useMutation({ mutationFn: () => source.addCalendar!(p), onSuccess: done });
  const remove = useMutation({
    mutationFn: (id: string) => source.removeCalendar!(id),
    onSuccess: (_, id) => {
      if (add.data?.id === id) add.reset();
      return done();
    },
  });
  const show = (o: boolean) => {
    setOpen(o);
    // The address is shown once.
    add.reset();
    remove.reset();
  };
  const address = add.data ? new URL(add.data.path, globalThis.location.origin).href : undefined;
  const error = add.error ?? remove.error ?? q.error;
  const at = (iso: string) => formatValue(AT, iso, inZone(model, { lang }));
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        icon="calendar"
        aria-label={t('calFeed.button', lang)}
        onClick={() => show(true)}
      >
        {phone ? null : t('calFeed.button', lang)}
      </Button>
      <Dialog
        open={open}
        onOpenChange={show}
        title={t('calFeed.title', lang)}
        description={[t('calFeed.text', lang), p.query ? t('calFeed.filtered', lang) : '']
          .filter(Boolean)
          .join(' ')}
        footer={
          <>
            <Button onClick={() => show(false)}>{t('action.close', lang)}</Button>
            {address ? null : (
              <Button variant="primary" loading={add.isPending} onClick={() => add.mutate()}>
                {t('calFeed.make', lang)}
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-3 text-sm">
          {address ? (
            <div role="status" className="rounded-sd-sm border border-accent bg-accent-soft p-3">
              <p>{t('calFeed.fresh', lang)}</p>
              <div className="mt-2 flex items-center gap-2">
                <Input
                  readOnly
                  aria-label={t('calFeed.address', lang)}
                  value={address}
                  onFocus={(e) => e.target.select()}
                />
                <Button size="sm" onClick={() => void navigator.clipboard?.writeText(address)}>
                  {t('calFeed.copy', lang)}
                </Button>
              </div>
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="text-danger">
              {sayProblem(error, lang, model.objects)}
            </p>
          ) : null}
          {q.data?.length ? (
            <section aria-label={t('calFeed.mine', lang)}>
              <h3 className="font-medium">{t('calFeed.mine', lang)}</h3>
              <ul className="divide-y divide-line">
                {q.data.map((c) => (
                  <li key={c.id} className="flex items-center gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate">{titleOf(model, c, lang)}</p>
                      <p className="text-xs text-muted">
                        {[
                          c.query ? t('reportMail.filtered', lang) : '',
                          at(c.created_at),
                          c.last_read_at
                            ? t('calFeed.read', lang, { at: at(c.last_read_at) })
                            : t('calFeed.never', lang),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="trash"
                      loading={remove.isPending && remove.variables === c.id}
                      aria-label={t('calFeed.remove', lang, { name: titleOf(model, c, lang) })}
                      onClick={() => remove.mutate(c.id)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}
