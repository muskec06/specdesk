// SPDX-License-Identifier: AGPL-3.0-or-later
/** Rules and related lists of a form view (faz-19/03a). */
import { useObjectNames } from './new-fields.js';
import { studioName } from '../model/studio-names.js';
import { HEAD, RowButton, useFieldName } from './studio-parts.js';
import { useState } from 'react';
import { Button } from '../components/button.js';
import { NativeSelect } from '../components/fields.js';
import { label } from '../i18n.js';
import { t } from '../i18n-studio.js';
import type { CondField } from '../model/conditions.js';
import type { FieldRow, PatchOp } from '../model/object-editor.js';
import {
  addRelatedOps,
  moveRelatedOps,
  relatedChoices,
  relatedOps,
  removeRelatedOps,
  ruleOps,
  sortKeys,
  sortText,
  type FormRule,
  type RelatedLink,
  type RelatedRow,
} from '../model/view-editor.js';
import { ConditionEditor } from './condition-editor.js';
import { useApp } from './context.js';
import { useSpecModel } from './studio-draft.js';
import { SortEditor } from './sort-editor.js';
import { FieldList } from './field-list.js';

type OnOps = (ops: PatchOp[] | string) => void;

export function FormRules({
  view,
  rules,
  fields,
  conditionFields,
  onOps,
}: {
  view: string;
  rules: FormRule[];
  fields: string[];
  /** What a rule can depend on. */
  conditionFields: CondField[];
  onOps: OnOps;
}) {
  const { lang } = useApp();
  const text = useFieldName();
  const [field, setField] = useState('');
  const [kind, setKind] = useState<'showIf' | 'requireIf'>('showIf');
  const [when, setWhen] = useState('');
  return (
    <div role="group" aria-label={t('studio.rules', lang)} className="flex flex-col gap-2">
      <p className={HEAD}>{t('studio.rules', lang)}</p>
      {rules.map((r) => (
        <div
          key={r.field}
          className="flex flex-wrap items-start gap-x-6 gap-y-2 rounded-sd-sm border border-border p-3"
        >
          <div className="flex w-full items-center gap-1">
            <span title={r.field}>{text(r.field)}</span>
            <RowButton
              does="remove"
              label={`${text(r.field)} ${t('studio.removeRule', lang)}`}
              onClick={() => onOps(ruleOps(view, rules, r.field, { showIf: '', requireIf: '' }))}
            />
          </div>
          {(['showIf', 'requireIf'] as const).map((k) => (
            <ConditionEditor
              key={k}
              label={t(`studio.${k}`, lang)}
              name={`${text(r.field)} ${t(`studio.${k}`, lang)}`}
              value={r[k]}
              fields={conditionFields}
              onChange={(text) => onOps(ruleOps(view, rules, r.field, { [k]: text }))}
            />
          ))}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect
          aria-label={t('studio.ruleField', lang)}
          value={field}
          onChange={(e) => setField(e.target.value)}
          className="w-auto min-w-40"
        >
          <option value="">{t('studio.ruleField', lang)}</option>
          {fields
            .filter((f) => !rules.some((r) => r.field === f))
            .map((f) => (
              <option key={f} value={f}>
                {text(f)}
              </option>
            ))}
        </NativeSelect>
        <NativeSelect
          aria-label={t('studio.ruleKind', lang)}
          value={kind}
          onChange={(e) => setKind(e.target.value as 'showIf' | 'requireIf')}
          className="w-auto min-w-56"
        >
          <option value="showIf">{t('studio.showIf', lang)}</option>
          <option value="requireIf">{t('studio.requireIf', lang)}</option>
        </NativeSelect>
        <ConditionEditor
          label={t('studio.ruleWhen', lang)}
          heading={false}
          value={when}
          fields={conditionFields}
          onChange={setWhen}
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
  const { lang } = useApp();
  const model = useSpecModel();
  const links = rows.flatMap((r) =>
    r.type === 'link' && r.settings['to'] ? [{ name: r.name, to: r.settings['to'] }] : [],
  );
  const choices = relatedChoices(object, links, model.objects, lists);
  const objectName = useObjectNames();
  const near = useFieldName();
  const fieldOf = (object: string, f: string) => {
    const x = model.objects.find((o) => o.name === object)?.fields.find((y) => y.name === f);
    return x ? label(x.label, lang) : studioName('field', f, lang);
  };
  const text = (c: RelatedLink) =>
    c.match
      ? t('studio.relatedSame', lang, { object: objectName(c.object), field: near(c.match) })
      : t('studio.relatedBy', lang, {
          object: objectName(c.object),
          field: fieldOf(c.object, c.linkField),
        });
  return (
    <div role="group" aria-label={t('studio.related', lang)} className="flex flex-col gap-2">
      <p className={HEAD}>{t('studio.related', lang)}</p>
      {lists.map((r, i) => {
        const def = model.objects.find((o) => o.name === r.object);
        const move = (by: number) => onOps(moveRelatedOps(view, i, by));
        return (
          <div
            key={i}
            role="group"
            aria-label={text(r)}
            className="flex flex-col gap-2 rounded-sd-sm border border-border p-3"
          >
            <div className="flex items-center gap-2">
              <span>{text(r)}</span>
              <RowButton
                does="up"
                label={`${text(r)} ${t('studio.up', lang)}`}
                onClick={() => move(-1)}
              />
              <RowButton
                does="down"
                label={`${text(r)} ${t('studio.down', lang)}`}
                onClick={() => move(1)}
              />
              <RowButton
                does="remove"
                label={`${text(r)} ${t('studio.remove', lang)}`}
                onClick={() => onOps(removeRelatedOps(view, lists, i))}
              />
            </div>
            <FieldList
              label={t('studio.columns', lang)}
              addLabel={t('studio.addColumn', lang)}
              items={r.columns}
              fields={[
                'record_name',
                ...(def?.fields ?? []).filter((f) => f.type !== 'table').map((f) => f.name),
              ]}
              show={(f) => fieldOf(r.object, f)}
              onChange={(columns) => onOps(relatedOps(view, i, r, { columns }))}
            />
            <SortEditor
              name={`${text(r)} ${t('studio.sort', lang)}`}
              sort={sortKeys(r.sort)}
              fields={(def?.fields ?? [])
                .filter((f) => !['table', 'attachment', 'multiselect'].includes(f.type))
                .map((f) => f.name)}
              show={(f) => fieldOf(r.object, f)}
              onChange={(v) => onOps(relatedOps(view, i, r, { sort: sortText(v) }))}
            />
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
          className="w-auto min-w-80"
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
