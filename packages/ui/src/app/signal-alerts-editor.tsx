// SPDX-License-Identifier: AGPL-3.0-or-later
/** Studio: who is told of a live value past its limit, or of silence (D-340). */
import { Button } from '../components/button.js';
import { Input } from '../components/fields.js';
import { t } from '../i18n-studio.js';
import { ALERT_TIMES, alertOps, isNumber, type SignalRow } from '../model/signal-editor.js';
import { Choice } from './choice.js';
import { useApp } from './context.js';
import { limitParts, LimitValue, type LimitField } from './limit-value.js';
import { RolePicks } from './role-picks.js';
import type { StudioDraft } from './studio-draft.js';
import { HEAD, RowButton, STACK } from './studio-parts.js';

type Option = { value: string };

export function SignalAlertsEditor({
  d,
  row,
  people,
  limits,
  time,
}: {
  d: StudioDraft;
  row: SignalRow;
  /** Roles, then fields of the record that name a person. */
  people: readonly string[];
  /** Fields of the record that can be a limit. */
  limits: readonly LimitField[];
  time: (v: string) => string;
}) {
  const { lang } = useApp();
  const number = isNumber(row.settings.type);
  const bool = row.settings.type === 'bool';
  /** Of a choice an alert waits for a value (D-345). */
  const choices = row.optionItems.map((o) =>
    typeof o === 'object' ? (o as Option).value : String(o),
  );
  const values = bool ? ['true', 'false'] : row.settings.type === 'select' ? choices : [];
  const says = (v: string) => (bool ? t(`studio.alert.${v as 'true' | 'false'}`, lang) : v);
  return (
    <div className="flex w-full flex-col gap-2">
      <span className={HEAD}>{t('studio.alerts', lang)}</span>
      {row.alerts.map((a, i) => {
        const of = (what: string) =>
          `${row.name} ${t('studio.alert', lang, { n: i + 1 })}: ${what}`;
        const set = (change: Partial<typeof a>) => d.add(alertOps(row, i, { ...a, ...change }));
        const { op, of: limit } = limitParts(a.when);
        const lasts = a.when ? 'for' : 'silent';
        return (
          <div
            key={i}
            role="group"
            aria-label={of('').replace(/: $/, '')}
            className="flex flex-wrap items-end gap-3 border-t border-border pt-3"
          >
            <label className={STACK}>
              {t('studio.alert.when', lang)}
              <Choice
                name={of(t('studio.alert.when', lang))}
                value={number ? op : a.when}
                options={number ? ['>', '>=', '<', '<='] : values}
                show={says}
                empty={t('studio.alert.silent', lang)}
                onChange={(v) =>
                  set(
                    v
                      ? { when: number ? `${v}${limit || 0}` : v, silent: '' }
                      : { when: '', for: '', back: '', silent: a.for || '5m' },
                  )
                }
                className="w-auto min-w-36"
              />
            </label>
            {op ? (
              <div className={STACK}>
                {t('studio.alert.limit', lang)}
                <span className="flex items-center gap-2">
                  <LimitValue
                    name={of(t('studio.alert.limit', lang))}
                    of={limit}
                    fields={limits}
                    onChange={(v) => set({ when: `${op}${v}` })}
                  />
                </span>
              </div>
            ) : null}
            <label className={STACK}>
              {t('studio.alert.for', lang)}
              <Choice
                name={of(t('studio.alert.for', lang))}
                value={a[lasts] || (a.when ? '1m' : '')}
                options={ALERT_TIMES}
                show={time}
                onChange={(v) => set({ [lasts]: v })}
                className="w-auto min-w-28"
              />
            </label>
            {op ? (
              <label className={STACK}>
                {t('studio.watchBack', lang)}
                <Input
                  type="number"
                  min={0}
                  step="any"
                  aria-label={of(t('studio.watchBack', lang))}
                  defaultValue={a.back}
                  className="w-28"
                  onBlur={(e) => {
                    const back = Number(e.target.value) > 0 ? e.target.value : '';
                    if (back !== a.back) set({ back });
                  }}
                />
              </label>
            ) : null}
            <RowButton
              does="remove"
              label={of(t('studio.remove', lang))}
              onClick={() => d.add(alertOps(row, i))}
            />
            <div className="flex w-full flex-wrap items-center gap-3">
              <span className={HEAD}>{t('studio.alert.to', lang)}</span>
              <RolePicks
                name={of(t('studio.alert.to', lang))}
                roles={people}
                value={a.to}
                onChange={(to) => (to.length ? set({ to }) : d.add(t('studio.alert.nobody', lang)))}
              />
            </div>
          </div>
        );
      })}
      {people.length ? (
        <Button
          variant="secondary"
          size="sm"
          className="self-start"
          aria-label={`${row.name}: ${t('studio.alert.add', lang)}`}
          onClick={() =>
            d.add(
              alertOps(row, row.alerts.length, {
                ...{ when: '', silent: '', for: '', back: '', to: [people[0]!] },
                ...(number ? { when: '>0', for: '1m' } : { silent: '5m' }),
              }),
            )
          }
        >
          {t('studio.alert.add', lang)}
        </Button>
      ) : null}
    </div>
  );
}
