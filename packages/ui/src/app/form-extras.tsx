// SPDX-License-Identifier: AGPL-3.0-or-later
/** Rules and related lists of a form view (faz-19/03a). */
import { useState } from 'react';
import { Button } from '../components/button.js';
import { Input, NativeSelect } from '../components/fields.js';
import { label, t } from '../i18n.js';
import type { FieldRow, PatchOp } from '../model/object-editor.js';
import {
  addRelatedOps,
  moveRelatedOps,
  relatedChoices,
  relatedOps,
  removeRelatedOps,
  ruleOps,
  type FormRule,
  type RelatedLink,
  type RelatedRow,
} from '../model/view-editor.js';
import { useApp } from './context.js';
import { FieldList } from './field-list.js';

type OnOps = (ops: PatchOp[] | string) => void;

export function FormRules({
  view,
  rules,
  fields,
  onOps,
}: {
  view: string;
  rules: FormRule[];
  fields: string[];
  onOps: OnOps;
}) {
  const { lang } = useApp();
  const [field, setField] = useState('');
  const [kind, setKind] = useState<'showIf' | 'requireIf'>('showIf');
  const [when, setWhen] = useState('');
  return (
    <div role="group" aria-label={t('studio.rules', lang)} className="flex flex-col gap-2">
      <p className="font-medium">{t('studio.rules', lang)}</p>
      {rules.map((r) => (
        <div key={r.field} className="flex flex-wrap items-end gap-2">
          <span className="w-40 py-2 font-mono">{r.field}</span>
          {(['showIf', 'requireIf'] as const).map((k) => (
            <label key={k} className="flex flex-col gap-1">
              {t(`studio.${k}`, lang)}
              <Input
                aria-label={`${r.field} ${t(`studio.${k}`, lang)}`}
                defaultValue={r[k]}
                onBlur={(e) => onOps(ruleOps(view, rules, r.field, { [k]: e.target.value }))}
                className="w-56"
              />
            </label>
          ))}
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${r.field} ${t('studio.removeRule', lang)}`}
            onClick={() => onOps(ruleOps(view, rules, r.field, { showIf: '', requireIf: '' }))}
          >
            ×
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect
          aria-label={t('studio.ruleField', lang)}
          value={field}
          onChange={(e) => setField(e.target.value)}
          className="w-40"
        >
          <option value="">{t('studio.ruleField', lang)}</option>
          {fields
            .filter((f) => !rules.some((r) => r.field === f))
            .map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
        </NativeSelect>
        <NativeSelect
          aria-label={t('studio.ruleKind', lang)}
          value={kind}
          onChange={(e) => setKind(e.target.value as 'showIf' | 'requireIf')}
          className="w-56"
        >
          <option value="showIf">{t('studio.showIf', lang)}</option>
          <option value="requireIf">{t('studio.requireIf', lang)}</option>
        </NativeSelect>
        <Input
          aria-label={t('studio.ruleWhen', lang)}
          placeholder="status=approved"
          value={when}
          onChange={(e) => setWhen(e.target.value)}
          className="w-56"
        />
        <Button
          variant="secondary"
          size="sm"
          disabled={!field || !when.trim()}
          onClick={() => onOps(ruleOps(view, rules, field, { [kind]: when }))}
        >
          {t('studio.addRule', lang)}
        </Button>
      </div>
    </div>
  );
}

export function RelatedLists({
  view,
  lists,
  object,
  rows,
  onOps,
}: {
  view: string;
  lists: RelatedRow[];
  object: string;
  /** Fields of the object, with its links. */
  rows: FieldRow[];
  onOps: OnOps;
}) {
  const { lang, model } = useApp();
  const links = rows.flatMap((r) =>
    r.type === 'link' && r.settings['to'] ? [{ name: r.name, to: r.settings['to'] }] : [],
  );
  const choices = relatedChoices(object, links, model.objects, lists);
  const objectName = (name: string) => {
    const o = model.objects.find((x) => x.name === name);
    return o ? label(o.label, lang) : name;
  };
  const text = (c: RelatedLink) =>
    c.match
      ? t('studio.relatedSame', lang, { object: objectName(c.object), field: c.match })
      : t('studio.relatedBy', lang, { object: objectName(c.object), field: c.linkField });
  return (
    <div role="group" aria-label={t('studio.related', lang)} className="flex flex-col gap-2">
      <p className="font-medium">{t('studio.related', lang)}</p>
      {lists.map((r, i) => {
        const def = model.objects.find((o) => o.name === r.object);
        const move = (by: number) => onOps(moveRelatedOps(view, i, by));
        return (
          <div
            key={i}
            role="group"
            aria-label={text(r)}
            className="flex flex-col gap-2 rounded-sd-sm border border-border p-2"
          >
            <div className="flex items-center gap-2">
              <span>{text(r)}</span>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`${text(r)} ${t('studio.up', lang)}`}
                onClick={() => move(-1)}
              >
                ↑
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`${text(r)} ${t('studio.down', lang)}`}
                onClick={() => move(1)}
              >
                ↓
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`${text(r)} ${t('studio.remove', lang)}`}
                onClick={() => onOps(removeRelatedOps(view, lists, i))}
              >
                ×
              </Button>
            </div>
            <FieldList
              label={t('studio.columns', lang)}
              addLabel={t('studio.addColumn', lang)}
              items={r.columns}
              fields={[
                'record_name',
                ...(def?.fields ?? []).filter((f) => f.type !== 'table').map((f) => f.name),
              ]}
              onChange={(columns) => onOps(relatedOps(view, i, r, { columns }))}
            />
            <label className="flex flex-col gap-1">
              {t('studio.sort', lang)}
              <Input
                defaultValue={r.sort}
                placeholder="-created_at"
                onBlur={(e) => onOps(relatedOps(view, i, r, { sort: e.target.value }))}
                className="w-56"
              />
            </label>
          </div>
        );
      })}
      {choices.length ? (
        <NativeSelect
          aria-label={t('studio.addRelated', lang)}
          value=""
          onChange={(e) => {
            const c = choices[Number(e.target.value)];
            if (e.target.value && c) onOps(addRelatedOps(view, lists, c));
          }}
          className="w-80"
        >
          <option value="">{t('studio.addRelated', lang)}</option>
          {choices.map((c, i) => (
            <option key={i} value={i}>
              {text(c)}
            </option>
          ))}
        </NativeSelect>
      ) : lists.length ? null : (
        <p className="text-muted">{t('studio.noRelated', lang)}</p>
      )}
    </div>
  );
}
