// SPDX-License-Identifier: AGPL-3.0-or-later
/** Studio: what a live value is compared with, a number or a number field of its record (D-344). */
import { limitField, parseLimit, type ObjectDef } from '@specdesk/spec/browser';
import { Input } from '../components/fields.js';
import { label, type Lang } from '../i18n.js';
import { t } from '../i18n-studio.js';
import { Choice } from './choice.js';
import { useApp } from './context.js';

/** A field of a record that can be the limit of its live value, and what people read for it. */
export type LimitField = { name: string; text: string };
export const limitFields = (def: ObjectDef | undefined, lang: Lang): LimitField[] =>
  (def?.fields ?? [])
    .filter((f) => f.type === 'int' || f.type === 'decimal')
    .map((f) => ({ name: f.name, text: label(f.label, lang) }));

/** The sign of a limit and what stands behind it; '' and '' when there is none. */
export function limitParts(text: string | undefined): { op: string; of: string } {
  const f = limitField(text);
  if (f) return { op: f.op, of: f.field };
  const l = parseLimit(text ?? '');
  return l
    ? { op: `${l.above ? '>' : '<'}${l.equal ? '=' : ''}`, of: String(l.n) }
    : { op: '', of: '' };
}

export function LimitValue({
  name,
  of,
  fields,
  onChange,
}: {
  /** Read aloud for the number; the choice of a field adds its own word. */
  name: string;
  of: string;
  /** Number fields of the record; without any it is a number. */
  fields: readonly LimitField[];
  onChange: (of: string) => void;
}) {
  const { lang } = useApp();
  const isField = limitField(`>${of}`) !== undefined;
  return (
    <>
      {fields.length || isField ? (
        <Choice
          name={`${name}: ${t('studio.limit.from', lang)}`}
          value={isField ? of : ''}
          options={fields.map((f) => f.name)}
          show={(v) => fields.find((f) => f.name === v)?.text ?? v}
          empty={t('studio.limit.number', lang)}
          onChange={(v) => onChange(v || '0')}
          className="w-auto min-w-36"
        />
      ) : null}
      {isField ? null : (
        <Input
          key={of}
          type="number"
          step="any"
          aria-label={name}
          defaultValue={of}
          className="w-28"
          onBlur={(e) => {
            const v = e.target.value;
            if (parseLimit(`>${v}`) && v !== of) onChange(v);
          }}
        />
      )}
    </>
  );
}
