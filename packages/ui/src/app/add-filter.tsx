// SPDX-License-Identifier: AGPL-3.0-or-later
/** The form that adds a filter to a list, loaded when somebody asks for it (faz-32/01). */
import { fromPercent, isPercent, type Field, type ObjectDef } from '@specdesk/spec/browser';
import { useState, type FormEvent } from 'react';
import { Button } from '../components/button.js';
import { Input, NativeSelect } from '../components/fields.js';
import { Picks } from '../components/picks.js';
import { t } from '../i18n-more.js';
import { label } from '../i18n.js';
import { clockValue } from '../model/clock.js';
import { addFilter, filterableFields, operatorsFor, type FilterOp } from '../model/filters.js';
import { opWord } from '../model/filter-text.js';
import { useApp } from './context.js';
import { useZone } from './zone.js';

export function AddFilter({
  def,
  far,
  query,
  onChange,
  onClose,
}: {
  def: ObjectDef;
  /** Fields of linked records that can be asked for too (D-355). */
  far: readonly Field[];
  query: string;
  onChange: (query: string) => void;
  onClose: () => void;
}) {
  const { lang } = useApp();
  const zone = useZone();
  const fields = [...filterableFields(def), ...far];
  const [field, setField] = useState(fields[0]?.name ?? '');
  const def0 = fields.find((f) => f.name === field);
  const ops = def0 ? operatorsFor(def0.type) : [];
  const [op, setOp] = useState<FilterOp>(ops[0] ?? 'eq');
  const [value, setValue] = useState('');
  const [many, setMany] = useState<string[]>([]);
  const several = op === 'in' || op === 'has';
  /** `is` and `is not` on a time ask for a day: nobody looks for a minute. */
  const wholeDay = def0?.type === 'datetime' && (op === 'eq' || op === 'ne');

  /** "Name (Machine)" where the record has a field of that name itself. */
  const named = (f: Field) => {
    const own = label(f.label, lang);
    const link = def.fields.find((x) => f.name.startsWith(`${x.name}.`));
    return link && fields.some((x) => x !== f && label(x.label, lang) === own)
      ? `${own} (${label(link.label, lang)})`
      : own;
  };
  const pickField = (name: string) => {
    setField(name);
    const f = fields.find((x) => x.name === name);
    setOp(f ? (operatorsFor(f.type)[0] ?? 'eq') : 'eq');
    setValue('');
    setMany([]);
  };
  const pickOp = (next: FilterOp) => {
    setOp(next);
    setValue(next === 'null' || def0?.type === 'bool' ? 'true' : '');
    setMany([]);
  };
  const raw = (): string => {
    if (several) return many.join(',');
    // What the choice shows before anybody touched it.
    if (op === 'null' || def0?.type === 'bool') return value || 'true';
    if (def0?.type === 'datetime' && !wholeDay) return clockValue(value, zone);
    const typed = value.trim();
    return isPercent(def0) ? fromPercent(typed) : typed;
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = raw();
    if (!def0 || !v) return;
    onChange(addFilter(query, { field: def0.name, op, value: v }));
    onClose();
  };

  const yesNo = (
    <NativeSelect
      aria-label={t('list.value', lang)}
      value={value || 'true'}
      onChange={(e) => setValue(e.target.value)}
    >
      <option value="true">{t('value.yes', lang)}</option>
      <option value="false">{t('value.no', lang)}</option>
    </NativeSelect>
  );
  let editor;
  if (op === 'null' || def0?.type === 'bool') editor = yesNo;
  else if (def0?.options && several)
    editor = (
      <Picks
        name={t('list.value', lang)}
        options={def0.options.map((o) => ({ value: o.value, label: label(o.label, lang) }))}
        value={many}
        onChange={setMany}
      />
    );
  else if (def0?.options) {
    editor = (
      <NativeSelect
        aria-label={t('list.value', lang)}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      >
        <option value="">{t('select.placeholder', lang)}</option>
        {def0.options.map((o) => (
          <option key={o.value} value={o.value}>
            {label(o.label, lang)}
          </option>
        ))}
      </NativeSelect>
    );
  } else {
    const type =
      def0?.type === 'date' || wholeDay
        ? 'date'
        : def0?.type === 'datetime'
          ? 'datetime-local'
          : ['int', 'decimal', 'money'].includes(def0?.type ?? '')
            ? 'number'
            : 'text';
    editor = (
      <Input
        aria-label={t('list.value', lang)}
        className="w-48"
        type={type}
        step={type === 'number' ? 'any' : undefined}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
    );
    if (isPercent(def0))
      editor = (
        <span className="flex items-center gap-1">
          {editor}
          <span aria-hidden className="text-xs text-muted">
            %
          </span>
        </span>
      );
  }

  return (
    <form
      className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:*:w-full"
      aria-label={t('list.addFilter', lang)}
      onSubmit={submit}
    >
      <NativeSelect
        aria-label={t('list.field', lang)}
        value={field}
        onChange={(e) => pickField(e.target.value)}
      >
        {fields.map((f) => (
          <option key={f.name} value={f.name}>
            {named(f)}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect
        aria-label={t('list.operator', lang)}
        value={op}
        onChange={(e) => pickOp(e.target.value as FilterOp)}
      >
        {ops.map((o) => (
          <option key={o} value={o}>
            {opWord(o, def0?.type, lang)}
          </option>
        ))}
      </NativeSelect>
      {editor}
      <Button size="sm" type="submit" variant="primary">
        {t('list.apply', lang)}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => onClose()}>
        {t('action.cancel', lang)}
      </Button>
    </form>
  );
}
