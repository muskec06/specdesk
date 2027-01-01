// SPDX-License-Identifier: AGPL-3.0-or-later
/** Studio: emails to people outside that go by themselves (D-277). */
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Input, Textarea } from '../components/fields.js';
import { t } from '../i18n-studio.js';
import { condFields } from '../model/conditions.js';
import {
  addressFields,
  emailNameOps,
  emailOps,
  emailsOf,
  languageFields,
  newEmail,
  type EmailRow,
} from '../model/email-editor.js';
import { noticeText, withNoticeText, type FieldRow } from '../model/object-editor.js';
import { workflowOf } from '../model/access-editor.js';
import { Choice } from './choice.js';
import { ConditionEditor } from './condition-editor.js';
import { useApp } from './context.js';
import { useSpecModel, type StudioDraft } from './studio-draft.js';
import { CARD, RowButton, STACK } from './studio-parts.js';

export function EmailsEditor({
  d,
  object,
  fields,
}: {
  d: StudioDraft;
  object: string;
  fields: FieldRow[];
}) {
  const { lang } = useApp();
  const model = useSpecModel();
  const all = emailsOf(d.text ?? '');
  const dates = fields.filter((f) => f.type === 'date' || f.type === 'datetime').map((f) => f.name);
  const steps = workflowOf(d.text ?? '')?.transitions.map((x) => x.name) ?? [];
  const addresses = addressFields(fields, model);
  const tongues = languageFields(fields, model);
  const prints = (model.views ?? [])
    .filter((v) => v.type === 'print' && v.object === object)
    .map((v) => v.name);
  const whens: EmailRow['when'][] = [
    'create',
    ...(steps.length ? (['on'] as const) : []),
    ...(dates.length ? (['before', 'after'] as const) : []),
  ];
  return (
    <section aria-label={t('studio.emails', lang)} className={cn(CARD, 'flex flex-col gap-3')}>
      <h3 className="text-sm font-semibold">{t('studio.emails', lang)}</h3>
      <fieldset disabled={d.pendingCheck} className="contents">
        {all.map((e) => {
          const set = (next: Partial<EmailRow>) => {
            const row = { ...e, ...next };
            // The kind first, then its step or date: the first one until another is picked.
            if (row.when === 'on' && !row.on) row.on = steps[0] ?? '';
            if ((row.when === 'before' || row.when === 'after') && !row.date)
              row.date = dates[0] ?? '';
            d.add(emailOps(all, e.name, row));
          };
          const of = (key: string) => `${e.name} ${key}`;
          const dated = e.when === 'before' || e.when === 'after';
          const to = e.to.join(', ');
          /** An email needs a subject and a text: an emptied box goes back. */
          const words = (key: 'subject' | 'text') => ({
            'aria-label': of(t(key === 'subject' ? 'studio.sendSubject' : 'studio.sendText', lang)),
            defaultValue: noticeText(e[key], lang),
            onBlur: (x: { target: { value: string } }) => {
              const v = x.target.value.trim();
              const was = noticeText(e[key], lang);
              if (!v) x.target.value = was;
              else if (v !== was.trim()) set({ [key]: withNoticeText(e[key], v, lang) });
            },
          });
          return (
            <div
              key={`${e.name}/${d.version}`}
              role="group"
              aria-label={e.name}
              className="flex flex-col gap-2 border-t border-border pt-3 text-sm first:border-0 first:pt-0"
            >
              <div className="flex flex-wrap items-end gap-3">
                <label className={STACK}>
                  {t('studio.emails.name', lang)}
                  <Input
                    aria-label={of(t('studio.emails.name', lang))}
                    defaultValue={e.name}
                    onBlur={(x) => {
                      const ops = emailNameOps(all, e.name, x.target.value);
                      if (ops.length) d.add(ops);
                      else x.target.value = e.name;
                    }}
                    className="w-44"
                  />
                </label>
                {dated ? (
                  <label className={STACK}>
                    {t('studio.reminders.days', lang)}
                    <Input
                      type="number"
                      min={0}
                      max={730}
                      aria-label={of(t('studio.reminders.days', lang))}
                      defaultValue={e.days}
                      onBlur={(x) => {
                        const days = Number(x.target.value);
                        if (x.target.value && Number.isInteger(days) && days !== e.days)
                          set({ days });
                      }}
                      className="w-24"
                    />
                  </label>
                ) : null}
                <label className={STACK}>
                  {t('studio.reminders.when', lang)}
                  <Choice
                    name={of(t('studio.reminders.when', lang))}
                    value={e.when}
                    options={whens}
                    show={(x) => t(`studio.emails.${x as EmailRow['when']}`, lang)}
                    onChange={(x) => set({ when: x as EmailRow['when'] })}
                  />
                </label>
                {e.when === 'on' ? (
                  <label className={STACK}>
                    {t('studio.emails.step', lang)}
                    <Choice
                      name={of(t('studio.emails.step', lang))}
                      value={e.on}
                      options={steps}
                      onChange={(on) => set({ on })}
                    />
                  </label>
                ) : null}
                {dated ? (
                  <label className={STACK}>
                    {t('studio.reminders.date', lang)}
                    <Choice
                      name={of(t('studio.reminders.date', lang))}
                      value={e.date}
                      options={dates}
                      onChange={(date) => set({ date })}
                    />
                  </label>
                ) : null}
                <span className="self-end">
                  <RowButton
                    does="remove"
                    label={of(t('studio.remove', lang))}
                    onClick={() => d.add(emailOps(all, e.name))}
                  />
                </span>
              </div>
              <ConditionEditor
                label={t('studio.reminders.where', lang)}
                name={of(t('studio.reminders.where', lang))}
                value={e.where}
                fields={condFields(fields, lang)}
                like={false}
                placeholder="status=confirmed"
                onChange={(where) => set({ where })}
              />
              <div className="flex flex-wrap items-end gap-3">
                <label className={STACK}>
                  {t('studio.sendTo', lang)}
                  <Choice
                    name={of(t('studio.sendTo', lang))}
                    value={to}
                    options={addresses.includes(to) ? addresses : [to, ...addresses]}
                    onChange={(x) => set({ to: x.split(', ') })}
                  />
                </label>
                {tongues.length || e.lang ? (
                  <label className={STACK}>
                    {t('studio.emails.lang', lang)}
                    <Choice
                      name={of(t('studio.emails.lang', lang))}
                      value={e.lang}
                      options={tongues}
                      empty={t('studio.emails.noLang', lang)}
                      onChange={(x) => set({ lang: x })}
                    />
                  </label>
                ) : null}
                {prints.length || e.print ? (
                  <label className={STACK}>
                    {t('studio.emails.print', lang)}
                    <Choice
                      name={of(t('studio.emails.print', lang))}
                      value={e.print}
                      options={prints}
                      empty={t('studio.emails.noPrint', lang)}
                      onChange={(print) => set({ print })}
                    />
                  </label>
                ) : null}
              </div>
              <label className={STACK}>
                {t('studio.sendSubject', lang)}
                <Input
                  data-text="template"
                  {...words('subject')}
                  maxLength={200}
                  className="w-full max-w-xl"
                />
              </label>
              <label className={STACK}>
                {t('studio.sendText', lang)}
                <Textarea
                  data-text="template"
                  {...words('text')}
                  rows={5}
                  maxLength={5000}
                  className="max-w-xl"
                />
              </label>
            </div>
          );
        })}
        <p className="text-sm text-muted">
          {t(
            all.length
              ? 'studio.emails.hint'
              : addresses.length
                ? 'studio.emails.none'
                : 'studio.emails.noAddress',
            lang,
          )}
        </p>
        {addresses.length ? (
          <Button
            variant="secondary"
            size="sm"
            className="self-start"
            onClick={() => {
              const next = newEmail(all, addresses[0]!, steps, {
                subject: '{record_name}',
                text: t('studio.emails.first', lang),
              });
              d.add(emailOps(all, next.name, next));
            }}
          >
            {t('studio.emails.add', lang)}
          </Button>
        ) : null}
      </fieldset>
    </section>
  );
}
