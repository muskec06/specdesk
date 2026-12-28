// SPDX-License-Identifier: AGPL-3.0-or-later
/** The sources of a block that says what needs attention (faz-32/03, D-317). */
import { Input, NativeSelect } from '../components/fields.js';
import { label as labelText } from '../i18n.js';
import { t } from '../i18n-studio.js';
import {
  addSourceOps,
  sourceKindOps,
  sourceOps,
  type BlockRow,
  type SourceRow,
} from '../model/page-editor.js';
import { condFields } from '../model/conditions.js';
import { labelOps, modelRows, type PatchOp } from '../model/object-editor.js';
import { studioName } from '../model/studio-names.js';
import { sortKeys, sortText } from '../model/view-editor.js';
import { ConditionEditor } from './condition-editor.js';
import { useApp } from './context.js';
import { FieldList } from './field-list.js';
import { ItemButtons } from './item-buttons.js';
import { useObjectNames } from './new-fields.js';
import { SortEditor } from './sort-editor.js';
import { useSpecModel } from './studio-draft.js';
import { CARD, HEAD, STACK } from './studio-parts.js';

export function Sources({
  block,
  name,
  onOps,
}: {
  block: BlockRow;
  name: string;
  onOps: (ops: PatchOp[] | string) => void;
}) {
  const { lang } = useApp();
  const model = useSpecModel();
  const objectName = useObjectNames();
  const rows = block.sources ?? [];
  return (
    <div className="flex w-full flex-col items-start gap-2">
      <span className={HEAD}>{studioName('set', 'from', lang)}</span>
      {rows.map((s, i) => (
        <SourceCard
          key={s.path}
          row={s}
          name={`${name} ${t('studio.sourceOne', lang)} ${i + 1}`}
          onOps={onOps}
          onRemove={() =>
            onOps(rows.length > 1 ? [{ at: s.path, remove: true }] : t('studio.sourceLast', lang))
          }
        />
      ))}
      <NativeSelect
        aria-label={`${name} ${t('studio.sourceAdd', lang)}`}
        value=""
        onChange={(e) => e.target.value && onOps(addSourceOps(block, e.target.value, lang))}
        className="w-auto min-w-48"
      >
        <option value="">{t('studio.sourceAdd', lang)}</option>
        {model.objects.map((o) => (
          <option key={o.name} value={o.name}>
            {objectName(o.name)}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

function SourceCard({
  row,
  name,
  onOps,
  onRemove,
}: {
  row: SourceRow;
  name: string;
  onOps: (ops: PatchOp[] | string) => void;
  onRemove: () => void;
}) {
  const { lang } = useApp();
  const model = useSpecModel();
  const objectName = useObjectNames();
  const about = model.objects.find((o) => o.name === row.object);
  const fields = about ? condFields(modelRows(about, lang), lang) : [];
  const reports = (model.views ?? []).filter(
    (v) => v.object === row.object && v.type === 'report' && v.measures.some((m) => m.watch),
  );
  // What the object has to offer, and what is written there anyway.
  const kinds = (['where', 'report', 'approvals'] as const).filter(
    (k) =>
      k === 'where' ||
      k === row.kind ||
      (k === 'report' ? reports.length > 0 : about?.workflow?.transitions.some((x) => x.approvals)),
  );
  const show = (f: string) => {
    const own = about?.fields.find((x) => x.name === f);
    return own ? labelText(own.label, lang) : studioName('field', f, lang);
  };
  const named = (k: string) => `${name} ${studioName('set', k, lang)}`;
  const set = (key: 'where' | 'report' | 'tone' | 'sort' | 'show', value: string) =>
    onOps(sourceOps(row, key, value));
  return (
    <div role="group" aria-label={name} className={`${CARD} flex w-full flex-col gap-3`}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex-1 font-medium">{objectName(row.object)}</span>
        <ItemButtons
          name={name}
          lang={lang}
          onMove={(move) => onOps([{ at: row.path, move }])}
          onRemove={onRemove}
        />
      </div>
      <div className="flex flex-wrap items-start gap-3">
        <label className={STACK}>
          {t('studio.sourceKind', lang)}
          <NativeSelect
            aria-label={`${name} ${t('studio.sourceKind', lang)}`}
            value={row.kind}
            onChange={(e) =>
              onOps(sourceKindOps(row, e.target.value as SourceRow['kind'], reports[0]?.name, lang))
            }
            className="w-auto"
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {t(`studio.source.${k}`, lang)}
              </option>
            ))}
          </NativeSelect>
        </label>
        {row.kind === 'report' ? (
          <label className={STACK}>
            {studioName('set', 'report', lang)}
            <NativeSelect
              aria-label={named('report')}
              value={row.report}
              onChange={(e) => set('report', e.target.value)}
              className="w-auto"
            >
              {reports.map((v) => (
                <option key={v.name} value={v.name}>
                  {labelText(v.label, lang)}
                </option>
              ))}
            </NativeSelect>
          </label>
        ) : null}
        <label className={STACK}>
          {studioName('set', 'why', lang)}
          <Input
            aria-label={named('why')}
            defaultValue={row.why.label}
            placeholder={row.why.labelFallback}
            onBlur={(e) =>
              onOps(
                row.kind === 'where' && !e.target.value.trim() && !row.why.labelFallback
                  ? t('studio.sourceWhy', lang)
                  : labelOps(`${row.path}.why`, row.why, e.target.value, lang),
              )
            }
            className="w-48"
          />
        </label>
        {row.kind === 'report' ? null : (
          <label className={STACK}>
            {studioName('set', 'tone', lang)}
            <NativeSelect
              aria-label={named('tone')}
              value={row.tone || 'warning'}
              onChange={(e) => set('tone', e.target.value === 'warning' ? '' : e.target.value)}
              className="w-auto"
            >
              {(['warning', 'danger'] as const).map((x) => (
                <option key={x} value={x}>
                  {t(`studio.sourceTone.${x}`, lang)}
                </option>
              ))}
            </NativeSelect>
          </label>
        )}
      </div>
      {row.kind === 'where' ? (
        <>
          <ConditionEditor
            label={studioName('set', 'where', lang)}
            name={named('where')}
            value={row.where}
            fields={fields}
            onChange={(v) => (v ? set('where', v) : onOps(t('studio.sourceWhere', lang)))}
          />
          <div className="flex flex-wrap items-start gap-6">
            <SortEditor
              name={named('sort')}
              sort={sortKeys(row.sort)}
              fields={fields.filter((f) => f.type !== 'multiselect').map((f) => f.name)}
              show={show}
              onChange={(v) => set('sort', sortText(v))}
            />
            <FieldList
              label={studioName('set', 'show', lang)}
              name={named('show')}
              addLabel={`${named('show')}: ${t('studio.addColumn', lang)}`}
              addText={t('studio.addColumn', lang)}
              itemPrefix={`${named('show')} `}
              items={row.show}
              fields={(about?.fields ?? [])
                .filter((f) => f.type !== 'table' && f.type !== 'attachment')
                .map((f) => f.name)}
              show={show}
              onChange={(v) => set('show', v.join(', '))}
            />
          </div>
        </>
      ) : null}
    </div>
  );
}
