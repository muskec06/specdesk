// SPDX-License-Identifier: AGPL-3.0-or-later
/** Studio: values that come from outside (`signals` in app.yaml, faz-33/04b). */
import { humanize } from '@specdesk/spec/browser';
import { useState } from 'react';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Spinner } from '../components/feedback.js';
import { Input } from '../components/fields.js';
import { label as i18nLabel } from '../i18n.js';
import { t } from '../i18n-studio.js';
import { nameFrom } from '../model/object-editor.js';
import {
  EVERY_TIMES,
  isNumber,
  newSignalOps,
  pagesOf,
  removeSignalOps,
  SIGNAL_KINDS,
  signalOps,
  signalRows,
  STALE_TIMES,
  type SignalRow,
  type SignalSetting,
} from '../model/signal-editor.js';
import { studioName } from '../model/studio-names.js';
import type { StudioDiagnostic } from '../model/studio.js';
import { CheckList } from './check-list.js';
import { Choice } from './choice.js';
import { useApp } from './context.js';
import { useObjectNames } from './new-fields.js';
import { OptionsTable } from './object-editor.js';
import { RolePicks } from './role-picks.js';
import { limitFields } from './limit-value.js';
import { SignalAlertsEditor } from './signal-alerts-editor.js';
import { useSpecModel, useSpecRoles, useStudioDraft, type StudioDraft } from './studio-draft.js';
import { CARD, HEAD, STACK } from './studio-parts.js';

const PLACES = ['0', '1', '2', '3', '4', '5', '6'];

export function SignalsEditor({ checked }: { checked: StudioDiagnostic[] }) {
  const { lang } = useApp();
  const d = useStudioDraft('app.yaml', checked);
  if (d.file.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (d.file.isError) return <p className="text-sm text-danger">{String(d.file.error)}</p>;
  const rows = signalRows(d.text ?? '', lang, d.diagnostics);
  const elsewhere = d.diagnostics.filter((x) => !rows.some((r) => r.problems.includes(x)));
  return (
    <section aria-label={t('studio.signals', lang)} className="flex flex-col gap-3">
      {d.bar}
      <p className="text-sm text-muted">{t('studio.signals.hint', lang)}</p>
      <fieldset disabled={d.pendingCheck} key={d.version} className="contents">
        {rows.map((r) => (
          <SignalCard key={r.name} d={d} row={r} rows={rows} />
        ))}
      </fieldset>
      <NewSignal d={d} rows={rows} />
      <CheckList diagnostics={elsewhere} />
    </section>
  );
}

function SignalCard({ d, row, rows }: { d: StudioDraft; row: SignalRow; rows: SignalRow[] }) {
  const { lang } = useApp();
  const roles = useSpecRoles();
  const model = useSpecModel();
  const objects = model.objects.map((o) => o.name);
  const used = pagesOf(model.pages, row.name).map((p) => i18nLabel(p.label, lang));
  const objectName = useObjectNames();
  const s = row.settings;
  const def = model.objects.find((o) => o.name === s.of);
  // Whoever may see the values, and those the record names.
  const readers = s.read
    ? s.read.split(', ')
    : roles.filter((r) => def?.permissions[r]?.ops.includes('read'));
  const people = [
    ...readers,
    ...(def?.fields.filter((f) => f.type === 'link' && f.to === 'user').map((f) => f.name) ?? []),
  ];
  const limits = limitFields(def, lang);
  const set = (key: 'label' | SignalSetting, v: string) => d.add(signalOps(row, key, v, lang));
  const word = (key: SignalSetting | 'label' | 'options') => t(`studio.signal.${key}`, lang);
  const own = (key: SignalSetting | 'label') => `${row.name} ${word(key)}`;
  const typed = (key: 'unit' | 'sample' | 'description', className: string, hint = '') => (
    <label className={cn(STACK, className)}>
      {word(key)}
      <Input
        aria-label={own(key)}
        defaultValue={s[key]}
        placeholder={hint}
        onBlur={(e) => set(key, e.target.value)}
      />
    </label>
  );
  const picked = (
    key: 'type' | 'decimals' | 'of' | 'every' | 'stale_after',
    options: readonly string[],
    show: (v: string) => string,
    empty?: string,
  ) => (
    <label className={STACK}>
      {word(key)}
      <Choice
        name={own(key)}
        value={s[key]}
        options={options}
        show={show}
        {...(empty === undefined ? {} : { empty })}
        onChange={(v) => set(key, v)}
        className="w-auto min-w-36"
      />
    </label>
  );
  const who = (key: 'write' | 'read', hint: string) => (
    <div className="flex w-full flex-col gap-1">
      <span className={HEAD}>{word(key)}</span>
      <RolePicks
        name={own(key)}
        hint={hint}
        roles={roles}
        value={s[key].split(', ').filter(Boolean)}
        onChange={(v) => set(key, v.join(', '))}
      />
    </div>
  );
  return (
    <div
      role="group"
      aria-label={row.name}
      className={cn(CARD, 'flex flex-col items-start gap-3 text-sm')}
    >
      <h3 className="font-semibold">
        {row.text.label || row.text.labelFallback || humanize(row.name)}{' '}
        <code className="text-xs font-normal text-muted">{row.name}</code>
      </h3>
      <CheckList diagnostics={row.problems} />
      <div className="flex w-full flex-wrap items-start gap-3">
        <label className={STACK}>
          {word('label')}
          <Input
            aria-label={own('label')}
            defaultValue={row.text.label}
            placeholder={row.text.labelFallback || humanize(row.name)}
            onBlur={(e) => set('label', e.target.value)}
          />
        </label>
        {picked('type', SIGNAL_KINDS, (v) => studioName('type', v, lang))}
        {isNumber(s.type) || s.unit ? typed('unit', 'w-24', '°C') : null}
        {s.type === 'decimal' || s.decimals
          ? picked('decimals', PLACES, (v) => v, t('studio.signal.usual', lang))
          : null}
        {picked('of', objects, objectName, t('studio.signal.ofNone', lang))}
        {picked('every', EVERY_TIMES, (v) => time(v, lang), t('studio.signal.usual', lang))}
        {picked('stale_after', STALE_TIMES, (v) => time(v, lang), t('studio.signal.usual', lang))}
      </div>
      {s.type === 'select' || row.optionItems.length ? (
        <OptionsTable row={row} saved={[]} onOps={d.add} />
      ) : null}
      {who('write', t('studio.pickRole', lang))}
      {who('read', t(s.of ? 'studio.signal.readOf' : 'studio.pickRole', lang))}
      <SignalAlertsEditor
        d={d}
        row={row}
        people={people}
        limits={limits}
        time={(v) => time(v, lang)}
      />
      <div className="flex w-full flex-wrap gap-3">
        {typed(
          'sample',
          'w-56',
          s.type === 'decimal' ? '21.5, 22' : s.type === 'int' ? '3, 5' : '',
        )}
        {typed('description', 'min-w-56 flex-1')}
      </div>
      <Button
        variant="danger-quiet"
        size="sm"
        onClick={() =>
          d.add(
            used.length
              ? t('studio.signal.used', lang, { name: row.name, pages: used.join(', ') })
              : removeSignalOps(rows, row.name),
          )
        }
      >
        {t('studio.signal.remove', lang, { name: row.name })}
      </Button>
    </div>
  );
}

/** `5m` in words; what is not a time stays as it is. */
function time(v: string, lang: 'en' | 'tr'): string {
  const m = /^(\d+)(ms|s|m|h|d)$/.exec(v);
  return m ? `${m[1]} ${t(`studio.time.${m[2] as 'ms' | 's' | 'm' | 'h' | 'd'}`, lang)}` : v;
}

function NewSignal({ d, rows }: { d: StudioDraft; rows: SignalRow[] }) {
  const { lang } = useApp();
  const roles = useSpecRoles();
  const objects = useSpecModel().objects.map((o) => o.name);
  const objectName = useObjectNames();
  const [title, setTitle] = useState('');
  const [type, setType] = useState('decimal');
  const [of, setOf] = useState('');
  const [write, setWrite] = useState<string[]>([]);
  const [read, setRead] = useState<string[]>([]);
  const name = nameFrom(title);
  const taken = rows.some((r) => r.name === name) || objects.includes(name);
  const ready = name && !taken && write.length && (of || read.length);
  const legend = t('studio.signal.new', lang);
  return (
    <form
      aria-label={legend}
      className={cn(CARD, 'flex flex-col items-start gap-3 text-sm')}
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        d.add(newSignalOps(rows, { title, name, type, of, write, read }, lang));
        setTitle('');
      }}
    >
      <h3 className="font-semibold">{legend}</h3>
      <div className="flex flex-wrap items-start gap-3">
        <label className={STACK}>
          {t('studio.signal.label', lang)}
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className={STACK}>
          {t('studio.signal.type', lang)}
          <Choice
            name={`${legend}: ${t('studio.signal.type', lang)}`}
            value={type}
            options={SIGNAL_KINDS}
            show={(v) => studioName('type', v, lang)}
            onChange={setType}
          />
        </label>
        <label className={STACK}>
          {t('studio.signal.of', lang)}
          <Choice
            name={`${legend}: ${t('studio.signal.of', lang)}`}
            value={of}
            options={objects}
            show={objectName}
            empty={t('studio.signal.ofNone', lang)}
            onChange={setOf}
          />
        </label>
      </div>
      {taken ? (
        <p role="alert" className="text-danger">
          {t('studio.signal.taken', lang, { name })}
        </p>
      ) : null}
      {(
        [
          ['write', write, setWrite, 'studio.pickRole'],
          ['read', read, setRead, of ? 'studio.signal.readOf' : 'studio.pickRole'],
        ] as const
      ).map(([key, value, change, hint]) => (
        <div key={key} className="flex flex-col gap-1">
          <span className={HEAD}>{t(`studio.signal.${key}`, lang)}</span>
          <RolePicks
            name={`${legend}: ${t(`studio.signal.${key}`, lang)}`}
            hint={t(hint, lang)}
            roles={roles}
            value={value}
            onChange={change}
          />
        </div>
      ))}
      <Button type="submit" size="sm" disabled={!ready || d.pendingCheck}>
        {t('studio.signal.add', lang)}
      </Button>
    </form>
  );
}
