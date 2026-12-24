// SPDX-License-Identifier: AGPL-3.0-or-later
/** Studio: who is told so many days before or after a date of the record (D-252). */
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Input } from '../components/fields.js';
import { t } from '../i18n-studio.js';
import { condFields } from '../model/conditions.js';
import {
  newReminder,
  reminderOps,
  remindersOf,
  type FieldRow,
  type ReminderRow,
} from '../model/object-editor.js';
import { Notify, peopleOf } from './access-editor.js';
import { Choice } from './choice.js';
import { ConditionEditor } from './condition-editor.js';
import { useApp } from './context.js';
import { useSpecRoles, type StudioDraft } from './studio-draft.js';
import { CARD, RowButton, STACK } from './studio-parts.js';

export function RemindersEditor({ d, fields }: { d: StudioDraft; fields: FieldRow[] }) {
  const { lang } = useApp();
  const roles = useSpecRoles();
  const all = remindersOf(d.text ?? '');
  const dates = fields.filter((f) => f.type === 'date' || f.type === 'datetime').map((f) => f.name);
  const people = peopleOf(roles, fields);
  return (
    <section aria-label={t('studio.reminders', lang)} className={cn(CARD, 'flex flex-col gap-3')}>
      <h3 className="text-sm font-semibold">{t('studio.reminders', lang)}</h3>
      <fieldset disabled={d.pendingCheck} className="contents">
        {all.map((r) => {
          const set = (next: Partial<ReminderRow>) =>
            d.add(reminderOps(all, r.name, { ...r, ...next }));
          const of = (key: string) => `${r.name} ${key}`;
          return (
            <div
              key={`${r.name}/${d.version}`}
              role="group"
              aria-label={r.name}
              className="flex flex-col gap-2 border-t border-border pt-3 text-sm first:border-0 first:pt-0"
            >
              <div className="flex flex-wrap items-end gap-3">
                <label className={STACK}>
                  {t('studio.reminders.days', lang)}
                  <Input
                    type="number"
                    min={0}
                    max={730}
                    aria-label={of(t('studio.reminders.days', lang))}
                    defaultValue={r.days}
                    onBlur={(e) => {
                      const days = Number(e.target.value);
                      if (e.target.value && Number.isInteger(days) && days !== r.days)
                        set({ days });
                    }}
                    className="w-24"
                  />
                </label>
                <label className={STACK}>
                  {t('studio.reminders.when', lang)}
                  <Choice
                    name={of(t('studio.reminders.when', lang))}
                    value={r.when}
                    options={['before', 'after']}
                    show={(x) => t(`studio.reminders.${x as ReminderRow['when']}`, lang)}
                    onChange={(x) => set({ when: x as ReminderRow['when'] })}
                  />
                </label>
                <label className={STACK}>
                  {t('studio.reminders.date', lang)}
                  <Choice
                    name={of(t('studio.reminders.date', lang))}
                    value={r.date}
                    options={dates}
                    onChange={(date) => set({ date })}
                  />
                </label>
                <span className="self-end">
                  <RowButton
                    does="remove"
                    label={of(t('studio.remove', lang))}
                    onClick={() => d.add(reminderOps(all, r.name))}
                  />
                </span>
              </div>
              <ConditionEditor
                label={t('studio.reminders.where', lang)}
                name={of(t('studio.reminders.where', lang))}
                value={r.where}
                fields={condFields(fields, lang)}
                like={false}
                placeholder="status=active"
                onChange={(where) => set({ where })}
              />
              <Notify
                tr={r}
                title={r.notify[0]?.title ?? '{record_name}'}
                people={people}
                last
                onChange={(notify) => set({ notify })}
              />
            </div>
          );
        })}
        {!all.length || !dates.length ? (
          <p className="text-sm text-muted">
            {t(dates.length ? 'studio.reminders.none' : 'studio.reminders.noDate', lang)}
          </p>
        ) : null}
        {dates.length ? (
          <Button
            variant="secondary"
            size="sm"
            className="self-start"
            onClick={() => {
              const next = newReminder(all, dates[0]!, roles[0] ?? '$creator');
              d.add(reminderOps(all, next.name, next));
            }}
          >
            {t('studio.reminders.add', lang)}
          </Button>
        ) : null}
      </fieldset>
    </section>
  );
}
