// SPDX-License-Identifier: AGPL-3.0-or-later
/** Links of a page as rows: a label and a screen of the app to pick (faz-21/05). */
import { useMemo, useState } from 'react';
import { Input, NativeSelect } from '../components/fields.js';
import { t } from '../i18n-studio.js';
import type { PatchOp } from '../model/object-editor.js';
import { linkOps, linkTargets, type LinkRow, type NewLink } from '../model/page-editor.js';
import { useApp } from './context.js';
import { ItemButtons } from './item-buttons.js';
import { useSpecModel } from './studio-draft.js';

const GROUPS = ['page', 'object', 'view', 'new'] as const;
const OTHER = '…';

function useTargets() {
  const { lang } = useApp();
  const model = useSpecModel();
  return useMemo(() => linkTargets(model, lang), [model, lang]);
}

function TargetOptions({ targets }: { targets: ReturnType<typeof linkTargets> }) {
  const { lang } = useApp();
  return GROUPS.map((g) => {
    const of = targets.filter((x) => x.group === g);
    return of.length ? (
      <optgroup key={g} label={g === 'new' ? t('studio.link.new', lang) : t(`studio.${g}`, lang)}>
        {of.map((x) => (
          <option key={x.to} value={x.to}>
            {x.label}
          </option>
        ))}
      </optgroup>
    ) : null;
  });
}

/** Where a link leads: a screen of the app, or an address typed for one with a filter. */
export function TargetSelect({
  name,
  value,
  empty,
  onChange,
}: {
  name: string;
  value: string;
  /** Text of the choice of nothing; without it a link needs a target. */
  empty?: string;
  onChange: (to: string) => void;
}) {
  const { lang } = useApp();
  const targets = useTargets();
  const known = !value || targets.some((x) => x.to === value);
  const [other, setOther] = useState(false);
  const typed = other || !known;
  return (
    <span className="flex flex-wrap items-center gap-2">
      <NativeSelect
        aria-label={name}
        value={typed ? OTHER : value}
        onChange={(e) => {
          setOther(e.target.value === OTHER);
          if (e.target.value !== OTHER) onChange(e.target.value);
        }}
        className="w-auto min-w-44"
      >
        {empty === undefined && value ? null : <option value="">{empty ?? ''}</option>}
        <TargetOptions targets={targets} />
        <option value={OTHER}>{t('studio.link.other', lang)}</option>
      </NativeSelect>
      {typed ? (
        <Input
          aria-label={`${name} ${t('studio.link.address', lang)}`}
          data-text="address"
          defaultValue={value}
          placeholder="/order?status=open"
          onBlur={(e) => e.target.value.trim() !== value && onChange(e.target.value.trim())}
          className="w-44"
        />
      ) : null}
    </span>
  );
}

/** Picks a screen and adds a link to it, named like the screen. */
export function AddLink({ name, onAdd }: { name: string; onAdd: (link: NewLink) => void }) {
  const { lang } = useApp();
  const targets = useTargets();
  return (
    <NativeSelect
      aria-label={name}
      value=""
      onChange={(e) => {
        const x = targets.find((o) => o.to === e.target.value);
        if (x) onAdd(x.link);
      }}
      className="w-auto min-w-48"
    >
      <option value="">{t('studio.link.add', lang)}</option>
      <TargetOptions targets={targets} />
    </NativeSelect>
  );
}

export function LinkRows({
  name,
  rows,
  onOps,
  onAdd,
  onRemove,
}: {
  name: string;
  rows: LinkRow[];
  onOps: (ops: PatchOp[] | string) => void;
  onAdd: (link: NewLink) => void;
  onRemove: (i: number) => void;
}) {
  const { lang } = useApp();
  return (
    <div role="group" aria-label={name} className="flex w-full flex-col items-start gap-2">
      {rows.map((l, i) => {
        const row = `${name} ${i + 1}`;
        return (
          <div key={l.path} className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={`${row} ${t('studio.label', lang)}`}
              defaultValue={l.text.label}
              placeholder={l.text.labelFallback}
              onBlur={(e) => onOps(linkOps(l, { label: e.target.value }, lang))}
              className="w-48"
            />
            <TargetSelect
              name={`${row} ${t('studio.pictureTo', lang)}`}
              value={l.to}
              onChange={(to) => onOps(linkOps(l, { to }))}
            />
            <ItemButtons
              name={row}
              lang={lang}
              onMove={(move) => onOps([{ at: l.path, move }])}
              onRemove={() => onRemove(i)}
            />
          </div>
        );
      })}
      <AddLink name={`${name}: ${t('studio.link.add', lang)}`} onAdd={onAdd} />
    </div>
  );
}
