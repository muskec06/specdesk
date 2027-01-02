// SPDX-License-Identifier: AGPL-3.0-or-later
/** A filter or condition as lines of field, comparison and value (faz-19/03c). */
import { HEAD, RowButton } from './studio-parts.js';
import { clockText, clockValue } from '../model/clock.js';
import { START_UNITS, fromPercent, toPercent } from '@specdesk/spec/browser';
import { useZone } from './zone.js';
import { useState } from 'react';
import { Button } from '../components/button.js';
import { Input, NativeSelect } from '../components/fields.js';
import { Picks } from '../components/picks.js';
import { t } from '../i18n-studio.js';
import {
  condOps,
  conditionsText,
  firstValue,
  fittingRefs,
  isComplete,
  offsetOf,
  opKey,
  parseConditions,
  withOffset,
  type CondField,
  type Condition,
  type Syntax,
} from '../model/conditions.js';
import { dynamicText, type FilterOp } from '../model/filters.js';
import { useApp } from './context.js';

interface Props {
  /** Heading; also the accessible name unless `name` is given. */
  label: string;
  /** Show the heading (a table column or a select may already say it). */
  heading?: boolean;
  name?: string;
  value: string;
  fields: CondField[];
  /** Fields of the record itself, to compare with (`{customer}`). */
  refs?: CondField[];
  syntax?: Syntax;
  /** Whether "contains" works here (row rules refuse it). */
  like?: boolean;
  placeholder?: string;
  onChange: (text: string) => void;
}

/** Starts over when the text changes in the file, so it never shows an old one. */
export const ConditionEditor = (p: Props) => <Editor key={p.value} {...p} />;

function Editor({
  label,
  heading = true,
  name = label,
  value,
  fields,
  refs = [],
  syntax = 'query',
  like = true,
  placeholder = 'status=open',
  onChange,
}: Props) {
  const { lang } = useApp();
  const parsed = parseConditions(value, syntax);
  const [list, setList] = useState<Condition[]>(parsed ?? []);
  const [asText, setAsText] = useState(false);
  const words = parsed && fields.length > 0;
  const change = (next: Condition[]) => {
    setList(next);
    const text = conditionsText(next.filter(isComplete), syntax, fields);
    // An unfinished line waits: writing the rest would drop what it said before.
    if (next.every(isComplete) && text !== value) onChange(text);
  };
  const start = (f: CondField): Condition => {
    const op = condOps(f, { syntax, like, refs })[0]!;
    return { field: f.name, op, value: firstValue(f, op) };
  };
  return (
    <div role="group" aria-label={name} className="flex flex-col items-start gap-1">
      {heading ? <span className={HEAD}>{label}</span> : null}
      {words && !asText ? (
        <>
          {list.map((c, i) => (
            <Line
              key={i}
              name={`${name} ${i + 1}`}
              c={c}
              fields={fields}
              refs={refs}
              syntax={syntax}
              like={like}
              onField={(f) => change(list.map((x, j) => (j === i ? start(f) : x)))}
              onChange={(next) => change(list.map((x, j) => (j === i ? next : x)))}
              onRemove={() => change(list.filter((_, j) => j !== i))}
            />
          ))}
          <div className="flex flex-wrap gap-1">
            <NativeSelect
              aria-label={`${name}: ${t('cond.add', lang)}`}
              value=""
              onChange={(e) =>
                change([...list, start(fields.find((f) => f.name === e.target.value)!)])
              }
              // It always says "add": as wide as that, not as the longest field.
              className="w-38"
            >
              <option value="">{t('cond.add', lang)}</option>
              {fields.map((f) => (
                <option key={f.name} value={f.name}>
                  {f.label}
                </option>
              ))}
            </NativeSelect>
            <Button
              variant="ghost"
              size="sm"
              className="shrink-0 whitespace-nowrap"
              aria-label={`${name}: ${t('cond.asText', lang)}`}
              onClick={() => setAsText(true)}
            >
              {t('cond.asText', lang)}
            </Button>
          </div>
        </>
      ) : (
        <>
          <Input
            aria-label={name}
            defaultValue={value}
            data-text="condition"
            placeholder={placeholder}
            onBlur={(e) => {
              if (e.target.value.trim() !== value) onChange(e.target.value.trim());
            }}
            className="w-64 font-mono"
          />
          {words ? (
            <Button
              variant="ghost"
              size="sm"
              aria-label={`${name}: ${t('cond.asWords', lang)}`}
              onClick={() => setAsText(false)}
            >
              {t('cond.asWords', lang)}
            </Button>
          ) : parsed ? null : (
            <span className="text-xs text-muted">{t('cond.textOnly', lang)}</span>
          )}
        </>
      )}
    </div>
  );
}

function Line({
  name,
  c,
  fields,
  refs,
  syntax,
  like,
  onField,
  onChange,
  onRemove,
}: {
  name: string;
  c: Condition;
  fields: CondField[];
  refs: CondField[];
  syntax: Syntax;
  like: boolean;
  onField: (f: CondField) => void;
  onChange: (c: Condition) => void;
  onRemove: () => void;
}) {
  const { lang } = useApp();
  const f = fields.find((x) => x.name === c.field);
  const fits = f ? fittingRefs(f, refs) : [];
  const ops = condOps(f, { syntax, like, refs }, c.op).flatMap((o) =>
    o === 'null' ? ['null', 'notnull'] : [o],
  );
  const set = (next: Partial<Condition>) =>
    onChange({ field: c.field, op: c.op, value: c.value, ...next });
  const setOp = (o: string) => {
    if (o === 'null' || o === 'notnull') return set({ op: 'null', value: String(o === 'null') });
    const op = o as FilterOp;
    // Keep the value between comparisons that take the same kind of one.
    const single = c.op !== 'null' && !c.value.includes(',');
    const keep =
      c.op !== 'null' &&
      (single || op === 'in' || op === 'has') &&
      c.op !== 'like' &&
      op !== 'like';
    set({ op, value: keep ? c.value : firstValue(f, op) });
  };
  return (
    <div role="group" aria-label={name} className="flex flex-wrap items-center gap-1">
      <NativeSelect
        aria-label={`${name} ${t('list.field', lang)}`}
        value={c.field}
        onChange={(e) => {
          const next = fields.find((x) => x.name === e.target.value);
          if (next) onField(next);
        }}
        className="w-auto min-w-40"
      >
        {c.field && !f ? <option value={c.field}>{c.field}</option> : null}
        {fields.map((x) => (
          <option key={x.name} value={x.name}>
            {x.label}
          </option>
        ))}
      </NativeSelect>
      {c.field ? (
        <>
          <NativeSelect
            aria-label={`${name} ${t('list.operator', lang)}`}
            value={c.op === 'null' && c.value === 'false' ? 'notnull' : c.op}
            onChange={(e) => setOp(e.target.value)}
            className="w-auto min-w-36"
          >
            {ops.map((o) => (
              <option key={o} value={o}>
                {t(opKey(o as FilterOp | 'notnull', f?.type), lang)}
              </option>
            ))}
          </NativeSelect>
          {c.op === 'null' ? null : (
            <Value
              name={`${name} ${t('list.value', lang)}`}
              c={c}
              f={f}
              refs={fits}
              syntax={syntax}
              onChange={(value) => set({ value })}
            />
          )}
        </>
      ) : null}
      <RowButton does="remove" label={`${name} ${t('studio.remove', lang)}`} onClick={onRemove} />
      {c.field && !isComplete(c) ? (
        <span className="text-xs text-muted">{t('cond.incomplete', lang)}</span>
      ) : null}
    </div>
  );
}

/** Where a value comes from: given here, the user, the time, or another field. */
const sourceOf = (value: string) =>
  /^\$(now|today|week|month|quarter|year)/.exec(value)?.[0] ??
  (/^(\$user|\{.*\})$/.test(value) ? value : '');

function Value({
  name,
  c,
  f,
  refs,
  syntax,
  onChange,
}: {
  name: string;
  c: Condition;
  f: CondField | undefined;
  refs: CondField[];
  syntax: Syntax;
  onChange: (value: string) => void;
}) {
  const { lang } = useApp();
  const { value, op } = c;
  if (f?.type === 'bool')
    return (
      <NativeSelect
        aria-label={name}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-auto min-w-28"
      >
        <option value="true">{t('value.yes', lang)}</option>
        <option value="false">{t('value.no', lang)}</option>
      </NativeSelect>
    );
  if (f?.options && (op === 'in' || op === 'has'))
    return <Many name={name} c={c} f={f} onChange={onChange} />;
  const source = op === 'in' || op === 'like' ? '' : sourceOf(value);
  const date = f?.type === 'date' || f?.type === 'datetime';
  const sources = [
    ...(f?.type === 'link' && f.to === 'user' ? [['$user', t('value.me', lang)]] : []),
    ...(date ? [['$today', t('value.today', lang)]] : []),
    ...(date && syntax === 'query'
      ? START_UNITS.map((u) => [`$${u}`, dynamicText(`$${u}`, lang)])
      : []),
    ...(f?.type === 'datetime' ? [['$now', t('value.now', lang)]] : []),
    ...refs.map((r) => [`{${r.name}}`, t('cond.sameRecord', lang, { field: r.label })]),
  ] as [string, string][];
  if (source && !sources.some(([v]) => v === source)) sources.push([source, source]);
  const usesSource = sources.length > 0 && op !== 'in' && op !== 'like';
  // A link is not given by its id, unless the file already does.
  const fixed = f?.type !== 'link' || (value !== '' && !source);
  return (
    <>
      {usesSource ? (
        <NativeSelect
          aria-label={`${name}: ${t('cond.source', lang)}`}
          value={source}
          onChange={(e) => onChange(e.target.value)}
          className="w-auto min-w-40"
        >
          <option value="">
            {fixed
              ? t(date ? 'cond.fixedDate' : 'cond.fixed', lang)
              : t('select.placeholder', lang)}
          </option>
          {sources.map(([v, text]) => (
            <option key={v} value={v}>
              {text}
            </option>
          ))}
        </NativeSelect>
      ) : null}
      {usesSource && source ? (
        date && source.startsWith('$') && syntax === 'query' ? (
          <Offset
            key={source}
            name={name}
            value={value}
            hours={f.type === 'datetime'}
            onChange={onChange}
          />
        ) : null
      ) : fixed ? (
        <Fixed name={name} value={value} op={op} f={f} onChange={onChange} />
      ) : null}
    </>
  );
}

/** Several options of a select. */
function Many({
  name,
  c,
  f,
  onChange,
}: {
  name: string;
  c: Condition;
  f: CondField;
  onChange: (value: string) => void;
}) {
  const now = c.value.split(',').filter(Boolean);
  const options = f.options ?? [];
  const known = new Set(options.map((o) => o.value));
  // Values the field no longer has stay visible, to be taken out.
  const all = [
    ...options,
    ...now.filter((v) => !known.has(v)).map((v) => ({ value: v, label: v })),
  ];
  return (
    <Picks
      name={name}
      prefix={`${name} `}
      options={all}
      value={now}
      onChange={(v) => onChange(v.join(','))}
    />
  );
}

/** Days, weeks or hours before (minus) or after now or today. */
function Offset({
  name,
  value,
  hours,
  onChange,
}: {
  name: string;
  value: string;
  hours: boolean;
  onChange: (value: string) => void;
}) {
  const { lang } = useApp();
  const { base, n, unit } = offsetOf(value);
  const [picked, setPicked] = useState<string>(unit);
  return (
    <>
      <Input
        type="number"
        aria-label={`${name}: ${t('cond.offset', lang)}`}
        title={t('cond.offset', lang)}
        defaultValue={n || ''}
        placeholder="±0"
        onBlur={(e) => {
          const next = Number(e.target.value);
          if (next !== n) onChange(withOffset(base, next, picked));
        }}
        className="w-20"
      />
      {unit ? (
        <NativeSelect
          aria-label={`${name}: ${t('cond.unit', lang)}`}
          value={picked}
          onChange={(e) => {
            setPicked(e.target.value);
            if (n) onChange(withOffset(base, n, e.target.value));
          }}
          className="w-auto min-w-24"
        >
          {(hours ? (['h', 'd', 'w'] as const) : (['d', 'w'] as const)).map((u) => (
            <option key={u} value={u}>
              {t(`unit.${u}`, lang)}
            </option>
          ))}
        </NativeSelect>
      ) : null}
    </>
  );
}

function Fixed({
  name,
  value,
  op,
  f,
  onChange,
}: {
  name: string;
  value: string;
  op: FilterOp;
  f: CondField | undefined;
  onChange: (value: string) => void;
}) {
  const { lang } = useApp();
  const zone = useZone();
  if (f?.options && op !== 'like')
    return (
      <NativeSelect
        aria-label={name}
        value={value}
        onChange={(e) => e.target.value && onChange(e.target.value)}
        className="w-auto min-w-40"
      >
        {value ? null : <option value="">{t('select.placeholder', lang)}</option>}
        {value && !f.options.some((o) => o.value === value) ? (
          <option value={value}>{value}</option>
        ) : null}
        {f.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </NativeSelect>
    );
  // A day on a time is the whole day (D-246).
  const whole = f?.type === 'datetime' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const time =
    f?.type === 'datetime' && !whole && op !== 'in' && !Number.isNaN(Date.parse(value || '2000'));
  const day = (f?.type === 'date' || whole) && op !== 'in' && /^(\d{4}-\d{2}-\d{2})?$/.test(value);
  const number = ['int', 'decimal', 'money'].includes(f?.type ?? '') && op !== 'in';
  const percent = number && f?.percent;
  const shown = time && value ? clockText(value, zone) : percent ? toPercent(value) : value;
  const input = (
    <Input
      type={time ? 'datetime-local' : day ? 'date' : number ? 'number' : 'text'}
      step={number ? 'any' : undefined}
      aria-label={name}
      defaultValue={shown}
      onBlur={(e) => {
        const v = e.target.value.trim();
        if (v !== shown) onChange(time ? clockValue(v, zone) : percent ? fromPercent(v) : v);
      }}
      className={time ? 'w-52' : 'w-40'}
    />
  );
  return percent ? (
    <span className="flex items-center gap-1">
      {input}
      <span aria-hidden className="text-xs text-muted">
        %
      </span>
    </span>
  ) : (
    input
  );
}
