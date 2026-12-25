// SPDX-License-Identifier: AGPL-3.0-or-later
/** Studio: how long the records of an object are kept (D-270). */
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Input } from '../components/fields.js';
import { t } from '../i18n-studio.js';
import { condFields } from '../model/conditions.js';
import {
  KEEP_THEN,
  KEEP_UNIT_NAMES,
  keepOf,
  keepOps,
  type FieldRow,
  type KeepRow,
} from '../model/object-editor.js';
import { Choice } from './choice.js';
import { ConditionEditor } from './condition-editor.js';
import { useApp } from './context.js';
import type { StudioDraft } from './studio-draft.js';
import { CARD, RowButton, STACK } from './studio-parts.js';

export function KeepEditor({ d, fields }: { d: StudioDraft; fields: FieldRow[] }) {
  const { lang } = useApp();
  const k = keepOf(d.text ?? '');
  const dates = [
    ...fields.filter((f) => f.type === 'date' || f.type === 'datetime').map((f) => f.name),
    'created_at',
  ];
  const set = (next: Partial<KeepRow>) => d.add(keepOps({ ...k!, ...next }));
  return (
    <section aria-label={t('studio.keep', lang)} className={cn(CARD, 'flex flex-col gap-3')}>
      <h3 className="text-sm font-semibold">{t('studio.keep', lang)}</h3>
      <fieldset disabled={d.pendingCheck} className="contents">
        {k ? (
          <div key={d.version} className="flex flex-col gap-2 text-sm">
            <div className="flex flex-wrap items-end gap-3">
              <label className={STACK}>
                {t('studio.keep.for', lang)}
                <Input
                  type="number"
                  min={1}
                  max={99999}
                  defaultValue={k.count}
                  onBlur={(e) => {
                    const count = Number(e.target.value);
                    if (Number.isInteger(count) && count > 0 && count !== k.count) set({ count });
                  }}
                  className="w-24"
                />
              </label>
              <label className={STACK}>
                {t('studio.keep.unit', lang)}
                <Choice
                  name={t('studio.keep.unit', lang)}
                  value={k.unit}
                  options={KEEP_UNIT_NAMES}
                  show={(x) => t(`studio.keep.${x as KeepRow['unit']}`, lang)}
                  onChange={(x) => set({ unit: x as KeepRow['unit'] })}
                />
              </label>
              <label className={STACK}>
                {t('studio.keep.after', lang)}
                <Choice
                  name={t('studio.keep.after', lang)}
                  value={k.after}
                  options={dates}
                  onChange={(after) => set({ after })}
                />
              </label>
              <label className={STACK}>
                {t('studio.keep.then', lang)}
                <Choice
                  name={t('studio.keep.then', lang)}
                  value={k.then}
                  options={KEEP_THEN}
                  show={(x) => t(`studio.keep.${x as KeepRow['then']}`, lang)}
                  onChange={(x) => set({ then: x as KeepRow['then'] })}
                />
              </label>
              <span className="self-end">
                <RowButton
                  does="remove"
                  label={`${t('studio.keep', lang)} ${t('studio.remove', lang)}`}
                  onClick={() => d.add(keepOps())}
                />
              </span>
            </div>
            <ConditionEditor
              label={t('studio.reminders.where', lang)}
              name={`${t('studio.keep', lang)} ${t('studio.reminders.where', lang)}`}
              value={k.where}
              fields={condFields(fields, lang)}
              like={false}
              placeholder="status=closed"
              onChange={(where) => set({ where })}
            />
            <p className="text-muted">{t('studio.keep.hint', lang)}</p>
          </div>
        ) : (
          <>
            <p className="text-sm text-muted">{t('studio.keep.none', lang)}</p>
            <Button
              variant="secondary"
              size="sm"
              className="self-start"
              onClick={() =>
                d.add(
                  keepOps({
                    count: 10,
                    unit: 'years',
                    after: dates[0]!,
                    then: 'delete',
                    where: '',
                  }),
                )
              }
            >
              {t('studio.keep.add', lang)}
            </Button>
          </>
        )}
      </fieldset>
    </section>
  );
}
