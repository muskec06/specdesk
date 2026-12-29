// SPDX-License-Identifier: AGPL-3.0-or-later
/** What the cards of a list say (faz-32/02, D-316). */
import { Checkbox, Input } from '../components/fields.js';
import { t } from '../i18n-studio.js';
import type { CardSettings } from '../model/view-editor.js';
import type { CondField } from '../model/conditions.js';
import { useApp } from './context.js';
import { FieldList } from './field-list.js';
import { CARD, STACK } from './studio-parts.js';
import { FieldSelect } from './view-forms.js';

export function ListCards({
  cards,
  fields,
  shown,
  numbers,
  pictures,
  onChange,
}: {
  /** None: the list is a table only. */
  cards: CardSettings | undefined;
  fields: CondField[];
  /** What a card can show, also over links. */
  shown: string[];
  numbers: string[];
  /** Attachment fields, also over one link. */
  pictures: string[];
  onChange: (cards: CardSettings | undefined) => void;
}) {
  const { lang } = useApp();
  const texts = fields.filter((f) => f.type === 'text').map((f) => f.name);
  const selects = fields.filter((f) => f.type === 'select').map((f) => f.name);
  const name = t('studio.cards', lang);
  const set = (next: Partial<CardSettings>) => onChange({ ...cards!, ...next });
  const typed = cards?.of !== '' && !Number.isNaN(Number(cards?.of));
  return (
    <div className="flex flex-col gap-2">
      <label className="flex items-center gap-2 py-1">
        <Checkbox
          checked={!!cards}
          onCheckedChange={(v) =>
            onChange(
              v === true
                ? { title: '', status: '', number: '', value: '', of: '', picture: '', show: [] }
                : undefined,
            )
          }
        />
        {name}
      </label>
      {cards ? (
        <div role="group" aria-label={name} className={`${CARD} flex flex-col gap-3`}>
          <div className="flex flex-wrap gap-3">
            <FieldSelect
              label={t('studio.cardTitle', lang)}
              value={cards.title}
              fields={texts}
              optional
              onChange={(title) => set({ title })}
            />
            <FieldSelect
              label={t('studio.cardStatus', lang)}
              value={cards.status}
              fields={selects}
              optional
              onChange={(status) => set({ status })}
            />
            <FieldSelect
              label={t('studio.cardNumber', lang)}
              value={cards.number}
              fields={numbers}
              optional
              onChange={(number) => set({ number })}
            />
          </div>
          <div className="flex flex-wrap gap-3">
            <FieldSelect
              label={t('studio.cardFill', lang)}
              value={cards.value}
              fields={numbers}
              optional
              // A bar needs a whole; a hundred until somebody says of what.
              onChange={(value) => set({ value, of: value ? cards.of || '100' : '' })}
            />
            {cards.value ? (
              <>
                <FieldSelect
                  label={t('studio.cardOf', lang)}
                  value={typed ? '' : cards.of}
                  fields={numbers}
                  optional
                  onChange={(of) => set({ of: of || '100' })}
                />
                {typed ? (
                  <label className={STACK}>
                    {t('studio.cardOfNumber', lang)}
                    <Input
                      defaultValue={cards.of}
                      onBlur={(e) => e.target.value.trim() && set({ of: e.target.value.trim() })}
                      className="w-24"
                    />
                  </label>
                ) : null}
              </>
            ) : null}
          </div>
          <FieldSelect
            label={t('studio.cardPicture', lang)}
            value={cards.picture}
            fields={pictures}
            optional
            onChange={(picture) => set({ picture })}
          />
          <FieldList
            label={t('studio.cardShow', lang)}
            addLabel={t('studio.cardAdd', lang)}
            items={cards.show}
            fields={shown}
            onChange={(show) => set({ show })}
          />
        </div>
      ) : null}
    </div>
  );
}
